"""Smoke tests: run with `python test_backend.py`.

Covers the Database interface directly (SQLite), the factory's dispatch
by connection string, password hashing, and — most importantly — the
full FastAPI app through its HTTP layer: signup/login, that every data
route requires a valid token, and that one user can never see, edit, or
delete another user's data. MongoDB isn't exercised end-to-end here (no
server in this environment) but the dispatch logic and class wiring are
checked.
"""

import os

os.environ["DB_CONNECTION_STRING"] = ":memory:"
os.environ["JWT_SECRET"] = "test-secret"


def test_sqlite_crud():
    from app.db.factory import create_database
    from app.db.sqlite_backend import SQLiteDatabase

    db = create_database(":memory:")
    assert isinstance(db, SQLiteDatabase)
    db.connect()

    file_id = db.insert("files", {"fileNo": "SE1001", "company": "Julia Tours"})
    assert file_id
    doc = db.get("files", file_id)
    assert doc["fileNo"] == "SE1001"
    assert doc["id"] == file_id

    db.insert("files", {"fileNo": "SE1002", "company": "Abreu"})
    assert len(db.find("files")) == 2
    filtered = db.find("files", {"company": "Abreu"})
    assert len(filtered) == 1 and filtered[0]["fileNo"] == "SE1002"

    assert db.update("files", file_id, {"remarks": "VIP group"}) is True
    assert db.get("files", file_id)["remarks"] == "VIP group"
    assert db.get("files", file_id)["company"] == "Julia Tours"
    assert db.update("files", "nope", {"x": 1}) is False

    existed = db.replace("files", file_id, {"fileNo": "SE1001-R", "company": "Julia Tours"})
    assert existed is True
    assert db.get("files", file_id)["fileNo"] == "SE1001-R"
    assert "remarks" not in db.get("files", file_id)

    db.insert("bookings", {"fileId": file_id, "type": "hotel", "name": "Ramses Hilton"})
    db.insert("bookings", {"fileId": file_id, "type": "cruise", "name": "MS Sara"})
    db.insert("bookings", {"fileId": "other-file", "type": "hotel", "name": "Not this one"})
    assert len(db.find("bookings", {"fileId": file_id})) == 2
    assert db.delete_many("bookings", {"fileId": file_id}) == 2
    assert len(db.find("bookings")) == 1

    assert db.delete("files", file_id) is True
    assert db.get("files", file_id) is None
    assert db.delete("files", file_id) is False

    db.close()
    print("test_sqlite_crud: PASS")


def test_sqlite_persists_to_disk():
    import tempfile

    from app.db.factory import create_database

    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "nested", "tour_crm.db")
        db1 = create_database(path)
        db1.connect()
        doc_id = db1.insert("files", {"fileNo": "SE9"})
        db1.close()

        db2 = create_database(path)
        db2.connect()
        doc = db2.get("files", doc_id)
        assert doc is not None and doc["fileNo"] == "SE9"
        db2.close()
    print("test_sqlite_persists_to_disk: PASS")


def test_factory_dispatch():
    from app.db.factory import create_database
    from app.db.sqlite_backend import SQLiteDatabase

    assert isinstance(create_database("data/tour_crm.db"), SQLiteDatabase)
    assert isinstance(create_database("sqlite:///data/tour_crm.db"), SQLiteDatabase)
    assert isinstance(create_database(":memory:"), SQLiteDatabase)
    assert type(create_database("mongodb://localhost:27017")).__name__ == "MongoDatabase"
    assert type(create_database("mongodb+srv://user:pw@cluster0.mongodb.net")).__name__ == "MongoDatabase"
    print("test_factory_dispatch: PASS")


def test_password_hashing():
    from app.auth.security import hash_password, verify_password

    h = hash_password("correct horse battery staple")
    assert h != "correct horse battery staple"
    assert verify_password("correct horse battery staple", h) is True
    assert verify_password("wrong password", h) is False
    # two hashes of the same password should differ (random salt)
    assert hash_password("same") != hash_password("same")
    print("test_password_hashing: PASS")


