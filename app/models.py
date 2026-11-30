from __future__ import annotations

from datetime import datetime, timezone
import secrets
from typing import Optional

from sqlalchemy import Boolean, ForeignKey, Integer, LargeBinary, String, Text, UniqueConstraint
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, relationship


class Base(DeclarativeBase):
    pass


class User(Base):
    __tablename__ = "users"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    password_hash: Mapped[str] = mapped_column(String(255))
    name: Mapped[str] = mapped_column(String(120), default="Giáo viên")
    profile_url: Mapped[str] = mapped_column(String(2048), default="", server_default="")
    avatar_url: Mapped[str] = mapped_column(String(2048), default="", server_default="")
    avatar_image: Mapped[Optional[bytes]] = mapped_column(LargeBinary, nullable=True, deferred=True)
    role: Mapped[str] = mapped_column(String(20), default="teacher")
    reset_token_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    reset_token_expires_at: Mapped[Optional[str]] = mapped_column(
        String(40), nullable=True
    )
    is_superadmin: Mapped[bool] = mapped_column(Boolean, default=False)
    session_version: Mapped[int] = mapped_column(Integer, default=1)
    last_seen: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)


class AccountDevice(Base):
    """Remembered browsers; only two live sessions, with secrets stored as hashes."""
    __tablename__ = "account_devices"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    browser_hash: Mapped[str] = mapped_column(String(64))
    label: Mapped[str] = mapped_column(String(120))
    verified_at: Mapped[int] = mapped_column(Integer)
    last_used_at: Mapped[int] = mapped_column(Integer)
    session_hash: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    session_expires_at: Mapped[int] = mapped_column(Integer, default=0)
    __table_args__ = (UniqueConstraint("user_id", "browser_hash", name="uq_account_browser"),)


class DeviceLoginChallenge(Base):
    __tablename__ = "device_login_challenges"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    browser_hash: Mapped[str] = mapped_column(String(64))
    session_version: Mapped[int] = mapped_column(Integer)
    otp_hash: Mapped[str] = mapped_column(String(64))
    label: Mapped[str] = mapped_column(String(120))
    expires_at: Mapped[int] = mapped_column(Integer, index=True)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    verified: Mapped[bool] = mapped_column(Boolean, default=False)


class ScheduleAuditLimitProfile(Base):
    """Saved manual thresholds, isolated by signed-in user (not by project)."""
    __tablename__ = "schedule_audit_limit_profiles"
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    limits_json: Mapped[str] = mapped_column(Text, default="{}")
    catalog_json: Mapped[str] = mapped_column(Text, default="{}")
    revision: Mapped[int] = mapped_column(Integer, default=1)
    updated_at: Mapped[str] = mapped_column(String(40))


class SocialIdentity(Base):
    __tablename__ = "social_identities"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    provider: Mapped[str] = mapped_column(String(16))
    subject: Mapped[str] = mapped_column(String(255))
    __table_args__ = (
        UniqueConstraint("provider", "subject", name="uq_social_provider_subject"),
        UniqueConstraint("user_id", "provider", name="uq_social_user_provider"),
    )


class OAuthAttempt(Base):
    """Short-lived, one-use OAuth state, shared between server workers."""
    __tablename__ = "oauth_attempts"
    state_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    browser_hash: Mapped[str] = mapped_column(String(64))
    provider: Mapped[str] = mapped_column(String(16))
    phase: Mapped[str] = mapped_column(String(16), default="authorize")
    expires_at: Mapped[int] = mapped_column(Integer, index=True)
    payload_json: Mapped[str] = mapped_column(Text)


class RealtimeConnection(Base):
    __tablename__ = "realtime_connections"
    connection_id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), index=True
    )
    instance_id: Mapped[str] = mapped_column(String(64), index=True)
    updated_at: Mapped[str] = mapped_column(String(40), index=True)


