"""Brute-force protection, request size limits and security headers."""

import pytest
from fastapi.testclient import TestClient
from sqlalchemy.orm import Session

from app.config import Settings, get_settings
from app.main import app
from app.services.users import set_password
from app.throttle import FailureLimiter, LoginThrottle, get_login_throttle
from tests.conftest import TEST_PASSWORD


class Clock:
    def __init__(self) -> None:
        self.now = 1000.0

    def __call__(self) -> float:
        return self.now


def login(client: TestClient, email: str, password: str, **kwargs):
    return client.post("/auth/login", data={"username": email, "password": password}, **kwargs)


# --- the limiter itself -------------------------------------------------------------------


def test_limiter_allows_up_to_the_limit_then_says_how_long_to_wait() -> None:
    clock = Clock()
    limiter = FailureLimiter(3, 60, clock)
    for _ in range(3):
        assert limiter.retry_after("a") is None
        limiter.record("a")
    assert limiter.retry_after("a") == 61  # whole seconds, rounded up
    clock.now += 30
    assert limiter.retry_after("a") == 31
    assert limiter.retry_after("someone-else") is None


def test_limiter_forgets_events_when_the_window_passes() -> None:
    clock = Clock()
    limiter = FailureLimiter(2, 60, clock)
    limiter.record("a")
    limiter.record("a")
    assert limiter.retry_after("a") is not None
    clock.now += 60  # the window is half-open: an event exactly one window old is gone
    assert limiter.retry_after("a") is None


def test_the_window_slides_it_does_not_reset_all_at_once() -> None:
    clock = Clock()
    limiter = FailureLimiter(2, 60, clock)
    limiter.record("a")
    clock.now += 40
    limiter.record("a")
    clock.now += 21  # the first event (61 s old) is gone, the second (21 s old) is not
    assert limiter.retry_after("a") is None
    limiter.record("a")
    assert limiter.retry_after("a") == 40  # now waiting for the 21 s old one to reach 60 s


def test_clear_forgets_a_key() -> None:
    limiter = FailureLimiter(1, 60, Clock())
    limiter.record("a")
    limiter.clear("a")
    assert limiter.retry_after("a") is None


def test_the_number_of_tracked_keys_is_bounded() -> None:
    clock = Clock()
    limiter = FailureLimiter(5, 60, clock, max_keys=3)
    for name in "abc":
        limiter.record(name)
    clock.now += 61  # all three have expired, so the next key makes room by dropping them
    limiter.record("d")
    assert list(limiter._events) == ["d"]

    for name in "efg":  # now genuinely over the cap with live keys: the oldest is forgotten
        limiter.record(name)
    assert len(limiter._events) == 3 and "d" not in limiter._events


def test_throttle_blocks_on_either_the_email_or_the_address() -> None:
    throttle = LoginThrottle(max_per_email=2, max_per_ip=3, window=60, clock=Clock())
    throttle.failed("a@x.com", "1.1.1.1")
    throttle.failed("a@x.com", "2.2.2.2")
    assert throttle.blocked("a@x.com", "9.9.9.9") is not None  # same email, any address
    assert throttle.blocked("b@x.com", "9.9.9.9") is None
    throttle.failed("c@x.com", "1.1.1.1")
    throttle.failed("e@x.com", "1.1.1.1")  # third failure from 1.1.1.1
    assert throttle.blocked("d@x.com", "1.1.1.1") is not None  # same address, any email


def test_a_good_login_clears_the_email_count_but_not_the_address_count() -> None:
    throttle = LoginThrottle(max_per_email=2, max_per_ip=2, window=60, clock=Clock())
    throttle.failed("a@x.com", "1.1.1.1")
    throttle.succeeded("a@x.com")
    assert throttle.blocked("a@x.com", "9.9.9.9") is None
    throttle.failed("b@x.com", "1.1.1.1")
    assert throttle.blocked("zzz@x.com", "1.1.1.1") is not None


# --- the login endpoint ---------------------------------------------------------------------


@pytest.fixture
def known_user(db_session: Session, account_and_key) -> str:
    set_password(db_session, "trader@example.com", TEST_PASSWORD)
    return "trader@example.com"


def test_five_wrong_passwords_lock_the_email_even_for_the_right_password(
    client, known_user
) -> None:
    for _ in range(5):
        assert login(client, known_user, "wrong-password-1").status_code == 401

    blocked = login(client, known_user, TEST_PASSWORD)
    assert blocked.status_code == 429
    assert "try again in about 15 minutes" in blocked.json()["detail"]
    assert 1 <= int(blocked.headers["Retry-After"]) <= 900


def test_a_correct_login_in_between_resets_the_email_count(client, known_user) -> None:
    for _ in range(4):
        login(client, known_user, "wrong-password-1")
    assert login(client, known_user, TEST_PASSWORD).status_code == 200
    for _ in range(4):
        assert login(client, known_user, "wrong-password-1").status_code == 401
    assert login(client, known_user, TEST_PASSWORD).status_code == 200


