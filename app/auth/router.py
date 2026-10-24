import time

from fastapi import APIRouter, Depends, HTTPException

from ..database import db
from .dependencies import get_current_user
from .schemas import LoginRequest, SignupRequest, TokenResponse, UserPublic
from .security import create_access_token, hash_password, verify_password

router = APIRouter(prefix="/api/auth", tags=["auth"])


@router.post("/signup", response_model=TokenResponse)
def signup(payload: SignupRequest):
    email = payload.email.lower().strip()
    if db.find("users", {"email": email}):
        raise HTTPException(status_code=400, detail="An account with this email already exists")

    user_doc = {
        "email": email,
        "passwordHash": hash_password(payload.password),
        "createdAt": int(time.time() * 1000),
    }
    user_id = db.insert("users", user_doc)
    token = create_access_token(user_id)
    return TokenResponse(
        access_token=token,
        user=UserPublic(id=user_id, email=email, createdAt=user_doc["createdAt"]),
    )


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest):
    email = payload.email.lower().strip()
    matches = db.find("users", {"email": email})
    # Same error for "no such user" and "wrong password" so login can't be
    # used to probe which emails have accounts.
    if not matches or not verify_password(payload.password, matches[0].get("passwordHash", "")):
        raise HTTPException(status_code=401, detail="Incorrect email or password")

    user = matches[0]
    token = create_access_token(user["id"])
    return TokenResponse(
        access_token=token,
        user=UserPublic(id=user["id"], email=user["email"], createdAt=user.get("createdAt")),
    )


@router.get("/me", response_model=UserPublic)
def me(current_user: dict = Depends(get_current_user)):
    return UserPublic(**current_user)
