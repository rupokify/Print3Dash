import dataclasses
import time

import pytest
from fastapi.testclient import TestClient

from print3dash.api import create_app
from print3dash.auth import COOKIE, Auth, hash_password, verify_password
from conftest import FakeMoonraker


def client(settings, db, **kw):
    s = dataclasses.replace(settings, auth_enabled=True, **kw)
    if not db.printers():
        db.add_printer("Test", "10.0.0.1")
    app = create_app(s, db=db, mr_factory=FakeMoonraker, run_background=False)
    return TestClient(app), app.state.auth


def signed_up(settings, db):
    c, auth = client(settings, db)
    assert c.post("/api/auth/setup", json={"username": "ada", "password": "correct horse"}).status_code == 200
    return c, auth


def test_password_hashes_verify_and_differ():
    h1, h2 = hash_password("secret-pass"), hash_password("secret-pass")
    assert h1 != h2 and h1.startswith("scrypt$")          # salted
    assert verify_password("secret-pass", h1) and not verify_password("wrong", h1)
    assert not verify_password("x", "garbage") and not verify_password("x", "md5$1$2$3$4$5")


def test_fresh_install_asks_for_setup_and_blocks_data(settings, db):
    c, _ = client(settings, db)
    st = c.get("/api/auth/status").json()
    assert st == {"enabled": True, "setup_needed": True, "authenticated": False, "username": ""}
    r = c.get("/api/overview")
    assert r.status_code == 401 and r.json()["setup"] is True
    assert c.get("/api/health").status_code == 200       # open for Docker health checks
    assert c.get("/").status_code == 200                  # the page itself loads


def test_setup_signs_in_once_only(settings, db):
    c, _ = signed_up(settings, db)
    assert c.get("/api/overview").status_code == 200
    assert c.get("/api/auth/status").json()["username"] == "ada"
    again = c.post("/api/auth/setup", json={"username": "evil", "password": "another one!"})
    assert again.status_code == 409


def test_setup_validates_password_and_name(settings, db):
    c, _ = client(settings, db)
    assert c.post("/api/auth/setup", json={"username": "ada", "password": "short"}).status_code == 400
    assert c.post("/api/auth/setup", json={"username": "  ", "password": "long enough"}).status_code == 400


def test_session_cookie_is_httponly_and_samesite(settings, db):
    c, _ = client(settings, db)
    r = c.post("/api/auth/setup", json={"username": "ada", "password": "correct horse"})
    cookie = r.headers["set-cookie"].lower()
    assert COOKIE in cookie and "httponly" in cookie and "samesite=lax" in cookie and "secure" not in cookie
    r = c.post("/api/auth/logout")
    assert c.get("/api/overview").status_code == 401


def test_secure_flag_behind_https_proxy(settings, db):
    c, _ = client(settings, db)
    r = c.post("/api/auth/setup", json={"username": "ada", "password": "correct horse"}, headers={"x-forwarded-proto": "https"})
    assert "secure" in r.headers["set-cookie"].lower()


def test_login_right_and_wrong(settings, db):
    c, _ = signed_up(settings, db)
    c.post("/api/auth/logout")
    assert c.post("/api/auth/login", json={"username": "ada", "password": "nope nope"}).status_code == 401
    assert c.post("/api/auth/login", json={"username": "bob", "password": "correct horse"}).status_code == 401
    assert c.get("/api/live").status_code == 401
    assert c.post("/api/auth/login", json={"username": "ada", "password": "correct horse"}).status_code == 200
    assert c.get("/api/live").status_code == 200


def test_bad_session_cookie_is_rejected(settings, db):
    c, _ = client(settings, db)
    c.cookies.set(COOKIE, "forged-token")
    assert c.get("/api/overview").status_code == 401


def test_repeated_failures_lock_out(settings, db):
    c, _ = signed_up(settings, db)
    c.post("/api/auth/logout")
    for _ in range(5):
        assert c.post("/api/auth/login", json={"username": "ada", "password": "bad password"}).status_code == 401
    r = c.post("/api/auth/login", json={"username": "ada", "password": "correct horse"})   # even the right one waits
    assert r.status_code == 429 and int(r.headers["retry-after"]) > 0


def test_expired_session_is_rejected(settings, db):
    c, auth = signed_up(settings, db)
    with db.lock:
        db.conn.execute("UPDATE sessions SET expires=?", (time.time() - 1,))
        db.conn.commit()
    assert c.get("/api/overview").status_code == 401


def test_change_password_signs_out_other_devices(settings, db):
    c1, _ = signed_up(settings, db)
    c2 = TestClient(c1.app)
    assert c2.post("/api/auth/login", json={"username": "ada", "password": "correct horse"}).status_code == 200
    r = c1.post("/api/auth/password", json={"current": "wrong one!!", "new": "brand new pass"})
    assert r.status_code == 403
    assert c1.post("/api/auth/password", json={"current": "correct horse", "new": "short"}).status_code == 400
    assert c1.post("/api/auth/password", json={"current": "correct horse", "new": "brand new pass"}).status_code == 200
    assert c1.get("/api/overview").status_code == 200          # this device stays signed in
    assert c2.get("/api/overview").status_code == 401          # the other one is out
    c1.post("/api/auth/logout")
    assert c1.post("/api/auth/login", json={"username": "ada", "password": "brand new pass"}).status_code == 200


def test_cross_site_writes_are_refused(settings, db):
    c, _ = signed_up(settings, db)
    r = c.put("/api/settings", json={"record": True}, headers={"origin": "https://evil.example"})
    assert r.status_code == 403
    ok = c.put("/api/settings", json={"record": True}, headers={"origin": "http://testserver"})
    assert ok.status_code == 200


def test_login_off_leaves_everything_open(settings, db):
    s = dataclasses.replace(settings, auth_enabled=False)
    db.add_printer("Test", "10.0.0.1")
    c = TestClient(create_app(s, db=db, mr_factory=FakeMoonraker, run_background=False))
    assert c.get("/api/overview").status_code == 200
    assert c.get("/api/auth/status").json()["authenticated"] is True
    assert c.post("/api/auth/login", json={"username": "a", "password": "b"}).status_code == 400


def test_password_from_environment_creates_and_resets_account(settings, db):
    c, auth = client(settings, db, auth_username="nas", auth_password="from-the-env")
    assert c.post("/api/auth/login", json={"username": "nas", "password": "from-the-env"}).status_code == 200
    # lost the password? set a new one in the environment and restart: the old password and sessions stop working
    c2, _ = client(settings, db, auth_username="nas", auth_password="a-new-one-123")
    assert c2.post("/api/auth/login", json={"username": "nas", "password": "from-the-env"}).status_code == 401
    assert c2.post("/api/auth/login", json={"username": "nas", "password": "a-new-one-123"}).status_code == 200
    assert c.get("/api/overview").status_code == 401


def test_timelapse_proxy_rejects_bad_names(settings, db):
    c, _ = signed_up(settings, db)
    assert c.get("/api/timelapse/..%2Fsecret.mp4").status_code in (400, 404)
    assert c.get("/api/timelapse/notes.txt").status_code == 400
