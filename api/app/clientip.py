from fastapi import Request

from app.config import get_settings


def client_ip(request: Request) -> str:
    """The address of whoever is calling, for rate limiting.

    Behind a reverse proxy every request arrives from the proxy, so with TRUST_PROXY_HEADERS
    the last entry of X-Forwarded-For (the one our own proxy appended) is used instead. Never
    turn that on unless a proxy you control sits in front: otherwise callers could invent it."""
    if get_settings().trust_proxy_headers:
        forwarded = request.headers.get("x-forwarded-for", "")
        last = forwarded.split(",")[-1].strip()
        if last:
            return last[:64]
    return request.client.host if request.client else "unknown"
