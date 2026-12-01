"""The public demo: a read-only user with an account full of invented trades.

Nothing here comes from real trading. The trades are generated from a fixed random seed, so
the demo looks the same every time it is built; only the dates move so that it always ends
at the most recent weekday ("last 30 days" is never empty)."""

import random
from datetime import UTC, date, datetime, timedelta
from decimal import Decimal
from zoneinfo import ZoneInfo

from sqlalchemy.orm import Session

from app.models import Account, User
from app.schemas import IngestResult, TradeIn
from app.services.accounts import add_account
from app.services.ingest import ingest_trades
from app.services.users import find_user_by_email

# ".invalid" is reserved by the internet standards: this address can never belong to anyone.
DEMO_EMAIL = "demo@demo.invalid"
DEMO_ACCOUNT_LABEL = "Demo account"
DEMO_STARTING_BALANCE = Decimal("10000.00")
DEMO_TRADES = 240
SEED = 13

NEW_YORK = ZoneInfo("America/New_York")

# (name, first hour, last hour + 1, share of trades, chance of winning) in New York time.
_SESSIONS = (
    ("London", 2, 5, 0.30, 0.40),
    ("New York AM", 9, 11, 0.45, 0.48),
    ("New York PM", 13, 15, 0.25, 0.33),
)
# symbol -> (share, price, lots, dollars per price point per lot, stop distance in points)
_INSTRUMENTS = {
    "NAS100": (0.45, Decimal("21500"), Decimal("2.0"), Decimal("1"), Decimal("40")),
    "US30": (0.35, Decimal("44000"), Decimal("1.0"), Decimal("1"), Decimal("80")),
    "XAUUSD": (0.20, Decimal("2650"), Decimal("0.2"), Decimal("100"), Decimal("4")),
}
_COMMISSION_PER_LOT = Decimal("0.50")


def last_weekday_on_or_before(day: date) -> date:
    while day.weekday() >= 5:
        day -= timedelta(days=1)
    return day


def _trading_days_back(end: date, count: int) -> list[date]:
    days: list[date] = []
    day = last_weekday_on_or_before(end)
    while len(days) < count:
        days.append(day)
        day = last_weekday_on_or_before(day - timedelta(days=1))
    return days


def generate_demo_trades(today: date, count: int = DEMO_TRADES) -> list[TradeIn]:
    """``count`` invented closed trades over the weekdays ending at the last one before today.

    Every trade opens inside one of the three kill zones (New York time, so daylight saving is
    right), tickets are 1..count in time order, and a trade's profit follows from the price
    move, so the figures are consistent."""
    rng = random.Random(SEED)
    # Two trades on most days, one on some; walk back from the end until there are enough.
    slots: list[date] = []
    for day in _trading_days_back(today, count):
        slots += [day] * rng.choice([1, 2, 2, 3])
        if len(slots) >= count:
            break
    slots = slots[:count]  # the newest days; trades are put in time order below

    session_weights = [s[3] for s in _SESSIONS]
    symbols = list(_INSTRUMENTS)
    symbol_weights = [_INSTRUMENTS[s][0] for s in symbols]

    drafts = []
    for day in slots:
        name, first, after, _, win_chance = rng.choices(_SESSIONS, weights=session_weights)[0]
        opened_local = datetime(
            day.year, day.month, day.day, rng.randrange(first, after), rng.randrange(60),
            tzinfo=NEW_YORK,
        )  # fmt: skip
        drafts.append((opened_local.astimezone(UTC), win_chance, name))
    drafts.sort(key=lambda d: d[0])

    trades: list[TradeIn] = []
    for ticket, (opened, win_chance, _name) in enumerate(drafts, start=1):
        symbol = rng.choices(symbols, weights=symbol_weights)[0]
        _, base_price, lots, per_point, stop = _INSTRUMENTS[symbol]
        won = rng.random() < win_chance
        r_multiple = rng.uniform(0.9, 1.7) if won else -rng.uniform(0.8, 1.0)
        move = (stop * Decimal(str(round(r_multiple, 3)))).quantize(Decimal("0.01"))
        profit = (move * lots * per_point).quantize(Decimal("0.01"))

        direction = rng.choice(["buy", "sell"])
        sign = 1 if direction == "buy" else -1
        open_price = (base_price + Decimal(str(round(rng.uniform(-300, 300), 2)))).quantize(
            Decimal("0.01")
        )
        if symbol == "XAUUSD":
            open_price = (base_price + Decimal(str(round(rng.uniform(-60, 60), 2)))).quantize(
                Decimal("0.01")
            )
        close_price = open_price + sign * move
        minutes = rng.randrange(10, 90) if won else rng.randrange(3, 60)
        trades.append(
            TradeIn(
                ticket=ticket,
                symbol=symbol,
                direction=direction,
                volume=lots,
                open_time=opened,
                close_time=opened + timedelta(minutes=minutes),
                open_price=open_price,
                close_price=close_price,
                sl=open_price - sign * stop,
                tp=open_price + sign * stop * 2,
                commission=-(lots * _COMMISSION_PER_LOT).quantize(Decimal("0.01")),
                swap=Decimal("0"),
                profit=profit,
                strategy_tag="Demo strategy",
            )
        )
    return trades


def find_demo_user(db: Session) -> User | None:
    user = find_user_by_email(db, DEMO_EMAIL)
    return user if user is not None and user.is_read_only else None


def seed_demo(db: Session, today: date | None = None) -> tuple[Account, IngestResult]:
    """Create (or refresh) the demo user, its account and its trades. Safe to repeat."""
    user = find_user_by_email(db, DEMO_EMAIL)
    if user is None:
        user = User(email=DEMO_EMAIL, is_read_only=True)
        db.add(user)
        db.commit()
    elif not user.is_read_only:
        raise ValueError(f"{DEMO_EMAIL} exists but is not a read-only user; refusing to touch it")

    account = next((a for a in user.accounts if a.label == DEMO_ACCOUNT_LABEL), None)
    if account is None:
        account = add_account(
            db,
            user,
            label=DEMO_ACCOUNT_LABEL,
            broker="Sample data",
            currency="USD",
            starting_balance=DEMO_STARTING_BALANCE,
            is_demo=True,
            server_timezone="ny_close",
        )
    trades = generate_demo_trades(today or datetime.now(UTC).date())
    return account, ingest_trades(db, account, trades)
