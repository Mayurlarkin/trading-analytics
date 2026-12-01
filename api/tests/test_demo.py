"""The read-only demo: invented trades, the demo login, and what a read-only user cannot do."""

from datetime import UTC, date, datetime
from decimal import Decimal
from zoneinfo import ZoneInfo

import pytest
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from app.config import get_settings
from app.models import Account, Trade, User
from app.services.demo import (
    DEMO_ACCOUNT_LABEL,
    DEMO_EMAIL,
    DEMO_TRADES,
    generate_demo_trades,
    last_weekday_on_or_before,
    seed_demo,
)
from app.throttle import get_login_throttle

TODAY = date(2026, 12, 1)  # a Tuesday
NEW_YORK = ZoneInfo("America/New_York")


# --- the invented trades --------------------------------------------------------------------


def test_the_same_day_always_gives_the_same_trades() -> None:
    assert generate_demo_trades(TODAY) == generate_demo_trades(TODAY)


def test_there_are_exactly_the_requested_number_of_trades_with_tickets_in_time_order() -> None:
    trades = generate_demo_trades(TODAY)
    assert len(trades) == DEMO_TRADES
    assert [t.ticket for t in trades] == list(range(1, DEMO_TRADES + 1))
    opens = [t.open_time for t in trades]
    assert opens == sorted(opens)


def test_history_ends_on_the_last_weekday_so_recent_periods_are_never_empty() -> None:
    saturday = date(2026, 12, 5)
    trades = generate_demo_trades(saturday)
    assert max(t.open_time for t in trades).astimezone(NEW_YORK).date() == date(2026, 12, 4)
    assert last_weekday_on_or_before(date(2026, 12, 6)) == date(2026, 12, 4)  # a Sunday
    assert last_weekday_on_or_before(date(2026, 12, 4)) == date(2026, 12, 4)  # a Friday


@pytest.mark.parametrize("today", [date(2026, 12, 1), date(2026, 5, 1), date(2026, 3, 20)])
def test_every_trade_opens_inside_a_kill_zone_on_a_weekday_whatever_the_season(today) -> None:
    zones = [(2, 5), (9, 11), (13, 15)]  # New York hours, as in the session breakdown
    for trade in generate_demo_trades(today):
        local = trade.open_time.astimezone(NEW_YORK)
        assert local.weekday() < 5
        assert any(start <= local.hour < end for start, end in zones), local


def test_the_figures_are_consistent_with_each_other() -> None:
    per_point = {"NAS100": Decimal(1), "US30": Decimal(1), "XAUUSD": Decimal(100)}
    for t in generate_demo_trades(TODAY):
        assert t.close_time > t.open_time
        sign = 1 if t.direction == "buy" else -1
        move = (t.close_price - t.open_price) * sign
        assert t.profit == (move * t.volume * per_point[t.symbol]).quantize(Decimal("0.01"))
        assert t.commission < 0 and t.swap == 0
        assert t.sl is not None and t.tp is not None
        assert (t.sl < t.open_price) == (t.direction == "buy")  # the stop is on the losing side
        assert (t.tp > t.open_price) == (t.direction == "buy")


def test_it_looks_like_ordinary_trading_not_a_money_machine() -> None:
    trades = generate_demo_trades(TODAY)
    wins = [t for t in trades if t.profit > 0]
    losses = [t for t in trades if t.profit < 0]
    assert wins and losses
    assert 0.35 < len(wins) / len(trades) < 0.55
    net = sum(t.profit + t.commission + t.swap for t in trades)
    assert Decimal("-500") < net < Decimal("2500")  # a modest result on a 10,000 balance
    assert {t.symbol for t in trades} == {"NAS100", "US30", "XAUUSD"}


# --- seeding --------------------------------------------------------------------------------


def test_seeding_creates_a_read_only_user_without_a_password(db_session: Session) -> None:
    account, result = seed_demo(db_session, TODAY)

    user = db_session.scalar(select(User).where(User.email == DEMO_EMAIL))
    assert user is not None and user.is_read_only and user.password_hash is None
    assert account.label == DEMO_ACCOUNT_LABEL and account.is_demo
    assert account.starting_balance == Decimal("10000.00")
    assert (result.created, result.updated, result.unchanged) == (DEMO_TRADES, 0, 0)


def test_seeding_again_changes_nothing(db_session: Session) -> None:
    seed_demo(db_session, TODAY)
    _, again = seed_demo(db_session, TODAY)
    assert (again.created, again.updated, again.unchanged) == (0, 0, DEMO_TRADES)
    assert db_session.scalar(select(func.count(Account.id))) == 1


def test_seeding_on_a_later_day_moves_the_dates_without_adding_trades(
    db_session: Session,
) -> None:
    seed_demo(db_session, TODAY)
    _, later = seed_demo(db_session, date(2026, 12, 15))
    assert later.created == 0 and later.updated == DEMO_TRADES
    assert db_session.scalar(select(func.count(Trade.id))) == DEMO_TRADES


def test_seeding_refuses_to_take_over_a_real_users_address(db_session: Session) -> None:
    db_session.add(User(email=DEMO_EMAIL, password_hash="x"))
    db_session.commit()
    with pytest.raises(ValueError, match="not a read-only user"):
        seed_demo(db_session, TODAY)


# --- the demo login -------------------------------------------------------------------------


