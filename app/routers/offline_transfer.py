"""Native-only, mailbox-verified project transfer. Never issues a login cookie."""
from __future__ import annotations

import hashlib
import hmac
import json
import re
import secrets
import time
from typing import Literal

from fastapi import BackgroundTasks, Depends, FastAPI, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import delete, select
from sqlalchemy.orm import Session

from app.config import SECRET_KEY
from app.models import Project, School, User
from app.models_offline import OfflineTransferBackup, OfflineTransferChallenge, OfflineTransferReceipt
from app.offline.bundle import BundleError, MAX_BYTES, canonical, create_project, export_project, replace_project, revision, validate_bundle
from app.services.authentication.mail import email_delivery_configured, send_email_message
from app.services.authentication.permissions import is_admin, is_super_admin
from app.services.authentication.rate_limits import client_rate_limit_key, rate_limit_exceeded
from app.services.authentication.sessions import db_session

_secret = re.compile(r"[A-Za-z0-9_-]{43}")


class Input(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)


class ChallengeIn(Input):
    email: str = Field(min_length=3, max_length=255)
    device_secret: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    purpose: Literal["download", "upload"]


class VerifyIn(Input):
    challenge_id: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    device_secret: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    code: str = Field(pattern=r"^[0-9]{6}$")


class GrantIn(Input):
    challenge_id: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    device_secret: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    grant: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")


class DownloadIn(GrantIn):
    project_ids: list[int] = Field(min_length=1, max_length=10)
    backup_id: str | None = Field(default=None, min_length=1, max_length=64)


class BackupsIn(GrantIn):
    project_id: int = Field(gt=0)


class UploadIn(GrantIn):
    bundle: dict
    operation_id: str | None = Field(default=None, pattern=r"^[a-f0-9]{32}$")
    target_project_id: int | None = Field(default=None, gt=0)
    expected_revision: str | None = Field(default=None, pattern=r"^[a-f0-9]{64}$")


def digest(value):
    return hashlib.sha256(value.encode()).hexdigest()


def otp_digest(challenge_id, code):
    return hmac.new(SECRET_KEY.encode(), f"offline-transfer:{challenge_id}:{code}".encode(), hashlib.sha256).hexdigest()


def native_request(request: Request):
    # Native networking only. No CORS, cookies or ambient web-login authority.
    if (request.headers.get("x-smarttkb-transfer") != "1"
            or any(request.headers.get(key) for key in ("origin", "cookie", "sec-fetch-site"))):
        raise HTTPException(403, "Yêu cầu chuyển dữ liệu phải được gửi từ ứng dụng offline.")


transfer_app = FastAPI(title="Smart TKB project transfer", docs_url=None, redoc_url=None,
                       openapi_url=None, dependencies=[Depends(native_request)])


@transfer_app.middleware("http")
async def private_responses(request, call_next):
    response = await call_next(request)
    response.headers["Cache-Control"] = "no-store"
    response.headers["Pragma"] = "no-cache"
    return response


def deliver_code(recipient, code, purpose):
    action = "nhập dữ liệu về điện thoại" if purpose == "download" else "đồng bộ dữ liệu lên tài khoản"
    # The code is never logged or returned in the API response.
    send_email_message(recipient, "Mã xác minh chuyển dữ liệu Smart TKB",
                       f"Mã xác minh của bạn: {code}\n\n"
                       f"Mã cho phép {action}. Có hiệu lực 10 phút, chỉ dùng một lần.\n"
                       "Chỉ nhập mã vào ứng dụng khi bạn vừa yêu cầu thao tác này. Không chia sẻ mã.")


@transfer_app.post("/challenge", status_code=202)
def challenge(payload: ChallengeIn, request: Request, background: BackgroundTasks, db: Session = Depends(db_session)):
    email = payload.email.strip().lower()
    if not re.fullmatch(r"[^\s@]+@[^\s@]+\.[^\s@]+", email):
        raise HTTPException(422, "Email không hợp lệ.")
    limits = (("offline_send_ip", client_rate_limit_key(request), 20, 900),
              ("offline_send_minute", email, 1, 60), ("offline_send_hour", email, 6, 3600),
              ("offline_send_day", email, 10, 86400))
    for scope, identity, count, window in limits:
        if rate_limit_exceeded(scope, identity, limit=count, window_seconds=window):
            raise HTTPException(429, "Có quá nhiều yêu cầu. Vui lòng đợi rồi gửi lại mã.", headers={"Retry-After": "60"})
    if not email_delivery_configured():
        raise HTTPException(503, "Dịch vụ gửi mã chưa được cấu hình. Vui lòng thử lại sau.")
    now = int(time.time())
    db.execute(delete(OfflineTransferChallenge).where(OfflineTransferChallenge.expires_at < now - 86400))
    user = db.scalar(select(User).where(User.email == email))
    token, code = secrets.token_urlsafe(32), f"{secrets.randbelow(1000000):06d}"
    row = OfflineTransferChallenge(id=token, email=email, user_id=user.id if user else None,
        account_version=user.session_version if user else 0, device_hash=digest(payload.device_secret),
        purpose=payload.purpose, otp_hash=otp_digest(token, code), expires_at=now + 600,
        attempts=0, verified_at=0, grant_expires_at=0)
    db.add(row)
    db.commit()
    if user:
        background.add_task(deliver_code, email, code, payload.purpose)
    return {"challenge_id": token, "expires_in": 600, "resend_after": 60,
            "message": "Nếu email thuộc tài khoản hiện có, mã xác minh sẽ được gửi tới hộp thư đó."}


