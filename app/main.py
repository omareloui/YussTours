"""REST API for the tour-operator CRM, backed by a swappable Database.

Which backend is used (SQLite or MongoDB) is decided entirely by the
DB_CONNECTION_STRING environment variable — see db/factory.py.

Every route below (except /api/auth/*) requires a signed-in user
(Authorization: Bearer <token>, issued by /api/auth/login or /signup) and
every document in every collection carries a `userId` set from that
token — never from the request body. Reads, updates and deletes all
check the existing document's `userId` before doing anything, so one
user can never see or touch another user's data. Everyone has the same
access level; there's no admin/role distinction, just "is this yours."

The same server also serves the web app itself (./frontend) at "/", so one
command runs the whole application:
    uvicorn app.main:app --reload

Each entity gets the same five endpoints, e.g. for "files":
    GET    /api/files            list your files
    POST   /api/files            create one (owned by you)
    GET    /api/files/{id}       fetch one of yours
    PUT    /api/files/{id}       replace one of yours
    PATCH  /api/files/{id}       partial update on one of yours
    DELETE /api/files/{id}       delete one of yours
"""

import os
import time
from pathlib import Path
from typing import Type

import logging

from fastapi import Depends, FastAPI, HTTPException, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, ValidationError

from .auth import auth_router, get_current_user
from .auth.email import describe_reset_setup
from .database import db
from .models import (
    BookingRecord,
    FileRecord,
    HistoryRecord,
    PaymentRecord,
    TaskRecord,
)

app = FastAPI(title="Tour CRM API", version="2.0.0")