class RealtimeEvent(Base):
    """Short-lived cross-worker payloads; NOTIFY carries only the event ID."""

    __tablename__ = "realtime_events"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    envelope_json: Mapped[str] = mapped_column(Text)
    expires_at: Mapped[int] = mapped_column(Integer, index=True)


class RegistrationVerification(Base):
    __tablename__ = "registration_verifications"
    id: Mapped[int] = mapped_column(primary_key=True)
    email: Mapped[str] = mapped_column(String(255), unique=True, index=True)
    name: Mapped[str] = mapped_column(String(120))
    password_hash: Mapped[str] = mapped_column(String(255))
    otp_hash: Mapped[str] = mapped_column(String(64))
    token_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[str] = mapped_column(String(40))
    resend_available_at: Mapped[str] = mapped_column(String(40))
    attempt_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[str] = mapped_column(
        String(40), default=lambda: datetime.now(timezone.utc).isoformat()
    )


class EmailChangeVerification(Base):
    __tablename__ = "email_change_verifications"
    id: Mapped[int] = mapped_column(primary_key=True)
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), unique=True, index=True
    )
    requested_by_user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id"), index=True
    )
    new_email: Mapped[str] = mapped_column(String(255), index=True)
    verification_email: Mapped[str] = mapped_column(String(255), default="", server_default="")
    actor_session_version: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    target_session_version: Mapped[int] = mapped_column(Integer, default=0, server_default="0")
    otp_hash: Mapped[str] = mapped_column(String(64))
    token_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[str] = mapped_column(String(40))
    attempt_count: Mapped[int] = mapped_column(Integer, default=0)
    created_at: Mapped[str] = mapped_column(
        String(40), default=lambda: datetime.now(timezone.utc).isoformat()
    )


class LoginUnlockVerification(Base):
    __tablename__ = "login_unlock_verifications"
    token_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[Optional[int]] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), nullable=True, index=True)
    email: Mapped[str] = mapped_column(String(255))
    browser_hash: Mapped[str] = mapped_column(String(64))
    session_version: Mapped[int] = mapped_column(Integer)
    otp_hash: Mapped[str] = mapped_column(String(64))
    expires_at: Mapped[int] = mapped_column(Integer, index=True)
    resend_available_at: Mapped[int] = mapped_column(Integer)
    attempt_count: Mapped[int] = mapped_column(Integer, default=0)
    verified: Mapped[bool] = mapped_column(Boolean, default=False)


class EmailDeliveryJob(Base):
    __tablename__ = "email_delivery_jobs"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    recipient: Mapped[str] = mapped_column(String(255))
    payload_json: Mapped[str] = mapped_column(Text)
    attempts: Mapped[int] = mapped_column(Integer, default=0)
    next_attempt_at: Mapped[int] = mapped_column(Integer, index=True)
    lease_until: Mapped[int] = mapped_column(Integer, default=0)
    lease_token: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    sent_at: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    created_at: Mapped[int] = mapped_column(Integer)
    quota_day: Mapped[int] = mapped_column(Integer, default=0, server_default="0")


class LoginAlertDeliveryState(Base):
    __tablename__ = "login_alert_delivery_states"
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), primary_key=True)
    day_started_at: Mapped[int] = mapped_column(Integer, default=0)
    daily_count: Mapped[int] = mapped_column(Integer, default=0)
    next_allowed_at: Mapped[int] = mapped_column(Integer, default=0)
    active_job_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)
    pending_job_id: Mapped[Optional[str]] = mapped_column(String(64), nullable=True)


class LoginAlertEvent(Base):
    """Keep every new-device login even when its email is grouped or deferred."""
    __tablename__ = "login_alert_events"
    id: Mapped[str] = mapped_column(String(64), primary_key=True)
    user_id: Mapped[int] = mapped_column(ForeignKey("users.id", ondelete="CASCADE"), index=True)
    job_id: Mapped[Optional[str]] = mapped_column(ForeignKey("email_delivery_jobs.id", ondelete="SET NULL"), nullable=True, index=True)
    label: Mapped[str] = mapped_column(String(120))
    logged_in_at: Mapped[str] = mapped_column(String(40))


