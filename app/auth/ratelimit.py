"""A small in-memory rate limiter for the sign-in, sign-up and password-reset routes.

It stops someone guessing passwords or flooding a mailbox. It lives in this process only, so
if you ever run several workers each one counts separately (fine for a single small server).
Set RATE_LIMIT_DISABLED=1 to turn it off (the tests do).
"""

import os
import threading
import time
from collections import defaultdict, deque

from fastapi import HTTPException, Request


class RateLimiter:
    def __init__(self) -> None:
        self._hits: dict[str, deque] = defaultdict(deque)
        self._lock = threading.Lock()

    @staticmethod
    def enabled() -> bool:
        return os.environ.get("RATE_LIMIT_DISABLED", "").strip().lower() not in ("1", "true", "yes")

    def reset(self) -> None:
        with self._lock:
            self._hits.clear()

    def check(self, key: str, limit: int, window_seconds: int) -> None:
        """Count one attempt under `key`; raise 429 once more than `limit` happen inside the window."""
        if not self.enabled():
            return
        now = time.monotonic()
        with self._lock:
            if len(self._hits) > 20000:                       # keep memory bounded
                for k in [k for k, q in self._hits.items() if not q or now - q[-1] > 3600]:
                    del self._hits[k]
            q = self._hits[key]
            while q and now - q[0] > window_seconds:
                q.popleft()
            if len(q) >= limit:
                wait = int(window_seconds - (now - q[0])) + 1
                raise HTTPException(
                    status_code=429,
                    detail="Too many attempts. Please wait a few minutes and try again.",
                    headers={"Retry-After": str(wait)},
                )
            q.append(now)


limiter = RateLimiter()


def client_ip(request: Request) -> str:
    return request.client.host if request.client else "unknown"
