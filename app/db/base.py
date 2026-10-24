"""Abstract database interface.

A "collection" is a named group of documents (e.g. "files", "bookings").
Every document is a plain dict. Callers may omit "id" on insert; the
database generates one and returns it. All concrete backends (SQLite,
MongoDB, ...) implement this same interface so the rest of the app never
needs to know which one is active.
"""

from abc import ABC, abstractmethod
from typing import Any, Optional


class Database(ABC):
    @abstractmethod
    def connect(self) -> None:
        """Open the underlying connection. Safe to call more than once."""
        raise NotImplementedError

    @abstractmethod
    def close(self) -> None:
        """Close the underlying connection."""
        raise NotImplementedError

    @abstractmethod
    def insert(self, collection: str, document: dict[str, Any]) -> str:
        """Insert a document. Returns its id (generated if not supplied)."""
        raise NotImplementedError

    @abstractmethod
    def get(self, collection: str, doc_id: str) -> Optional[dict[str, Any]]:
        """Fetch one document by id, or None if it doesn't exist."""
        raise NotImplementedError

    @abstractmethod
    def find(
        self, collection: str, filters: Optional[dict[str, Any]] = None
    ) -> list[dict[str, Any]]:
        """Return all documents matching an equality filter.

        filters=None (or {}) returns every document in the collection.
        Each key/value pair in filters must match exactly.
        """
        raise NotImplementedError

    @abstractmethod
    def update(self, collection: str, doc_id: str, updates: dict[str, Any]) -> bool:
        """Merge `updates` into an existing document (partial update).

        Returns True if the document existed, False otherwise.
        """
        raise NotImplementedError

    @abstractmethod
    def replace(self, collection: str, doc_id: str, document: dict[str, Any]) -> bool:
        """Replace a document's fields entirely. Upserts if it doesn't exist.

        Returns True if a document with that id already existed.
        """
        raise NotImplementedError

    @abstractmethod
    def delete(self, collection: str, doc_id: str) -> bool:
        """Delete one document. Returns True if it existed."""
        raise NotImplementedError

    @abstractmethod
    def delete_many(self, collection: str, filters: dict[str, Any]) -> int:
        """Delete every document matching filters. Returns the count deleted."""
        raise NotImplementedError

    # Context-manager convenience: `with create_database(...) as db:`
    def __enter__(self) -> "Database":
        self.connect()
        return self

    def __exit__(self, exc_type, exc, tb) -> None:
        self.close()