def test_unknown_emails_are_locked_the_same_way_so_nothing_is_revealed(client) -> None:
    for _ in range(5):
        assert login(client, "nobody@example.com", "wrong-password-1").status_code == 401
    assert login(client, "nobody@example.com", "wrong-password-1").status_code == 429


def test_email_case_and_spaces_do_not_dodge_the_lock(client, known_user) -> None:
    for variant in ["trader@example.com", " TRADER@example.com", "Trader@Example.com"] * 2:
        login(client, variant, "wrong-password-1")
    assert login(client, "  trader@EXAMPLE.com ", TEST_PASSWORD).status_code == 429


def test_one_address_cannot_work_through_many_emails(client) -> None:
    for i in range(20):
        assert login(client, f"user{i}@example.com", "wrong-password-1").status_code == 401
    assert login(client, "yet-another@example.com", "wrong-password-1").status_code == 429


def test_a_locked_login_does_no_password_hashing(client, known_user, monkeypatch) -> None:
    for _ in range(5):
        login(client, known_user, "wrong-password-1")

    def explode(*_args, **_kwargs):
        raise AssertionError("passwords must not be checked while locked out")

    monkeypatch.setattr("app.routers.auth.authenticate", explode)
    assert login(client, known_user, TEST_PASSWORD).status_code == 429


def test_the_limits_follow_the_settings(client, known_user) -> None:
    strict = LoginThrottle(max_per_email=1, max_per_ip=50, window=60)
    app.dependency_overrides[get_login_throttle] = lambda: strict
    try:
        assert login(client, known_user, "wrong-password-1").status_code == 401
        assert login(client, known_user, TEST_PASSWORD).status_code == 429
    finally:
        app.dependency_overrides.pop(get_login_throttle, None)


def test_the_address_comes_from_the_proxy_header_only_when_trusted(client, monkeypatch) -> None:
    def spray(headers_for):
        for i in range(20):
            login(client, f"user{i}@example.com", "wrong-password-1", headers=headers_for(i))

    # Not trusted: the header is ignored, so changing it does not help the caller.
    spray(lambda i: {"X-Forwarded-For": f"10.0.0.{i}"})
    assert login(client, "x@example.com", "wrong-password-1").status_code == 429

    get_login_throttle.cache_clear()
    monkeypatch.setenv("TRUST_PROXY_HEADERS", "true")
    get_settings.cache_clear()
    try:
        # Trusted: the proxy's last entry counts, earlier (caller-supplied) entries do not.
        spray(lambda i: {"X-Forwarded-For": f"6.6.6.{i}, 203.0.113.9"})
        blocked = login(
            client,
            "x@example.com",
            "wrong-password-1",
            headers={"X-Forwarded-For": "1.2.3.4, 203.0.113.9"},
        )
        assert blocked.status_code == 429
        other = login(
            client, "x@example.com", "wrong-password-1", headers={"X-Forwarded-For": "198.51.100.7"}
        )
        assert other.status_code == 401
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()


# --- request size limits ----------------------------------------------------------------


def test_a_large_json_body_is_refused_before_it_is_read(client, auth_headers) -> None:
    big = b" " * 1_100_000
    response = client.post(
        "/ingest/trades", content=big, headers={**auth_headers, "Content-Type": "application/json"}
    )
    assert response.status_code == 413
    assert response.json() == {"detail": "the request is too large"}


def test_a_body_sent_in_chunks_is_counted_as_it_arrives(client, auth_headers) -> None:
    def chunks():
        for _ in range(12):
            yield b" " * 100_000  # no Content-Length: only the running total can catch it

    response = client.post(
        "/ingest/trades",
        content=chunks(),
        headers={**auth_headers, "Content-Type": "application/json"},
    )
    assert response.status_code == 413


def test_an_invalid_content_length_is_a_400(client) -> None:
    response = client.post("/auth/login", content=b"x=1", headers={"Content-Length": "abc"})
    assert response.status_code in (400, 422)  # the HTTP client may refuse to send it at all


def test_normal_requests_pass_the_size_limit(client, auth_headers) -> None:
    response = client.post("/ingest/trades", json=[], headers=auth_headers)
    assert response.status_code != 413


def test_uploads_get_the_bigger_limit(client, account_and_key, user_headers) -> None:
    account = account_and_key[0]
    path = f"/accounts/{account.id}/import/mt5-report?server_time=UTC"
    small = client.post(path, files={"file": ("r.xlsx", b"x" * 2_000_000)}, headers=user_headers)
    assert small.status_code == 400  # past the size limit, rejected for not being a report

    huge = client.post(path, files={"file": ("r.xlsx", b"x" * 12_000_000)}, headers=user_headers)
    assert huge.status_code == 413


