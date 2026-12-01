"""Limits for repeated sign-in failures (brute-force protection).

State lives in this process's memory. That is right for one API process (what the Compose stack
and the free-tier deploy run); with several workers each would count on its own, so the limits
would be looser than configured. Moving the counters to the database or Redis is the upgrade
if the API is ever scaled out.
"""

import time
from collections import deque
from collections.abc import Callable
from functools import lru_cache

from app.config import get_settings

# Bounds memory when someone sprays many different emails or addresses at the login.
MAX_TRACKED_KEYS = 10_000


class FailureLimiter:
    """At most ``limit`` events per key inside a sliding window of ``window`` seconds."""

    def __init__(
        self,
        limit: int,
        window: float,
        clock: Callable[[], float] = time.monotonic,
        max_keys: int = MAX_TRACKED_KEYS,
    ) -> None:
        self.limit = limit
        self.window = window
        self._clock = clock
        self._max_keys = max_keys
        self._events: dict[str, deque[float]] = {}

    def _recent(self, key: str) -> deque[float]:
        events = self._events.get(key)
        if events is None:
            return deque()
        cutoff = self._clock() - self.window
        while events and events[0] <= cutoff:
            events.popleft()
        if not events:
            del self._events[key]
        return events

    def retry_after(self, key: str) -> int | None:
        """Seconds to wait before another event is allowed, or None if one is allowed now."""
        events = self._recent(key)
        if len(events) < self.limit:
            return None
        # The oldest event inside the window is the one that has to age out first.
        wait = events[0] + self.window - self._clock()
        return max(1, int(wait) + 1)

    def record(self, key: str) -> None:
        if key not in self._events and len(self._events) >= self._max_keys:
            self._make_room()
        self._events.setdefault(key, deque()).append(self._clock())

    def clear(self, key: str) -> None:
        self._events.pop(key, None)

    def _make_room(self) -> None:
        for key in list(self._events):
            self._recent(key)  # drops keys whose events have all expired
        # Still full of live keys: forget the oldest ones rather than grow without bound.
        while len(self._events) >= self._max_keys:
            del self._events[next(iter(self._events))]


class LoginThrottle:
    """Failed sign-ins are counted per email and per network address.

    The email is counted whether or not it belongs to a user, so the "too many attempts" answer
    never reveals which emails exist. Counting per address as well stops one machine from
    working through many emails."""

    def __init__(
        self,
        *,
        max_per_email: int,
        max_per_ip: int,
        window: float,
        demo_per_ip: int = 30,
        demo_window: float = 3600,
        clock: Callable[[], float] = time.monotonic,
    ) -> None:
        self._by_email = FailureLimiter(max_per_email, window, clock)
        self._by_ip = FailureLimiter(max_per_ip, window, clock)
        self._demo = FailureLimiter(demo_per_ip, demo_window, clock)

    def blocked(self, email: str, ip: str) -> int | None:
        waits = [self._by_email.retry_after(email), self._by_ip.retry_after(ip)]
        known = [w for w in waits if w is not None]
        return max(known) if known else None

    def failed(self, email: str, ip: str) -> None:
        self._by_email.record(email)
        self._by_ip.record(ip)

    def succeeded(self, email: str) -> None:
        self._by_email.clear(email)

    def demo_blocked(self, ip: str) -> int | None:
        return self._demo.retry_after(ip)

    def demo_used(self, ip: str) -> None:
        self._demo.record(ip)


@lru_cache
def get_login_throttle() -> LoginThrottle:
    settings = get_settings()
    return LoginThrottle(
        max_per_email=settings.login_max_failures_per_email,
        max_per_ip=settings.login_max_failures_per_ip,
        window=settings.login_window_seconds,
    )
