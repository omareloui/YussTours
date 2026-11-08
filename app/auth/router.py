import logging
import os
import time
from typing import Optional

from fastapi import APIRouter, BackgroundTasks, Depends, HTTPException, Request

from ..database import db
from .dependencies import get_current_user
from .email import reset_ttl_minutes, send_password_reset, smtp_configured
from .ratelimit import client_ip, limiter
from .schemas import (
    ChangePasswordRequest,
    ForgotPasswordRequest,
    LoginRequest,
    MessageResponse,
    ResetPasswordRequest,
    SignupRequest,
    TokenResponse,
    UserPublic,
)
from .security import (
    create_access_token,
    hash_password,
    hash_reset_token,
    new_reset_token,
    verify_password,
)

log = logging.getLogger("uvicorn.error")
router = APIRouter(prefix="/api/auth", tags=["auth"])

# Same answer whether or not the email has an account, so this can't be used to find out who does.
FORGOT_MESSAGE = "If an account exists for that email, a reset link has been sent."
RESET_COOLDOWN_SECONDS = 60
_DUMMY_HASH = hash_password("not-a-real-password")   # lets "no such user" cost the same time as "wrong password"


def _now_ms() -> int:
    return int(time.time() * 1000)


def _signup_open() -> bool:
    return os.environ.get("ALLOW_SIGNUP", "true").strip().lower() not in ("0", "false", "no", "off")


def _token_response(user: dict, not_before_ms: int = 0) -> TokenResponse:
    return TokenResponse(
        access_token=create_access_token(user["id"], not_before_ms),
        user=UserPublic(id=user["id"], email=user["email"], createdAt=user.get("createdAt")),
    )


@router.get("/config")
def config():
    """What the sign-in screen needs to know before anyone is signed in."""
    return {"signupOpen": _signup_open(), "emailConfigured": smtp_configured()}


@router.post("/signup", response_model=TokenResponse)
def signup(payload: SignupRequest, request: Request):
    limiter.check(f"signup:ip:{client_ip(request)}", 10, 3600)
    if not _signup_open():
        raise HTTPException(status_code=403, detail="Sign-ups are closed on this server.")
    email = payload.email.lower().strip()
    if db.find("users", {"email": email}):
        raise HTTPException(status_code=400, detail="An account with this email already exists")
    user_doc = {
        "email": email,
        "passwordHash": hash_password(payload.password),
        "createdAt": _now_ms(),
    }
    user_doc["id"] = db.insert("users", user_doc)
    return _token_response(user_doc)


@router.post("/login", response_model=TokenResponse)
def login(payload: LoginRequest, request: Request):
    email = payload.email.lower().strip()
    limiter.check(f"login:ip:{client_ip(request)}", 40, 900)
    limiter.check(f"login:email:{email}", 8, 900)
    matches = db.find("users", {"email": email})
    user = matches[0] if matches else None
    ok = verify_password(payload.password, user.get("passwordHash", "") if user else _DUMMY_HASH)
    if not user or not ok:
        raise HTTPException(status_code=401, detail="Incorrect email or password")
    return _token_response(user)


@router.get("/me", response_model=UserPublic)
def me(current_user: dict = Depends(get_current_user)):
    return UserPublic(**current_user)


@router.post("/change-password", response_model=TokenResponse)
def change_password(payload: ChangePasswordRequest, current_user: dict = Depends(get_current_user)):
    """Change the signed-in user's password. Every other login is signed out (as with a reset);
    the caller gets a fresh token back so this session carries on."""
    limiter.check(f"change:user:{current_user['id']}", 10, 3600)
    user = db.get("users", current_user["id"])
    # 400, not 401: a 401 means "your login is no good" and would sign the frontend out
    if user is None or not verify_password(payload.current_password, user.get("passwordHash", "")):
        raise HTTPException(status_code=400, detail="Your current password is not correct.")
    if payload.new_password == payload.current_password:
        raise HTTPException(status_code=400, detail="The new password must be different from the current one.")
    changed_at = _now_ms()
    db.update("users", user["id"], {"passwordHash": hash_password(payload.new_password), "passwordChangedAt": changed_at})
    db.delete_many("password_resets", {"userId": user["id"]})        # an outstanding reset link shouldn't undo this
    return _token_response(user, not_before_ms=changed_at + 1)


# ---------------- password reset ----------------

def _purge_expired_resets() -> None:
    now = _now_ms()
    for r in db.find("password_resets", {}):
        if r.get("expiresAt", 0) < now:
            db.delete("password_resets", r["id"])


def _reset_base(request: Request) -> Optional[str]:
    """Where the emailed link points. It comes from APP_BASE_URL, never from the request's Host
    header in production: otherwise someone could ask for a reset with a forged Host and get the
    victim emailed a link to a site they control."""
    base = os.environ.get("APP_BASE_URL", "").strip().rstrip("/")
    if base:
        return base
    if os.environ.get("APP_ENV", "development").lower() == "production":
        return None
    return str(request.base_url).rstrip("/")


@router.post("/forgot-password", response_model=MessageResponse)
def forgot_password(payload: ForgotPasswordRequest, request: Request, background: BackgroundTasks):
    email = payload.email.lower().strip()
    limiter.check(f"forgot:ip:{client_ip(request)}", 10, 3600)
    limiter.check(f"forgot:email:{email}", 3, 3600)
    _purge_expired_resets()
    users = db.find("users", {"email": email})
    if users:
        user = users[0]
        now = _now_ms()
        recent = [r for r in db.find("password_resets", {"userId": user["id"]})
                  if now - r.get("createdAt", 0) < RESET_COOLDOWN_SECONDS * 1000]
        base = _reset_base(request)
        if base is None:
            log.error("Password reset asked for %s but APP_BASE_URL is not set, so no link was made. "
                      "Set APP_BASE_URL to the address people use (e.g. https://crm.example.com).", email)
        elif not recent:                                        # at most one link a minute per account
            db.delete_many("password_resets", {"userId": user["id"]})   # only the newest link works
            token = new_reset_token()
            db.insert("password_resets", {
                "userId": user["id"],
                "tokenHash": hash_reset_token(token),
                "createdAt": now,
                "expiresAt": now + reset_ttl_minutes() * 60 * 1000,
            })
            background.add_task(send_password_reset, user["email"], f"{base}/#reset={token}")
    return MessageResponse(message=FORGOT_MESSAGE)


@router.post("/reset-password", response_model=MessageResponse)
def reset_password(payload: ResetPasswordRequest, request: Request):
    limiter.check(f"reset:ip:{client_ip(request)}", 20, 3600)
    _purge_expired_resets()
    bad = HTTPException(status_code=400, detail="This reset link is invalid or has expired. Please ask for a new one.")
    rows = db.find("password_resets", {"tokenHash": hash_reset_token(payload.token)})
    if not rows:
        raise bad
    user = db.get("users", rows[0]["userId"])
    if user is None:
        db.delete_many("password_resets", {"userId": rows[0]["userId"]})
        raise bad
    db.update("users", user["id"], {"passwordHash": hash_password(payload.password), "passwordChangedAt": _now_ms()})
    db.delete_many("password_resets", {"userId": user["id"]})        # the link works once
    return MessageResponse(message="Your password has been changed. You can log in now.")