def test_the_size_limit_answer_still_carries_cors_headers(client, auth_headers) -> None:
    response = client.post(
        "/ingest/trades",
        content=b" " * 1_100_000,
        headers={**auth_headers, "Origin": "http://localhost:5173"},
    )
    assert response.status_code == 413
    assert response.headers["access-control-allow-origin"] == "http://localhost:5173"


# --- security headers -------------------------------------------------------------------


def test_api_answers_carry_security_headers(client) -> None:
    response = client.get("/health")
    assert response.headers["x-content-type-options"] == "nosniff"
    assert response.headers["x-frame-options"] == "DENY"
    assert response.headers["referrer-policy"] == "no-referrer"
    assert response.headers["cache-control"] == "no-store"
    assert "frame-ancestors 'none'" in response.headers["content-security-policy"]
    assert "strict-transport-security" not in response.headers  # development, plain http


def test_errors_carry_them_too(client) -> None:
    for response in (client.get("/accounts"), client.get("/does-not-exist")):
        assert response.headers["x-content-type-options"] == "nosniff"
        assert response.headers["cache-control"] == "no-store"


def test_the_interactive_docs_are_not_given_the_api_only_policy(client) -> None:
    response = client.get("/docs")
    assert response.status_code == 200
    assert "content-security-policy" not in response.headers
    assert response.headers["x-content-type-options"] == "nosniff"


def test_hsts_is_sent_outside_development() -> None:
    from fastapi import FastAPI

    from app.middleware import SecurityHeadersMiddleware

    inner = FastAPI()

    @inner.get("/ping")
    def ping() -> dict[str, bool]:
        return {"ok": True}

    inner.add_middleware(SecurityHeadersMiddleware, hsts=True)
    response = TestClient(inner).get("/ping")
    assert response.headers["strict-transport-security"].startswith("max-age=")


def test_a_header_the_app_set_itself_is_not_overwritten() -> None:
    from fastapi import FastAPI, Response

    from app.middleware import SecurityHeadersMiddleware

    inner = FastAPI()

    @inner.get("/cached")
    def cached(response: Response) -> dict[str, bool]:
        response.headers["Cache-Control"] = "max-age=60"
        return {"ok": True}

    inner.add_middleware(SecurityHeadersMiddleware)
    assert TestClient(inner).get("/cached").headers["cache-control"] == "max-age=60"


# --- settings ---------------------------------------------------------------------------


def test_a_wildcard_cors_origin_is_refused_outside_development() -> None:
    secret = "x" * 40
    with pytest.raises(ValueError, match="CORS_ORIGINS"):
        Settings(environment="production", jwt_secret=secret, cors_origins="*")
    Settings(environment="production", jwt_secret=secret, cors_origins="https://app.example.com")
    Settings(environment="development", cors_origins="*")  # local experiments stay possible


def test_an_oversized_declared_body_never_reaches_the_app() -> None:
    import asyncio

    from app.middleware import BodyLimitMiddleware

    called = False
    sent: list[dict] = []

    async def inner(scope, receive, send) -> None:
        nonlocal called
        called = True

    async def receive():
        raise AssertionError("the body must not be read")

    async def send(message) -> None:
        sent.append(message)

    middleware = BodyLimitMiddleware(inner, default_limit=10, upload_limit=100)
    scope = {
        "type": "http",
        "path": "/ingest/trades",
        "headers": [(b"content-length", b"11")],
    }
    asyncio.run(middleware(scope, receive, send))
    assert not called and sent[0]["status"] == 413

    sent.clear()
    scope = {
        "type": "http",
        "path": "/x/import/mt5-report",
        "headers": [(b"content-length", b"11")],
    }
    asyncio.run(middleware(scope, receive, send))
    assert called  # 11 bytes is fine for an upload


def test_when_both_limits_apply_the_longer_wait_is_reported() -> None:
    clock = Clock()
    throttle = LoginThrottle(max_per_email=1, max_per_ip=2, window=100, clock=clock)
    throttle.failed("x@x.com", "1.1.1.1")  # t=1000
    clock.now += 50
    throttle.failed("a@x.com", "1.1.1.1")  # t=1050
    # The address is free again when the t=1000 failure ages out (51 s); a@x.com only when its
    # own t=1050 failure does (101 s). Both apply to a@x.com, so the longer one is reported.
    assert throttle.blocked("a@x.com", "1.1.1.1") == 101
    assert throttle.blocked("someone@x.com", "1.1.1.1") == 51


def test_the_production_app_sends_hsts(monkeypatch) -> None:
    from app.main import create_app

    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.setenv("JWT_SECRET", "x" * 40)
    monkeypatch.setenv("CORS_ORIGINS", "https://app.example.com")
    get_settings.cache_clear()
    try:
        assert "strict-transport-security" in TestClient(create_app()).get("/health").headers
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()