def test_auth_and_isolation():
    from fastapi.testclient import TestClient

    from app.main import app

    client = TestClient(app)

    # --- every data route requires auth ---
    assert client.get("/api/files").status_code == 401
    assert client.post("/api/files", json={"fileNo": "X"}).status_code == 401

    # --- signup ---
    r = client.post("/api/auth/signup", json={"email": "amira@example.com", "password": "hunter22!!"})
    assert r.status_code == 200, r.text
    amira_token = r.json()["access_token"]
    assert r.json()["user"]["email"] == "amira@example.com"

    # duplicate signup rejected
    r = client.post("/api/auth/signup", json={"email": "amira@example.com", "password": "something99"})
    assert r.status_code == 400

    # second user
    r = client.post("/api/auth/signup", json={"email": "omar@example.com", "password": "anotherpass1"})
    assert r.status_code == 200, r.text
    omar_token = r.json()["access_token"]

    amira_headers = {"Authorization": f"Bearer {amira_token}"}
    omar_headers = {"Authorization": f"Bearer {omar_token}"}

    # --- login works, wrong password doesn't ---
    r = client.post("/api/auth/login", json={"email": "amira@example.com", "password": "hunter22!!"})
    assert r.status_code == 200, r.text
    r = client.post("/api/auth/login", json={"email": "amira@example.com", "password": "wrong"})
    assert r.status_code == 401
    r = client.post("/api/auth/login", json={"email": "nobody@example.com", "password": "whatever1"})
    assert r.status_code == 401

    # --- bad/garbage token rejected ---
    r = client.get("/api/files", headers={"Authorization": "Bearer not-a-real-token"})
    assert r.status_code == 401

    # --- /me ---
    r = client.get("/api/auth/me", headers=amira_headers)
    assert r.status_code == 200 and r.json()["email"] == "amira@example.com"

    # --- amira creates a file; it's hers ---
    r = client.post("/api/files", json={"fileNo": "SE3001", "company": "Amira Travel"}, headers=amira_headers)
    assert r.status_code == 200, r.text
    amira_file = r.json()
    amira_id = client.get("/api/auth/me", headers=amira_headers).json()["id"]
    assert amira_file["userId"] == amira_id
    file_id = amira_file["id"]

    # omar creates his own file too
    r = client.post("/api/files", json={"fileNo": "SE4001", "company": "Omar Travel"}, headers=omar_headers)
    assert r.status_code == 200, r.text
    omar_file_id = r.json()["id"]

    # --- each only sees their own in the list ---
    r = client.get("/api/files", headers=amira_headers)
    ids = [f["id"] for f in r.json()]
    assert file_id in ids and omar_file_id not in ids

    r = client.get("/api/files", headers=omar_headers)
    ids = [f["id"] for f in r.json()]
    assert omar_file_id in ids and file_id not in ids

    # --- omar can't read amira's file by id ---
    r = client.get(f"/api/files/{file_id}", headers=omar_headers)
    assert r.status_code == 404

    # --- omar can't update or delete amira's file ---
    r = client.patch(f"/api/files/{file_id}", json={"remarks": "hacked"}, headers=omar_headers)
    assert r.status_code == 404
    r = client.delete(f"/api/files/{file_id}", headers=omar_headers)
    assert r.status_code == 404
    # confirm it's untouched
    r = client.get(f"/api/files/{file_id}", headers=amira_headers)
    assert r.status_code == 200 and r.json().get("remarks", "") != "hacked"

    # --- a client can't fake ownership by sending someone else's userId ---
    r = client.post(
        "/api/files",
        json={"fileNo": "SNEAKY", "userId": "literally-anyone-else"},
        headers=omar_headers,
    )
    assert r.status_code == 200, r.text
    assert r.json()["userId"] != "literally-anyone-else"
    me = client.get("/api/auth/me", headers=omar_headers).json()
    assert r.json()["userId"] == me["id"]

    # --- children (bookings/payments/tasks/history) are isolated too ---
    client.post("/api/bookings", json={"fileId": file_id, "type": "hotel", "name": "Marriott"}, headers=amira_headers)
    r = client.get("/api/bookings", headers=omar_headers)
    assert r.json() == []
    r = client.get("/api/bookings", headers=amira_headers)
    assert len(r.json()) == 1

    # --- the full-file convenience endpoint respects ownership ---
    r = client.get(f"/api/files/{file_id}/full", headers=omar_headers)
    assert r.status_code == 404
    r = client.get(f"/api/files/{file_id}/full", headers=amira_headers)
    assert r.status_code == 200 and len(r.json()["bookings"]) == 1

    # --- cascade delete only works for the owner ---
    r = client.delete(f"/api/files/{file_id}/cascade", headers=omar_headers)
    assert r.status_code == 404
    r = client.delete(f"/api/files/{file_id}/cascade", headers=amira_headers)
    assert r.status_code == 200, r.text
    assert client.get(f"/api/files/{file_id}", headers=amira_headers).status_code == 404

    print("test_auth_and_isolation: PASS")


