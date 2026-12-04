"""Email transfer credentials are separate from web login sessions."""
from __future__ import annotations

from typing import Optional
from sqlalchemy import ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column
from app.models import Base


class OfflineTransferChallenge(Base):
    __tablename__ = "offline_transfer_challenges"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    email: Mapped[str] = mapped_column(String(255))
    account_version: Mapped[int] = mapped_column(Integer)
    device_hash: Mapped[str] = mapped_column(String(64))
    purpose: Mapped[str] = mapped_column(String(16))
    otp_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[int] = mapped_column(Integer, index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    verified_at: Mapped[int] = mapped_column(Integer, default=0)
    grant_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    grant_expires_at: Mapped[int] = mapped_column(Integer, default=0)
    operation_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    receipt_json: Mapped[Optional[str]] = mapped_column(Text, nullable=True)


class OfflineTransferBackup(Base):
    __tablename__ = "offline_transfer_backups"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    created_at: Mapped[int] = mapped_column(Integer)
    bundle_json: Mapped[str] = mapped_column(Text)


class OfflineTransferReceipt(Base):
    """Keep upload retries idempotent even after a fresh email verification."""
    __tablename__ = "offline_transfer_receipts"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    request_hash: Mapped[str] = mapped_column(String(64))
    response_json: Mapped[str] = mapped_column(Text)
    created_at: Mapped[int] = mapped_column(Integer)
