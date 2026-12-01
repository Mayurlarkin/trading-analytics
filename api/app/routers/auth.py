from datetime import timedelta

from fastapi import APIRouter, Depends, HTTPException, Request
from fastapi.security import OAuth2PasswordRequestForm
from sqlalchemy.orm import Session

from app.clientip import client_ip
from app.config import get_settings
from app.db import get_db
from app.deps import get_current_user
from app.models import User
from app.schemas_analytics import AuthOptions, TokenOut, UserOut
from app.security import create_access_token
from app.services.demo import find_demo_user
from app.services.users import MAX_PASSWORD_LENGTH, authenticate
from app.throttle import LoginThrottle, get_login_throttle

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=TokenOut)
def login(
    request: Request,
    form: OAuth2PasswordRequestForm = Depends(),
    db: Session = Depends(get_db),
    throttle: LoginThrottle = Depends(get_login_throttle),
) -> TokenOut:
    """Exchange email (in the ``username`` field) and password for a login token.

    Send it on later requests as ``Authorization: Bearer <token>``. In /docs, use Authorize.
    """
    ip = client_ip(request)
    email_key = form.username.strip().lower()[:255]
    wait = throttle.blocked(email_key, ip)
    if wait is not None:  # checked before hashing, so a blocked caller costs us almost nothing
        minutes = max(1, round(wait / 60))
        unit = "minute" if minutes == 1 else "minutes"
        raise HTTPException(
            status_code=429,
            detail=f"too many failed sign-in attempts; try again in about {minutes} {unit}",
            headers={"Retry-After": str(wait)},
        )

    # Cap the length before hashing so a huge "password" cannot be used to burn CPU.
    user = None
    if len(form.password) <= MAX_PASSWORD_LENGTH:
        user = authenticate(db, form.username, form.password)
    if user is None:
        throttle.failed(email_key, ip)
        raise HTTPException(
            status_code=401,
            detail="incorrect email or password",
            headers={"WWW-Authenticate": "Bearer"},
        )
    throttle.succeeded(email_key)
    settings = get_settings()
    lifetime = timedelta(minutes=settings.jwt_expire_minutes)
    token = create_access_token(user.id, settings.jwt_secret, lifetime)
    return TokenOut(access_token=token, expires_in=int(lifetime.total_seconds()))


DEMO_TOKEN_MINUTES = 60


def _demo_available(db: Session) -> User | None:
    """The demo user, if the demo is switched on and has been seeded."""
    return find_demo_user(db) if get_settings().demo_enabled else None


@router.get("/options", response_model=AuthOptions)
def options(db: Session = Depends(get_db)) -> AuthOptions:
    """What the login page may offer (so it only shows a demo button when one works)."""
    return AuthOptions(demo_available=_demo_available(db) is not None)


@router.post("/demo", response_model=TokenOut)
def demo_login(
    request: Request,
    db: Session = Depends(get_db),
    throttle: LoginThrottle = Depends(get_login_throttle),
) -> TokenOut:
    """A login for the read-only demo, with no password. 404 unless the demo is switched on."""
    user = _demo_available(db)
    if user is None:
        raise HTTPException(status_code=404, detail="the demo is not available")
    ip = client_ip(request)
    wait = throttle.demo_blocked(ip)
    if wait is not None:
        raise HTTPException(
            status_code=429,
            detail="too many demo sessions from this address; try again later",
            headers={"Retry-After": str(wait)},
        )
    throttle.demo_used(ip)
    lifetime = timedelta(minutes=DEMO_TOKEN_MINUTES)
    token = create_access_token(user.id, get_settings().jwt_secret, lifetime)
    return TokenOut(access_token=token, expires_in=int(lifetime.total_seconds()))


@router.get("/me", response_model=UserOut)
def me(user: User = Depends(get_current_user)) -> UserOut:
    return UserOut(id=user.id, email=user.email, read_only=user.is_read_only)