def test_frontend_and_extra_fields():
    from fastapi.testclient import TestClient

    from app.main import app

    client = TestClient(app)

    # the web app is served at "/", and the API/docs routes still win over the static mount
    r = client.get("/")
    assert r.status_code == 200 and "authScreen" in r.text and "My Files" in r.text
    assert client.get("/docs").status_code == 200
    assert client.get("/health").json()["status"] == "ok"
    assert "connection" not in client.get("/health").json()  # public route must not leak the DB URI
    assert client.get("/api/files").status_code == 401  # not swallowed by the static mount

    r = client.post("/api/auth/signup", json={"email": "extra@example.com", "password": "longenough1"})
    headers = {"Authorization": f"Bearer {r.json()['access_token']}"}

    # fields the models don't declare are kept, not silently dropped
    r = client.post("/api/files", json={"fileNo": "X1", "someNewField": "kept"}, headers=headers)
    assert r.status_code == 200, r.text
    fid = r.json()["id"]
    assert r.json()["someNewField"] == "kept"

    # PUT replaces the whole document, which is how the frontend saves edits
    r = client.put(f"/api/files/{fid}", json={"fileNo": "X1-edited", "company": "Nile Tours", "pax": 3}, headers=headers)
    assert r.status_code == 200, r.text
    assert r.json()["fileNo"] == "X1-edited" and r.json()["pax"] == 3
    assert "someNewField" not in r.json()

    print("test_frontend_and_extra_fields: PASS")


def test_production_refuses_weak_secret():
    import subprocess
    import sys

    def boot(secret):
        env = dict(os.environ, APP_ENV="production", DB_CONNECTION_STRING=":memory:")
        env.pop("JWT_SECRET", None)
        if secret is not None:
            env["JWT_SECRET"] = secret
        return subprocess.run([sys.executable, "-c", "import app.main"], env=env, capture_output=True, text=True)

    assert boot(None).returncode != 0                                   # unset -> placeholder
    assert boot("change-this-to-a-long-random-value").returncode != 0   # .env.example copied as-is
    assert boot("too-short").returncode != 0
    assert boot("a" * 64).returncode == 0                                # a real secret boots fine
    print("test_production_refuses_weak_secret: PASS")


if __name__ == "__main__":
    test_sqlite_crud()
    test_sqlite_persists_to_disk()
    test_factory_dispatch()
    test_password_hashing()
    test_auth_and_isolation()
    test_frontend_and_extra_fields()
    test_production_refuses_weak_secret()
    print("\nAll smoke tests passed.")