def locked_challenge(db, payload):
    return db.scalar(select(OfflineTransferChallenge).where(OfflineTransferChallenge.id == payload.challenge_id)
                     .with_for_update().execution_options(populate_existing=True))


def account_for_challenge(db, row):
    user = db.scalar(select(User).where(User.id == row.user_id).with_for_update()
                     .execution_options(populate_existing=True)) if row.user_id else None
    if not user or user.email.lower() != row.email or user.session_version != row.account_version:
        raise HTTPException(403, "Xác minh không còn hiệu lực. Hãy yêu cầu mã mới.")
    return user


@transfer_app.post("/verify")
def verify(payload: VerifyIn, request: Request, db: Session = Depends(db_session)):
    if rate_limit_exceeded("offline_verify_ip", client_rate_limit_key(request), limit=60, window_seconds=900):
        raise HTTPException(429, "Có quá nhiều lần xác minh. Vui lòng thử lại sau.")
    row = locked_challenge(db, payload)
    now = int(time.time())
    if (row is None or row.expires_at <= now or row.attempts >= 5 or row.verified_at
            or not hmac.compare_digest(row.device_hash, digest(payload.device_secret))):
        raise HTTPException(400, "Mã không hợp lệ, đã dùng hoặc hết hạn. Hãy yêu cầu mã mới.")
    row.attempts += 1
    if not row.user_id or not hmac.compare_digest(row.otp_hash, otp_digest(row.id, payload.code)):
        db.commit()  # Failed attempts must survive the rejected request.
        raise HTTPException(400, "Mã xác minh không đúng.")
    user = account_for_challenge(db, row)
    grant = secrets.token_urlsafe(32)
    row.verified_at, row.grant_hash, row.grant_expires_at = now, digest(grant), now + 300
    row.otp_hash = ""  # Single use; the transfer grant is independent of login.
    db.commit()
    return {"grant": grant, "expires_in": 300, "email": user.email, "purpose": row.purpose}


def authorize(db, payload, purpose=None):
    row = locked_challenge(db, payload)
    if (not row or not row.verified_at or row.grant_expires_at <= int(time.time()) or not row.grant_hash
            or not hmac.compare_digest(row.device_hash, digest(payload.device_secret))
            or not hmac.compare_digest(row.grant_hash, digest(payload.grant))
            or purpose is not None and row.purpose != purpose):
        raise HTTPException(403, "Quyền chuyển dữ liệu không hợp lệ hoặc hết hạn. Hãy xác minh email lại.")
    return row, account_for_challenge(db, row)


def owned_project(db, user, project_id):
    project = db.scalar(select(Project).where(Project.id == project_id, Project.owner_id == user.id,
                                             Project.deleted_at.is_(None)).with_for_update().execution_options(populate_existing=True))
    if not project:
        raise HTTPException(404, "Không tìm thấy bộ lịch thuộc tài khoản đã xác minh.")
    return project


@transfer_app.post("/projects")
def projects(payload: GrantIn, db: Session = Depends(db_session)):
    row, user = authorize(db, payload)
    if row.receipt_json:
        raise HTTPException(409, "Lượt chuyển dữ liệu đã hoàn tất. Hãy xác minh email cho lượt mới.")
    values = db.scalars(select(Project).where(Project.owner_id == user.id, Project.deleted_at.is_(None))
                        .order_by(Project.id.desc())).all()
    return {"projects": [{"id": p.id, "name": p.name, "school_name": p.school_name,
                          "created_at": p.created_at, "revision": revision(export_project(db, p))} for p in values]}


def replay(row, operation):
    if row.receipt_json:
        if not hmac.compare_digest(row.operation_hash or "", operation):
            raise HTTPException(409, "Lượt xác minh này đã dùng cho một thao tác khác.")
        return json.loads(row.receipt_json)