class School(Base):
    __tablename__ = "schools"
    id: Mapped[int] = mapped_column(primary_key=True)
    name: Mapped[str] = mapped_column(String(200), unique=True, index=True)
    created_at: Mapped[str] = mapped_column(
        String(40),
        default=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"),
    )


class UserSchool(Base):
    __tablename__ = "user_schools"
    user_id: Mapped[int] = mapped_column(
        ForeignKey("users.id", ondelete="CASCADE"), primary_key=True
    )
    school_id: Mapped[int] = mapped_column(
        ForeignKey("schools.id", ondelete="CASCADE"), primary_key=True
    )
    assigned_by_user_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    assigned_at: Mapped[str] = mapped_column(
        String(40),
        default=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"),
    )


class Project(Base):
    __tablename__ = "projects"
    id: Mapped[int] = mapped_column(primary_key=True)
    owner_id: Mapped[int] = mapped_column(ForeignKey("users.id"), index=True)
    school_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("schools.id"), nullable=True, index=True
    )
    name: Mapped[str] = mapped_column(String(200))
    school_name: Mapped[str] = mapped_column(String(200), default="Trường học")
    days: Mapped[int] = mapped_column(Integer, default=6)
    sessions: Mapped[int] = mapped_column(Integer, default=2)
    periods_per_session: Mapped[int] = mapped_column(Integer, default=5)
    blocked_slots_json: Mapped[str] = mapped_column(Text, default="[]")
    deleted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True, index=True)
    share_token: Mapped[str] = mapped_column(
        String(64), unique=True, default=lambda: secrets.token_urlsafe(16)
    )
    created_at: Mapped[str] = mapped_column(
        String(40),
        default=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"),
    )


class ProjectChangeSettings(Base):
    __tablename__ = "project_change_settings"
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True)
    post_schedule_editing: Mapped[bool] = mapped_column(Boolean)


class ProjectChange(Base):
    """Atomic edit receipts and project-scoped recovery snapshots."""
    __tablename__ = "project_changes"
    id: Mapped[str] = mapped_column(String(36), primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id", ondelete="CASCADE"), index=True)
    user_id: Mapped[int] = mapped_column(Integer)
    title: Mapped[str] = mapped_column(String(200))
    request_hash: Mapped[str] = mapped_column(String(64))
    before_hash: Mapped[str] = mapped_column(String(64))
    after_hash: Mapped[str] = mapped_column(String(64))
    snapshot_json: Mapped[str] = mapped_column(Text, deferred=True)
    audit_json: Mapped[str] = mapped_column(Text, default="{}", server_default="{}", deferred=True)
    result_json: Mapped[str] = mapped_column(Text)
    created_at: Mapped[str] = mapped_column(
        String(40), default=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds")
    )
    undone_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)


class SchedulerRunDiagnostic(Base):
    """Legacy storage retained for existing databases; new runs use system incidents."""
    __tablename__ = "scheduler_run_diagnostics"
    project_id: Mapped[int] = mapped_column(
        ForeignKey("projects.id", ondelete="CASCADE"), primary_key=True
    )
    recorded_at: Mapped[str] = mapped_column(String(40))
    report_json: Mapped[str] = mapped_column(Text)


class CaptchaUse(Base):
    __tablename__ = "captcha_uses"
    nonce_hash: Mapped[str] = mapped_column(String(64), primary_key=True)
    purpose: Mapped[str] = mapped_column(String(40), index=True)
    used_at: Mapped[int] = mapped_column(Integer, index=True)


