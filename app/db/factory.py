"""Build the right Database implementation from a connection string.

    create_database("data/tour_crm.db")                 -> SQLite file
    create_database("sqlite:///data/tour_crm.db")        -> SQLite file
    create_database(":memory:")                          -> in-memory SQLite
    create_database("mongodb://localhost:27017")         -> MongoDB
    create_database("mongodb+srv://user:pw@cluster/...") -> MongoDB Atlas

This is the one place that knows both backends exist; everywhere else in
the app only ever talks to the generic `Database` interface, so swapping
backends is just a matter of changing the connection string.
"""

from .base import Database
from .sqlite_backend import SQLiteDatabase


def create_database(connection_string: str, mongo_db_name: str = "tour_crm") -> Database:
    cs = connection_string.strip()
    if cs.startswith("mongodb://") or cs.startswith("mongodb+srv://"):
        from .mongo_backend import MongoDatabase

        return MongoDatabase(cs, db_name=mongo_db_name)
    return SQLiteDatabase(cs)
