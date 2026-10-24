"""MongoDB-backed implementation of the Database interface.

pymongo is imported lazily (inside connect()) so the package is only
required when a mongodb:// connection string is actually used — a plain
SQLite setup never needs it installed.
"""

import uuid
from typing import Any, Optional

from .base import Database


class MongoDatabase(Database):
    def __init__(self, connection_string: str, db_name: str = "tour_crm"):
        self._uri = connection_string
        self._db_name = db_name
        self._client = None
        self._db = None

    def connect(self) -> None:
        if self._client is not None:
            return
        try:
            from pymongo import MongoClient
        except ImportError as exc:
            raise RuntimeError(
                "pymongo is required for MongoDB support. Install it with "
                "`pip install pymongo`."
            ) from exc
        self._client = MongoClient(self._uri)
        # A database named in the URI (mongodb://host/mydb) wins; db_name is
        # only the fallback when the URI doesn't name one.
        self._db = self._client.get_default_database(default=self._db_name)

    def close(self) -> None:
        if self._client is not None:
            self._client.close()
            self._client = None
            self._db = None

    def _coll(self, name: str):
        if self._db is None:
            self.connect()
        return self._db[name]

    def insert(self, collection: str, document: dict[str, Any]) -> str:
        doc = dict(document)
        doc_id = str(doc.pop("id", None) or uuid.uuid4().hex)
        doc["_id"] = doc_id
        self._coll(collection).replace_one({"_id": doc_id}, doc, upsert=True)
        return doc_id

    def get(self, collection: str, doc_id: str) -> Optional[dict[str, Any]]:
        return _from_mongo(self._coll(collection).find_one({"_id": doc_id}))

    def find(
        self, collection: str, filters: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        query = dict(filters) if filters else {}
        return [_from_mongo(d) for d in self._coll(collection).find(query)]

    def update(self, collection: str, doc_id: str, updates: dict[str, Any]) -> bool:
        updates = {k: v for k, v in updates.items() if k != "id"}
        if not updates:
            return self.get(collection, doc_id) is not None
        result = self._coll(collection).update_one({"_id": doc_id}, {"$set": updates})
        return result.matched_count > 0

    def replace(self, collection: str, doc_id: str, document: dict[str, Any]) -> bool:
        existed = self._coll(collection).find_one({"_id": doc_id}) is not None
        doc = dict(document)
        doc.pop("id", None)
        doc["_id"] = doc_id
        self._coll(collection).replace_one({"_id": doc_id}, doc, upsert=True)
        return existed

    def delete(self, collection: str, doc_id: str) -> bool:
        result = self._coll(collection).delete_one({"_id": doc_id})
        return result.deleted_count > 0

    def delete_many(self, collection: str, filters: dict[str, Any]) -> int:
        result = self._coll(collection).delete_many(dict(filters))
        return result.deleted_count


def _from_mongo(doc) -> Optional[dict[str, Any]]:
    if doc is None:
        return None
    doc = dict(doc)
    doc["id"] = doc.pop("_id")
    return doc