class RateLimitBucket(Base):
    __tablename__ = "rate_limit_buckets"
    bucket_key: Mapped[str] = mapped_column(String(160), primary_key=True)
    window_started_at: Mapped[int] = mapped_column(Integer)
    count: Mapped[int] = mapped_column(Integer, default=0)
    touched_at: Mapped[int] = mapped_column(Integer, index=True)


class Department(Base):
    __tablename__ = "departments"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))


class Subject(Base):
    __tablename__ = "subjects"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    name: Mapped[str] = mapped_column(String(120))
    short_name: Mapped[str] = mapped_column(String(20))
    # Legacy storage only; scheduling now uses the project's session length.
    max_consecutive: Mapped[int] = mapped_column(Integer, default=2)


class Teacher(Base):
    __tablename__ = "teachers"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    department_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("departments.id"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(120))
    short_name: Mapped[str] = mapped_column(String(30))
    # Legacy storage only; no configurable daily or weekly teacher load limit.
    max_periods_day: Mapped[int] = mapped_column(Integer, default=5)
    unavailable_json: Mapped[str] = mapped_column(Text, default="[]")


class TeacherSubject(Base):
    __tablename__ = "teacher_subjects"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id"), index=True)
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id"), index=True)
    __table_args__ = (
        UniqueConstraint(
            "project_id", "teacher_id", "subject_id", name="uq_teacher_subject"
        ),
    )


class Grade(Base):
    __tablename__ = "grades"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    name: Mapped[str] = mapped_column(String(80))
    blocked_slots_json: Mapped[str] = mapped_column(Text, default="[]", server_default="[]")


class GradeSubjectRequirement(Base):
    __tablename__ = "grade_subject_requirements"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    grade_id: Mapped[int] = mapped_column(ForeignKey("grades.id"), index=True)
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id"), index=True)
    periods_per_week: Mapped[int] = mapped_column(Integer, default=1)
    block_mode: Mapped[str] = mapped_column(String(24), default="free")
    __table_args__ = (
        UniqueConstraint(
            "project_id", "grade_id", "subject_id", name="uq_grade_subject_requirement"
        ),
    )


class SchoolClass(Base):
    __tablename__ = "classes"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    grade_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("grades.id"), nullable=True
    )
    name: Mapped[str] = mapped_column(String(80))
    homeroom_teacher_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("teachers.id", ondelete="SET NULL"), nullable=True
    )
    homeroom_teacher_name: Mapped[str] = mapped_column(String(120), default="", server_default="")
    unavailable_json: Mapped[str] = mapped_column(Text, default="[]")
    grade: Mapped[Optional[Grade]] = relationship(lazy="selectin")


class Assignment(Base):
    __tablename__ = "assignments"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    class_id: Mapped[int] = mapped_column(ForeignKey("classes.id"))
    subject_id: Mapped[int] = mapped_column(ForeignKey("subjects.id"))
    teacher_id: Mapped[int] = mapped_column(ForeignKey("teachers.id"))
    periods_per_week: Mapped[int] = mapped_column(Integer, default=1)
    block_mode: Mapped[str] = mapped_column(String(24), default="free")
    # Giữ cột cũ để migration các project đã tồn tại; giao diện mới không dùng mẫu chuỗi.
    consecutive_pattern: Mapped[str] = mapped_column(String(80), default="")
    __table_args__ = (
        UniqueConstraint(
            "project_id", "class_id", "subject_id", name="uq_assignment_class_subject"
        ),
    )


class FixedLesson(Base):
    __tablename__ = "fixed_lessons"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    assignment_id: Mapped[int] = mapped_column(ForeignKey("assignments.id"))
    slot: Mapped[int] = mapped_column(Integer)
    group_size: Mapped[int] = mapped_column(Integer, default=1)
    __table_args__ = (
        UniqueConstraint("project_id", "assignment_id", "slot", name="uq_fixed_lesson"),
    )


