"""The single shared Database instance, built once from the environment.

Lives in its own module (rather than inside main.py) so both main.py and
app/auth/* can import it without a circular import.
"""

import os

from .db.factory import create_database

DB_CONNECTION_STRING = os.environ.get("DB_CONNECTION_STRING", "data/tour_crm.db")

db = create_database(DB_CONNECTION_STRING)
