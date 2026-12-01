from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from app.config import get_settings
from app.middleware import BodyLimitMiddleware, SecurityHeadersMiddleware
from app.routers import account_admin, accounts, auth, health, imports, ingest


def create_app() -> FastAPI:
    settings = get_settings()
    app = FastAPI(title="Trading Analytics API", version="0.1.0")

    # Added first = innermost. Order outward: size limit, CORS (so even a 413 carries CORS
    # headers the browser can read), security headers.
    app.add_middleware(
        BodyLimitMiddleware,
        default_limit=settings.max_body_bytes,
        upload_limit=settings.max_upload_body_bytes,
    )
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origin_list,
        allow_credentials=True,
        allow_methods=["*"],
        allow_headers=["*"],
    )

    app.add_middleware(SecurityHeadersMiddleware, hsts=settings.environment != "development")

    app.include_router(health.router)
    app.include_router(ingest.router)
    app.include_router(imports.router)
    app.include_router(auth.router)
    app.include_router(accounts.router)
    app.include_router(account_admin.router)
    return app


app = create_app()
