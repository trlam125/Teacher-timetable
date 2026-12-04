from __future__ import annotations

from contextlib import asynccontextmanager, suppress
import asyncio

from fastapi import Depends, FastAPI
from fastapi.staticfiles import StaticFiles

from app.errors import register_exception_handlers
from app.routers.admin import router as admin_router
from app.routers.audit import router as audit_router
from app.routers.auth import router as auth_router
from app.routers.chat import router as chat_router
from app.routers.chatbot import router as chatbot_router
from app.routers.constraints import router as constraints_router
from app.routers.entities import router as entities_router
from app.routers.notifications import router as notifications_router
from app.routers.offline_transfer import transfer_app
from app.routers.projects import router as projects_router
from app.routers.project_changes import router as project_changes_router
from app.routers.schedule import router as schedule_router
from app.routers.share_export import router as share_export_router
from app.routers.social_auth import router as social_auth_router
from app.routers.system import router as system_router
from app.routers.teacher import router as teacher_router
from app.scheduling.solver.cp_sat import load_cp_sat
from app.services.bootstrap.runtime import initialize_database, run_database_bootstrap_step
from app.services.schedule_live import register_schedule_live
from app.services.schedule_notifications import register_schedule_notifications
from app.services.request_protection import RequestProtectionMiddleware
from app.services.security_headers import FrameProtectedFastAPI
from app.services.authentication.csrf import verify_request_csrf
from app import settings
from app.services.authentication.email_delivery import email_delivery_worker

@asynccontextmanager
async def application_lifespan(app: FastAPI):
    """Initialize persistence only when the application actually starts serving."""
    register_schedule_notifications()
    register_schedule_live()
    run_database_bootstrap_step(initialize_database)
    load_cp_sat()
    mail_worker = asyncio.create_task(email_delivery_worker())
    try:
        yield
    finally:
        mail_worker.cancel()
        with suppress(asyncio.CancelledError):
            await mail_worker


def create_app() -> FastAPI:
    app = FrameProtectedFastAPI(title="Teacher Timetable", lifespan=application_lifespan,
                  dependencies=[Depends(verify_request_csrf)])
    app.add_middleware(
        RequestProtectionMiddleware,
        max_body_bytes=settings.HTTP_MAX_BODY_BYTES,
        body_timeout=settings.HTTP_BODY_TIMEOUT_SECONDS,
        requests_per_minute=settings.HTTP_RATE_PER_MINUTE,
        burst=settings.HTTP_RATE_BURST,
        max_http=settings.HTTP_MAX_CONCURRENT,
        max_body_requests=settings.HTTP_MAX_BODY_CONCURRENT,
        max_websockets=settings.WS_MAX_CONNECTIONS,
        ws_per_ip=settings.WS_MAX_CONNECTIONS_PER_IP,
        ws_message_bytes=settings.WS_MAX_MESSAGE_BYTES,
        ws_events_per_minute=settings.WS_EVENTS_PER_MINUTE,
        ws_event_burst=settings.WS_EVENT_BURST,
    )
    app.mount("/static", StaticFiles(directory="app/static"), name="static")
    # A separate native-token protocol; web form CSRF protection stays unchanged.
    app.mount("/api/offline-transfer", transfer_app)
    register_exception_handlers(app)
    app.include_router(system_router)
    app.include_router(auth_router)
    app.include_router(social_auth_router)
    app.include_router(chat_router)
    app.include_router(admin_router)
    app.include_router(projects_router)
    app.include_router(project_changes_router)
    app.include_router(audit_router)
    app.include_router(chatbot_router)
    app.include_router(entities_router)
    app.include_router(constraints_router)
    app.include_router(schedule_router)
    app.include_router(teacher_router)
    app.include_router(share_export_router)
    app.include_router(notifications_router)
    return app


app = create_app()
