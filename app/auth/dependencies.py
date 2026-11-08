from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from ..database import db
from .security import decode_token_claims

_bearer_scheme = HTTPBearer(auto_error=False)


def get_current_user(
    credentials: HTTPAuthorizationCredentials = Depends(_bearer_scheme),
) -> dict:
    """FastAPI dependency: require a valid `Authorization: Bearer <token>`
    header and return the signed-in user's record (never the password
    hash). Every data route in main.py depends on this — it's what makes
    "everyone has their own data" actually hold.
    """
    if credentials is None:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Not authenticated",
            headers={"WWW-Authenticate": "Bearer"},
        )
    claims = decode_token_claims(credentials.credentials)
    if claims is None or not claims.get("sub"):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or expired token",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user = db.get("users", claims["sub"])
    if user is None:
        raise HTTPException(status_code=status.HTTP_401_UNAUTHORIZED, detail="User no longer exists")
    # A password reset invalidates every login issued before it (someone who resets is often
    # worried their account was accessed) — tokens carry their issue time, so compare it.
    changed_ms = user.get("passwordChangedAt")
    issued_ms = claims.get("iatms", claims.get("iat", 0) * 1000)
    if changed_ms and issued_ms <= changed_ms:
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Your password was changed — please log in again.",
            headers={"WWW-Authenticate": "Bearer"},
        )
    user.pop("passwordHash", None)
    user.pop("passwordChangedAt", None)
    return user
