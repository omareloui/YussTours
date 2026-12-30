"""SQLite-backed implementation of the Database interface.

Each collection is stored as its own table of (id TEXT PRIMARY KEY, data
TEXT) where `data` is a JSON blob. This keeps the schema as flexible as a
document store (new fields never require a migration) while still being
a single portable .db file.
"""

import json
import sqlite3
import threading
import uuid
from pathlib import Path
from typing import Any, Optional

from .base import Database


class SQLiteDatabase(Database):
    def __init__(self, path: str):
        # Accept a bare file path, "sqlite:///path.db", or ":memory:".
        if path.startswith("sqlite:///"):
            path = path[len("sqlite:///"):]
        elif path.startswith("sqlite://"):
            path = path[len("sqlite://"):]
        self._path = path
        self._conn: Optional[sqlite3.Connection] = None
        # One connection is shared by FastAPI's worker threads, so every use of it (reads included)
        # goes through this lock; sqlite3 raises "bad parameter or other API misuse" otherwise.
        self._lock = threading.RLock()
        self._known_tables: set[str] = set()

    def connect(self) -> None:
        if self._conn is not None:
            return
        if self._path != ":memory:":
            parent = Path(self._path).parent
            if str(parent) not in ("", "."):
                parent.mkdir(parents=True, exist_ok=True)
        self._conn = sqlite3.connect(self._path, check_same_thread=False)
        self._conn.row_factory = sqlite3.Row

    def close(self) -> None:
        if self._conn is not None:
            self._conn.close()
            self._conn = None
        self._known_tables.clear()

    def _ensure_connected(self) -> sqlite3.Connection:
        with self._lock:
            if self._conn is None:
                self.connect()
            return self._conn

    def _ensure_table(self, collection: str) -> str:
        name = _safe_table_name(collection)
        if collection in self._known_tables:
            return name
        conn = self._ensure_connected()
        with self._lock:
            conn.execute(
                f'CREATE TABLE IF NOT EXISTS "{name}" ('
                "  id TEXT PRIMARY KEY,"
                "  data TEXT NOT NULL"
                ")"
            )
            conn.commit()
        self._known_tables.add(collection)
        return name

    def insert(self, collection: str, document: dict[str, Any]) -> str:
        name = self._ensure_table(collection)
        doc = dict(document)
        doc_id = str(doc.pop("id", None) or uuid.uuid4().hex)
        doc["id"] = doc_id
        conn = self._ensure_connected()
        with self._lock:
            conn.execute(
                f'INSERT OR REPLACE INTO "{name}" (id, data) VALUES (?, ?)',
                (doc_id, json.dumps(doc)),
            )
            conn.commit()
        return doc_id

    def get(self, collection: str, doc_id: str) -> Optional[dict[str, Any]]:
        name = self._ensure_table(collection)
        conn = self._ensure_connected()
        with self._lock:
            row = conn.execute(f'SELECT data FROM "{name}" WHERE id = ?', (doc_id,)).fetchone()
        return json.loads(row["data"]) if row else None

    def find(
        self, collection: str, filters: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        name = self._ensure_table(collection)
        conn = self._ensure_connected()
        with self._lock:
            rows = conn.execute(f'SELECT data FROM "{name}"').fetchall()
        docs = [json.loads(r["data"]) for r in rows]
        if filters:
            docs = [d for d in docs if all(d.get(k) == v for k, v in filters.items())]
        return docs

    def update(self, collection: str, doc_id: str, updates: dict[str, Any]) -> bool:
        existing = self.get(collection, doc_id)
        if existing is None:
            return False
        existing.update(updates)
        existing["id"] = doc_id
        self._write(collection, doc_id, existing)
        return True

    def replace(self, collection: str, doc_id: str, document: dict[str, Any]) -> bool:
        existed = self.get(collection, doc_id) is not None
        doc = dict(document)
        doc["id"] = doc_id
        self._write(collection, doc_id, doc)
        return existed

    def _write(self, collection: str, doc_id: str, doc: dict[str, Any]) -> None:
        name = self._ensure_table(collection)
        conn = self._ensure_connected()
        with self._lock:
            conn.execute(
                f'INSERT OR REPLACE INTO "{name}" (id, data) VALUES (?, ?)',
                (doc_id, json.dumps(doc)),
            )
            conn.commit()

    def delete(self, collection: str, doc_id: str) -> bool:
        name = self._ensure_table(collection)
        conn = self._ensure_connected()
        with self._lock:
            cur = conn.execute(f'DELETE FROM "{name}" WHERE id = ?', (doc_id,))
            conn.commit()
        return cur.rowcount > 0

    def delete_many(self, collection: str, filters: dict[str, Any]) -> int:
        docs = self.find(collection, filters)
        for d in docs:
            self.delete(collection, d["id"])
        return len(docs)


def _safe_table_name(collection: str) -> str:
    # Guards against SQL injection via collection name (we can't parameterize
    # identifiers), since table names here come from app code, not users.
    if not collection or not collection.replace("_", "").isalnum():
        raise ValueError(f"Invalid collection name: {collection!r}")
    return collection