class Lesson(Base):
    __tablename__ = "lessons"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    assignment_id: Mapped[int] = mapped_column(ForeignKey("assignments.id"))
    slot: Mapped[int] = mapped_column(Integer)
    # Persistent scheduling identity. Lessons with the same block_id are one
    # atomic scheduling block (size 2 for required_double, otherwise size 1).
    # This removes all runtime guessing based on adjacent periods.
    block_id: Mapped[Optional[str]] = mapped_column(
        String(64), nullable=True, index=True
    )
    block_size: Mapped[int] = mapped_column(Integer, default=1)
    locked: Mapped[bool] = mapped_column(Boolean, default=False)
    __table_args__ = (
        UniqueConstraint("project_id", "assignment_id", "slot", name="uq_lesson"),
    )


class TeacherPreference(Base):
    __tablename__ = "teacher_preferences"
    id: Mapped[int] = mapped_column(primary_key=True)
    project_id: Mapped[int] = mapped_column(ForeignKey("projects.id"), index=True)
    # teacher_id chỉ còn phục vụ dữ liệu legacy. Nguyện vọng mới gắn với tài
    # khoản đã xác minh email, tránh khôi phục cơ chế gán account -> Teacher.
    teacher_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("teachers.id"), nullable=True, index=True
    )
    submitted_by_user_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey(
            "users.id",
            ondelete="SET NULL",
            name="fk_teacher_preferences_submitted_by_user_id",
        ),
        nullable=True,
        index=True,
    )
    submitted_name: Mapped[str] = mapped_column(String(120), default="")
    submitted_email: Mapped[str] = mapped_column(String(255), default="")
    preferred_json: Mapped[str] = mapped_column(Text, default="[]")
    unavailable_json: Mapped[str] = mapped_column(Text, default="[]")
    note: Mapped[str] = mapped_column(Text, default="")
    status: Mapped[str] = mapped_column(String(24), default="pending", index=True)
    created_at: Mapped[str] = mapped_column(
        String(40),
        default=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"),
    )
    reviewed_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)


class SystemIncidentLog(Base):
    # Reuse the existing table so historical AI incidents remain available.
    __tablename__ = "chatbot_error_logs"
    id: Mapped[int] = mapped_column(primary_key=True)
    created_at: Mapped[str] = mapped_column(
        String(40),
        default=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"),
        index=True,
    )
    project_id: Mapped[Optional[int]] = mapped_column(
        Integer, nullable=True, index=True
    )
    project_name: Mapped[str] = mapped_column(String(200), default="")
    user_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    user_name: Mapped[str] = mapped_column(String(120), default="")
    user_email: Mapped[str] = mapped_column(String(255), default="")
    error_code: Mapped[str] = mapped_column(
        String(64), default="system_error", index=True
    )
    provider_status: Mapped[Optional[int]] = mapped_column(Integer, nullable=True)
    error_message: Mapped[str] = mapped_column(Text)


ChatbotErrorLog = SystemIncidentLog  # Compatibility with existing imports/data.


class ChatMessage(Base):
    __tablename__ = "chat_messages"
    id: Mapped[int] = mapped_column(primary_key=True)
    school_id: Mapped[Optional[int]] = mapped_column(
        ForeignKey("schools.id"), nullable=True, index=True
    )
    user_id: Mapped[Optional[int]] = mapped_column(Integer, nullable=True, index=True)
    user_name: Mapped[str] = mapped_column(String(120), default="")
    user_email: Mapped[str] = mapped_column(String(255), default="")
    content: Mapped[str] = mapped_column(Text)
    reply_to_id: Mapped[Optional[int]] = mapped_column(
        Integer, nullable=True, index=True
    )
    created_at: Mapped[str] = mapped_column(
        String(40),
        default=lambda: datetime.now(timezone.utc).isoformat(timespec="seconds"),
        index=True,
    )
    edited_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
    deleted_at: Mapped[Optional[str]] = mapped_column(String(40), nullable=True)
