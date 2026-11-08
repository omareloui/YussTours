"""Password hashing and JWT helpers.

Password hashing uses stdlib-only PBKDF2-HMAC-SHA256 (random salt, 200k
iterations) — secure and dependency-free, no C-extension (like bcrypt)
needed. JWTs use PyJWT and are signed with JWT_SECRET from the
environment; set a real random value in production (see .env.example).
"""

import hashlib
import hmac
import os
import secrets
from datetime import datetime, timedelta, timezone
from typing import Optional

import jwt

_PLACEHOLDER_SECRETS = {"dev-secret-change-me-in-production", "change-this-to-a-long-random-value"}
JWT_SECRET = os.environ.get("JWT_SECRET", "dev-secret-change-me-in-production")

# Anyone who knows the secret can mint a valid login token for any account, so a deployed
# instance (APP_ENV=production, which the Docker setup sets) won't start without a real one.
if os.environ.get("APP_ENV", "development").lower() == "production" and (
    JWT_SECRET in _PLACEHOLDER_SECRETS or len(JWT_SECRET) < 32
):
    raise RuntimeError(
        "APP_ENV=production requires JWT_SECRET to be a random value of at least 32 characters. "
        'Generate one with: python -c "import secrets; print(secrets.token_hex(32))"'
    )
JWT_ALGORITHM = "HS256"
JWT_EXPIRE_DAYS = int(os.environ.get("JWT_EXPIRE_DAYS", "30"))

_PBKDF2_ITERATIONS = 200_000


def hash_password(password: str) -> str:
    salt = secrets.token_hex(16)
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), bytes.fromhex(salt), _PBKDF2_ITERATIONS
    )
    return f"{salt}${digest.hex()}"


def verify_password(password: str, stored_hash: str) -> bool:
    try:
        salt, hex_digest = stored_hash.split("$", 1)
    except (ValueError, AttributeError):
        return False
    digest = hashlib.pbkdf2_hmac(
        "sha256", password.encode("utf-8"), bytes.fromhex(salt), _PBKDF2_ITERATIONS
    )
    return hmac.compare_digest(digest.hex(), hex_digest)


def create_access_token(user_id: str, not_before_ms: int = 0) -> str:
    now = datetime.now(timezone.utc)
    # iatms: issue time to the millisecond, so a password change can tell exactly which logins came before it.
    # not_before_ms lets a token made in the same millisecond as a password change still count as "after" it.
    iatms = max(int(now.timestamp() * 1000), not_before_ms)
    payload = {"sub": user_id, "iat": now, "iatms": iatms, "exp": now + timedelta(days=JWT_EXPIRE_DAYS)}
    return jwt.encode(payload, JWT_SECRET, algorithm=JWT_ALGORITHM)


def decode_token_claims(token: str) -> Optional[dict]:
    """Return the verified claims (sub, iat, exp) of a login token, or None if invalid/expired."""
    try:
        return jwt.decode(token, JWT_SECRET, algorithms=[JWT_ALGORITHM])
    except jwt.PyJWTError:
        return None


def decode_access_token(token: str) -> Optional[str]:
    """Return the user id encoded in a valid token, or None if invalid/expired."""
    claims = decode_token_claims(token)
    return claims.get("sub") if claims else None


def new_reset_token() -> str:
    """A single-use password-reset secret: 256 bits, URL-safe. Only its hash is ever stored."""
    return secrets.token_urlsafe(32)


def hash_reset_token(token: str) -> str:
    # Fast unsalted SHA-256 is right here (unlike for passwords): the input is 256 bits of
    # randomness, so there is nothing to brute-force, and it lets us look the record up by hash.
    return hashlib.sha256(token.encode("utf-8")).hexdigest()