@transfer_app.post("/download")
def download(payload: DownloadIn, db: Session = Depends(db_session)):
    row, user = authorize(db, payload, "download")
    ids = sorted(set(payload.project_ids))
    if payload.backup_id and len(ids) != 1:
        raise HTTPException(422, "Mỗi lượt khôi phục chọn một bản dự phòng.")
    operation = digest(canonical({"download": ids, "backup": payload.backup_id}))
    previous = replay(row, operation)
    if previous is not None:
        return previous
    result = []
    for project_id in ids:
        p = owned_project(db, user, project_id)
        if payload.backup_id:
            backup = db.scalar(select(OfflineTransferBackup).where(OfflineTransferBackup.id == payload.backup_id,
                                                                   OfflineTransferBackup.project_id == p.id))
            if backup is None:
                raise HTTPException(404, "Không tìm thấy bản dự phòng của bộ lịch này.")
            bundle = json.loads(backup.bundle_json)
        else:
            bundle = export_project(db, p)
        result.append({"project_id": p.id, "email": user.email, "revision": revision(bundle), "bundle": bundle})
    response = {"projects": result}
    encoded = canonical(response)
    if len(encoded.encode()) > MAX_BYTES * 3:
        raise HTTPException(413, "Dữ liệu quá lớn. Hãy nhập ít bộ lịch hơn trong mỗi lượt.")
    row.operation_hash, row.receipt_json = operation, encoded
    db.commit()
    return response


@transfer_app.post("/backups")
def backups(payload: BackupsIn, db: Session = Depends(db_session)):
    row, user = authorize(db, payload, "download")
    if row.receipt_json:
        raise HTTPException(409, "Lượt nhập đã hoàn tất. Hãy xác minh lại email.")
    owned_project(db, user, payload.project_id)
    rows = db.execute(select(OfflineTransferBackup.id, OfflineTransferBackup.created_at)
                      .where(OfflineTransferBackup.project_id == payload.project_id)
                      .order_by(OfflineTransferBackup.created_at.desc(), OfflineTransferBackup.id)).all()
    return {"backups": [{"id": r.id, "created_at": r.created_at} for r in rows]}


@transfer_app.post("/upload")
def upload(payload: UploadIn, db: Session = Depends(db_session)):
    row, user = authorize(db, payload, "upload")
    try:
        validate_bundle(payload.bundle)
    except (BundleError, ValueError, TypeError, RecursionError) as exc:
        raise HTTPException(422, str(exc)) from exc
    operation = digest(canonical({"upload": payload.bundle, "target": payload.target_project_id,
                                  "expected": payload.expected_revision}))
    previous = replay(row, operation)
    if previous is not None:
        return previous
    if not is_admin(user):
        raise HTTPException(403, "Tài khoản cần quyền quản trị để nhận bộ lịch từ điện thoại.")
    # authorize() holds the account lock, serializing the same operation across
    # different freshly verified challenges, not just retries of one grant.
    receipt_id = digest(f"{user.id}:{payload.operation_id or row.id}")
    receipt = db.get(OfflineTransferReceipt, receipt_id)
    if receipt is not None:
        if not hmac.compare_digest(receipt.request_hash, operation):
            raise HTTPException(409, "Mã lượt đồng bộ đã được dùng với dữ liệu khác.")
        row.operation_hash, row.receipt_json = operation, receipt.response_json
        db.commit()
        return json.loads(receipt.response_json)
    if payload.target_project_id is None:
        if payload.expected_revision is not None:
            raise HTTPException(422, "Bộ lịch mới không có phiên bản online trước đó.")
        p = create_project(db, user.id, payload.bundle)
        # Assign an existing school already authorized for this account. Creating
        # arbitrary school memberships would expand privileges through transfer.
        from app.services.authentication.permissions import user_schools
        schools = user_schools(user, db)
        matching = next((s for s in schools if s.name == p.school_name), None)
        if matching is None and not is_super_admin(user):
            raise HTTPException(403, "Tên trường phải thuộc danh sách trường của tài khoản online.")
        if matching is None:
            matching = db.scalar(select(School).where(School.name == p.school_name))
            if matching is None:
                matching = School(name=p.school_name)
                db.add(matching)
                db.flush()
        p.school_id = matching.id
    else:
        p = owned_project(db, user, payload.target_project_id)
        before = export_project(db, p)
        current = revision(before)
        if not payload.expected_revision or not hmac.compare_digest(payload.expected_revision, current):
            raise HTTPException(409, detail={"code": "revision_conflict", "current_revision": current,
                "message": "Bản online đã thay đổi. Hãy tải lên thành bản mới hoặc xem lại trước khi thay thế."})
        # Preserve web edit history. Its fingerprint checks prevent replaying an
        # old undo against the newly imported row IDs.
        db.add(OfflineTransferBackup(id=secrets.token_urlsafe(24), project_id=p.id,
                                    created_at=int(time.time()), bundle_json=canonical(before)))
        replace_project(db, p, payload.bundle)
    db.flush()
    response = {"project_id": p.id, "email": user.email, "revision": revision(export_project(db, p)), "saved": True}
    row.operation_hash, row.receipt_json = operation, canonical(response)
    db.add(OfflineTransferReceipt(id=receipt_id, user_id=user.id, request_hash=operation,
                                 response_json=row.receipt_json, created_at=int(time.time())))
    db.commit()  # Data, backup and idempotency receipt commit together.
    return response