@pytest.fixture
def demo_on(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setenv("DEMO_ENABLED", "true")
    get_settings.cache_clear()
    yield
    monkeypatch.undo()
    get_settings.cache_clear()


def test_the_login_page_is_told_the_demo_is_available_only_when_it_works(
    client, db_session: Session, monkeypatch: pytest.MonkeyPatch
) -> None:
    assert client.get("/auth/options").json() == {"demo_available": False}  # switched off

    monkeypatch.setenv("DEMO_ENABLED", "true")
    get_settings.cache_clear()
    try:
        assert client.get("/auth/options").json() == {"demo_available": False}  # not seeded
        seed_demo(db_session, TODAY)
        assert client.get("/auth/options").json() == {"demo_available": True}
    finally:
        monkeypatch.undo()
        get_settings.cache_clear()


def test_the_demo_login_is_refused_while_switched_off_even_if_seeded(
    client, db_session: Session
) -> None:
    seed_demo(db_session, TODAY)
    assert client.post("/auth/demo").status_code == 404


def test_the_demo_login_is_refused_until_it_is_seeded(client, demo_on) -> None:
    assert client.post("/auth/demo").status_code == 404


def demo_headers(client) -> dict[str, str]:
    response = client.post("/auth/demo")
    assert response.status_code == 200, response.text
    return {"Authorization": f"Bearer {response.json()['access_token']}"}


def test_the_demo_login_gives_a_short_read_only_session(client, db_session, demo_on) -> None:
    seed_demo(db_session, TODAY)
    response = client.post("/auth/demo")
    assert response.status_code == 200 and response.json()["expires_in"] == 3600

    headers = {"Authorization": f"Bearer {response.json()['access_token']}"}
    me = client.get("/auth/me", headers=headers).json()
    assert me["email"] == DEMO_EMAIL and me["read_only"] is True


def test_the_demo_user_can_read_everything_of_its_own(client, db_session, demo_on) -> None:
    account, _ = seed_demo(db_session, TODAY)
    headers = demo_headers(client)

    accounts = client.get("/accounts", headers=headers).json()
    assert [a["label"] for a in accounts] == [DEMO_ACCOUNT_LABEL]
    assert accounts[0]["trade_count"] == DEMO_TRADES
    for path in ("", "/summary", "/equity-curve", "/trades", "/api-keys"):
        assert client.get(f"/accounts/{account.id}{path}", headers=headers).status_code == 200
    for by in ("instrument", "session", "weekday", "hour"):
        response = client.get(f"/accounts/{account.id}/breakdown?by={by}", headers=headers)
        assert response.status_code == 200


def test_the_demo_user_cannot_change_anything(client, db_session, demo_on) -> None:
    account, _ = seed_demo(db_session, TODAY)
    headers = demo_headers(client)
    base = f"/accounts/{account.id}"

    attempts = [
        client.post("/accounts", json={"label": "Mine", "currency": "USD"}, headers=headers),
        client.patch(base, json={"label": "Hacked"}, headers=headers),
        client.post(f"{base}/api-keys", json={"label": "x"}, headers=headers),
        client.delete(f"{base}/api-keys/1", headers=headers),
        client.post(
            f"{base}/import/mt5-report?server_time=UTC&dry_run=true",
            files={"file": ("r.xlsx", b"x")},
            headers=headers,
        ),
    ]
    assert [r.status_code for r in attempts] == [403] * 5
    assert "read-only" in attempts[0].json()["detail"]

    db_session.expire_all()
    assert db_session.get(Account, account.id).label == DEMO_ACCOUNT_LABEL
    assert db_session.scalar(select(func.count(Account.id))) == 1


def test_a_normal_user_is_not_read_only(client, user_headers) -> None:
    assert client.get("/auth/me", headers=user_headers).json()["read_only"] is False
    created = client.post("/accounts", json={"label": "Another"}, headers=user_headers)
    assert created.status_code == 201


def test_a_real_user_with_the_demo_address_is_never_handed_a_demo_session(
    client, db_session: Session, demo_on
) -> None:
    db_session.add(User(email=DEMO_EMAIL, password_hash="x", is_read_only=False))
    db_session.commit()
    assert client.get("/auth/options").json() == {"demo_available": False}
    assert client.post("/auth/demo").status_code == 404


def test_the_demo_user_cannot_log_in_with_a_password(client, db_session, demo_on) -> None:
    seed_demo(db_session, TODAY)
    response = client.post(
        "/auth/login", data={"username": DEMO_EMAIL, "password": "anything-long-1"}
    )
    assert response.status_code == 401


def test_one_address_cannot_open_endless_demo_sessions(client, db_session, demo_on) -> None:
    seed_demo(db_session, TODAY)
    for _ in range(30):
        assert client.post("/auth/demo").status_code == 200
    blocked = client.post("/auth/demo")
    assert blocked.status_code == 429 and "Retry-After" in blocked.headers
    get_login_throttle.cache_clear()


def test_the_demo_user_stays_out_of_other_peoples_accounts(
    client, db_session, demo_on, account_and_key
) -> None:
    seed_demo(db_session, TODAY)
    other = account_and_key[0]
    headers = demo_headers(client)
    assert client.get(f"/accounts/{other.id}", headers=headers).status_code == 404
    assert (
        client.patch(f"/accounts/{other.id}", json={"label": "x"}, headers=headers).status_code
        == 403
    )


def test_the_default_seed_date_is_today(db_session: Session) -> None:
    seed_demo(db_session)
    latest = db_session.scalar(select(func.max(Trade.open_time)))
    assert latest is not None
    assert abs((datetime.now(UTC).date() - latest.date()).days) <= 4