app.add_middleware(
    CORSMiddleware,
    allow_origins=os.environ.get("CORS_ORIGINS", "*").split(","),
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(auth_router)


@app.middleware("http")
async def _security_headers(request: Request, call_next):
    response = await call_next(request)
    response.headers.setdefault("X-Content-Type-Options", "nosniff")
    response.headers.setdefault("X-Frame-Options", "DENY")
    response.headers.setdefault("Referrer-Policy", "same-origin")
    return response


@app.on_event("startup")
def _on_startup() -> None:
    db.connect()
    logging.getLogger("uvicorn.error").info(describe_reset_setup())


@app.on_event("shutdown")
def _on_shutdown() -> None:
    db.close()


# "users" is the one table with no userId column — it IS the identity
# anchor everything else points at, not user-owned data itself.
COLLECTIONS: dict[str, Type[BaseModel]] = {
    "files": FileRecord,
    "bookings": BookingRecord,
    "payments": PaymentRecord,
    "tasks": TaskRecord,
    "history": HistoryRecord,
}


def _now_ms() -> int:
    return int(time.time() * 1000)


def _get_owned_or_404(collection: str, doc_id: str, user_id: str) -> dict:
    doc = db.get(collection, doc_id)
    if doc is None or doc.get("userId") != user_id:
        raise HTTPException(status_code=404, detail=f"{collection[:-1]} not found")
    return doc


def _register_collection_routes(collection: str, model: Type[BaseModel]) -> None:
    prefix = f"/api/{collection}"

    @app.get(prefix, response_model=list[model], name=f"list_{collection}", tags=[collection])
    def list_docs(current_user: dict = Depends(get_current_user)):
        return db.find(collection, {"userId": current_user["id"]})

    @app.post(prefix, response_model=model, name=f"create_{collection}", tags=[collection])
    def create_doc(payload: model, current_user: dict = Depends(get_current_user)):
        data = payload.model_dump()
        data.pop("id", None)
        data["userId"] = current_user["id"]  # server-assigned, never trusted from the client
        data["updatedAt"] = _now_ms()
        doc_id = db.insert(collection, data)
        return db.get(collection, doc_id)

    @app.get(f"{prefix}/{{doc_id}}", response_model=model, name=f"get_{collection}", tags=[collection])
    def get_doc(doc_id: str, current_user: dict = Depends(get_current_user)):
        return _get_owned_or_404(collection, doc_id, current_user["id"])

    @app.put(f"{prefix}/{{doc_id}}", response_model=model, name=f"replace_{collection}", tags=[collection])
    def replace_doc(doc_id: str, payload: model, current_user: dict = Depends(get_current_user)):
        _get_owned_or_404(collection, doc_id, current_user["id"])
        data = payload.model_dump()
        data["id"] = doc_id
        data["userId"] = current_user["id"]
        data["updatedAt"] = _now_ms()
        db.replace(collection, doc_id, data)
        return db.get(collection, doc_id)

    @app.patch(f"{prefix}/{{doc_id}}", response_model=model, name=f"update_{collection}", tags=[collection])
    def update_doc(doc_id: str, payload: dict, current_user: dict = Depends(get_current_user)):
        _get_owned_or_404(collection, doc_id, current_user["id"])
        payload = dict(payload)
        payload.pop("userId", None)  # ownership can't be reassigned via PATCH
        payload.pop("id", None)
        payload["updatedAt"] = _now_ms()
        db.update(collection, doc_id, payload)
        return db.get(collection, doc_id)

    @app.delete(f"{prefix}/{{doc_id}}", name=f"delete_{collection}", tags=[collection])
    def delete_doc(doc_id: str, current_user: dict = Depends(get_current_user)):
        _get_owned_or_404(collection, doc_id, current_user["id"])
        db.delete(collection, doc_id)
        return {"deleted": True, "id": doc_id}


for _name, _model in COLLECTIONS.items():
    _register_collection_routes(_name, _model)


@app.get("/api/files/{file_id}/full", tags=["files"])
def get_file_with_children(file_id: str, current_user: dict = Depends(get_current_user)):
    """One file plus everything linked to it — matches what the CRM's
    file-detail view needs in a single request."""
    file_doc = _get_owned_or_404("files", file_id, current_user["id"])
    owned = {"fileId": file_id, "userId": current_user["id"]}
    return {
        "file": file_doc,
        "bookings": db.find("bookings", owned),
        "payments": db.find("payments", owned),
        "tasks": db.find("tasks", owned),
        "history": db.find("history", owned),
    }


@app.delete("/api/files/{file_id}/cascade", tags=["files"])
def delete_file_cascade(file_id: str, current_user: dict = Depends(get_current_user)):
    """Delete a file and everything linked to it in one call."""
    _get_owned_or_404("files", file_id, current_user["id"])
    owned = {"fileId": file_id, "userId": current_user["id"]}
    for child in ("bookings", "payments", "tasks", "history"):
        db.delete_many(child, owned)
    db.delete("files", file_id)
    return {"deleted": True, "id": file_id}


EXPORT_FORMAT = "tour-crm-data"
CHILD_COLLECTIONS = ("bookings", "payments", "tasks", "history")


@app.get("/api/export", tags=["data"])
def export_data(current_user: dict = Depends(get_current_user)):
    """Everything you own as one JSON document — a backup, and the way to move data between accounts."""
    uid = current_user["id"]
    collections = {
        name: [{k: v for k, v in d.items() if k != "userId"} for d in db.find(name, {"userId": uid})]
        for name in COLLECTIONS
    }
    return {"format": EXPORT_FORMAT, "version": 1, "exportedAt": _now_ms(), "collections": collections}


@app.post("/api/import", tags=["data"])
def import_data(payload: dict, current_user: dict = Depends(get_current_user)):
    """Add the files (with their bookings, payments, tasks and history) from a backup to your account.

    Ids are re-issued and the links between records are rebuilt, so a backup can come from another
    account or from the old single-user version. A file whose number you already have is skipped,
    which makes importing the same backup twice harmless."""
    cols = payload.get("collections") if isinstance(payload, dict) else None
    if not isinstance(cols, dict):
        raise HTTPException(status_code=400, detail="This doesn't look like a My Files backup.")
    if sum(len(v) for v in cols.values() if isinstance(v, list)) > 50000:
        raise HTTPException(status_code=400, detail="That backup is too large to import in one go.")
    uid = current_user["id"]
    have = {(f.get("fileNo") or "").strip().lower() for f in db.find("files", {"userId": uid})} - {""}
    counts = {name: 0 for name in COLLECTIONS}
    skipped = {"existingFiles": 0, "invalid": 0, "orphans": 0}
    id_map: dict = {}

    for raw in cols.get("files", []) if isinstance(cols.get("files"), list) else []:
        if not isinstance(raw, dict):
            skipped["invalid"] += 1
            continue
        try:
            data = FileRecord(**raw).model_dump()
        except ValidationError:
            skipped["invalid"] += 1
            continue
        number = (data.get("fileNo") or "").strip().lower()
        if number and number in have:
            skipped["existingFiles"] += 1
            continue
        data.pop("id", None)
        data["userId"], data["updatedAt"] = uid, _now_ms()
        new_id = db.insert("files", data)
        id_map[raw.get("id")] = new_id
        counts["files"] += 1
        if number:
            have.add(number)

    for new_id in id_map.values():                                  # rebuild file <-> file links
        doc = db.get("files", new_id)
        if doc and doc.get("linkedFileId"):
            db.update("files", new_id, {"linkedFileId": id_map.get(doc["linkedFileId"])})

    for name in CHILD_COLLECTIONS:
        rows = cols.get(name, []) if isinstance(cols.get(name), list) else []
        for raw in rows:
            file_id = id_map.get(raw.get("fileId")) if isinstance(raw, dict) else None
            if not file_id:
                skipped["orphans"] += 1
                continue
            try:
                data = COLLECTIONS[name](**{**raw, "fileId": file_id}).model_dump()
            except ValidationError:
                skipped["invalid"] += 1
                continue
            data.pop("id", None)
            data["userId"], data["updatedAt"] = uid, _now_ms()
            db.insert(name, data)
            counts[name] += 1
    return {"imported": counts, "skipped": skipped}


@app.get("/health")
def health():
    # Deliberately no connection string here: this route is public, and a MongoDB URI contains the password.
    return {"status": "ok", "backend": type(db).__name__}


# The web app. Mounted last on purpose: a mount at "/" matches every path the API
# routes above didn't, so it has to come after them.
FRONTEND_DIR = Path(__file__).resolve().parent.parent / "frontend"
if FRONTEND_DIR.is_dir():
    app.mount("/", StaticFiles(directory=str(FRONTEND_DIR), html=True), name="frontend")
