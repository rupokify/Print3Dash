"""Login: one account, a scrypt password hash, server-side sessions in an HttpOnly cookie, and brute-force throttling."""
from __future__ import annotations

import base64
import hashlib
import hmac
import secrets
import time

from fastapi import Request

from .config import Settings
from .db import Database

COOKIE = "p3d_session"
SESSION_SECONDS = 14 * 24 * 3600
MIN_PASSWORD = 8
MAX_PASSWORD = 200
SCRYPT_N, SCRYPT_R, SCRYPT_P = 2**14, 8, 1

# After this many wrong passwords from one address, logins from it are refused for a while.
MAX_FAILURES = 5
LOCKOUT_SECONDS = 300


class AuthError(Exception):
    """A problem the user can fix, such as a short password."""


def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    digest = hashlib.scrypt(password.encode(), salt=salt, n=SCRYPT_N, r=SCRYPT_R, p=SCRYPT_P, dklen=32)
    return "scrypt${}${}${}${}${}".format(SCRYPT_N, SCRYPT_R, SCRYPT_P, base64.b64encode(salt).decode(), base64.b64encode(digest).decode())


def verify_password(password: str, stored: str) -> bool:
    try:
        scheme, n, r, p, salt_b64, digest_b64 = stored.split("$")
        if scheme != "scrypt":
            return False
        digest = hashlib.scrypt(password.encode(), salt=base64.b64decode(salt_b64), n=int(n), r=int(r), p=int(p), dklen=32)
        return hmac.compare_digest(digest, base64.b64decode(digest_b64))
    except (ValueError, TypeError):
        return False


def _token_hash(token: str) -> str:
    return hashlib.sha256(token.encode()).hexdigest()


class Auth:
    def __init__(self, db: Database, settings: Settings):
        self.db, self.settings = db, settings
        self._failures: dict[str, tuple[int, float]] = {}
        self._dummy = hash_password("not-a-real-password")  # equalises timing when the user name is wrong
        if settings.auth_enabled and settings.auth_password:
            self._apply_env_account()

    # ---- account
    @property
    def enabled(self) -> bool:
        return self.settings.auth_enabled

    def has_user(self) -> bool:
        return bool(self.db.get_setting("auth_hash"))

    def username(self) -> str:
        return self.db.get_setting("auth_user") or ""

    def validate(self, username: str, password: str) -> tuple[str, str]:
        username = (username or "").strip()
        if not 1 <= len(username) <= 40:
            raise AuthError("Choose a user name between 1 and 40 characters.")
        if len(password or "") < MIN_PASSWORD:
            raise AuthError(f"Use a password of at least {MIN_PASSWORD} characters.")
        if len(password) > MAX_PASSWORD:
            raise AuthError("That password is too long.")
        return username, password

    def set_account(self, username: str, password: str) -> None:
        username, password = self.validate(username, password)
        self.db.set_setting("auth_user", username)
        self.db.set_setting("auth_hash", hash_password(password))

    def _apply_env_account(self) -> None:
        """PRINT3DASH_PASSWORD always wins, so a locked-out NAS user can recover by setting it and restarting."""
        user = self.settings.auth_username or "admin"
        stored = self.db.get_setting("auth_hash")
        if self.username() != user or not stored or not verify_password(self.settings.auth_password, stored):
            self.set_account(user, self.settings.auth_password)
            self.db.delete_sessions()

    def check_login(self, username: str, password: str) -> bool:
        stored = self.db.get_setting("auth_hash") or self._dummy
        ok = verify_password(password or "", stored)
        same_user = hmac.compare_digest((username or "").strip().encode(), self.username().encode())
        return bool(ok and same_user and self.has_user())

    # ---- sessions
    def new_session(self, username: str) -> str:
        token = secrets.token_urlsafe(32)
        now = time.time()
        self.db.purge_sessions(now)
        self.db.add_session(_token_hash(token), username, now, now + SESSION_SECONDS)
        return token

    def token_of(self, request: Request) -> str | None:
        return request.cookies.get(COOKIE)

    def session_user(self, request: Request) -> str | None:
        token = self.token_of(request)
        if not token:
            return None
        row = self.db.get_session(_token_hash(token))
        if not row or row["expires"] < time.time():
            return None
        return row["username"]

    def revoke(self, token: str | None) -> None:
        if token:
            self.db.delete_session(_token_hash(token))

    def revoke_others(self, keep_token: str | None) -> None:
        self.db.delete_sessions(keep=_token_hash(keep_token) if keep_token else None)

    # ---- throttling
    def retry_after(self, ip: str) -> int:
        count, first = self._failures.get(ip, (0, 0.0))
        if count >= MAX_FAILURES:
            left = first + LOCKOUT_SECONDS - time.time()
            if left > 0:
                return int(left) + 1
            self._failures.pop(ip, None)
        return 0

    def record_failure(self, ip: str) -> None:
        count, first = self._failures.get(ip, (0, time.time()))
        if time.time() - first > LOCKOUT_SECONDS:
            count, first = 0, time.time()
        self._failures[ip] = (count + 1, first)
        if len(self._failures) > 1000:  # keep memory bounded
            self._failures = dict(sorted(self._failures.items(), key=lambda kv: kv[1][1])[-500:])

    def clear_failures(self, ip: str) -> None:
        self._failures.pop(ip, None)
