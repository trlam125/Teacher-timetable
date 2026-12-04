"""Android runtime. SQLite stores atomic project snapshots; no web account needed.

Only portable dependencies are used. This module never imports app.config or
opens the server database. Android calls request() on a background executor.
"""
from __future__ import annotations

import base64
import copy
import json
from pathlib import Path
import secrets
import sqlite3
import threading
import time
from contextlib import contextmanager

from sqlalchemy import delete, select

from app.models import Assignment, FixedLesson, Lesson
from app.offline.bundle import BundleError, FORMAT, MAX_BYTES, MODELS, canonical, export_project, read_bundle, revision, validate_bundle
from app.offline.validation import integrity, project_database


def empty_bundle(name, school_name, days=6, sessions=2, periods_per_session=5):
    return {"format": FORMAT, "version": 1, "post_schedule_editing": False,
            "project": {"name": name, "school_name": school_name, "days": days, "sessions": sessions,
                        "periods_per_session": periods_per_session, "blocked_slots_json": "[]"},
            "tables": {m.__tablename__: [] for m in MODELS}}


class Runtime:
    def __init__(self, directory):
        self.directory = Path(directory)
        self.directory.mkdir(parents=True, exist_ok=True)
        self.path = self.directory / "smarttkb-offline.sqlite3"
        self.lock = threading.RLock()
        self.jobs = {}
        self.previews = {}
        with self.connection() as db:
            db.executescript("""
                PRAGMA journal_mode=WAL;
                CREATE TABLE IF NOT EXISTS metadata (version INTEGER NOT NULL);
                INSERT INTO metadata SELECT 1 WHERE NOT EXISTS(SELECT 1 FROM metadata);
                CREATE TABLE IF NOT EXISTS projects (
                    id TEXT PRIMARY KEY, bundle TEXT NOT NULL, revision INTEGER NOT NULL,
                    source TEXT, synced_revision INTEGER, deleted_at INTEGER, updated_at INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS history (
                    id INTEGER PRIMARY KEY AUTOINCREMENT, project_id TEXT NOT NULL,
                    title TEXT NOT NULL, bundle TEXT NOT NULL, created_at INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS outbox (
                    id TEXT PRIMARY KEY, project_id TEXT NOT NULL, revision INTEGER NOT NULL,
                    request TEXT NOT NULL, created_at INTEGER NOT NULL);
            """)
            version = db.execute("SELECT version FROM metadata").fetchone()[0]
            if version not in (1, 2):
                raise BundleError("Database thuộc phiên bản mới hơn. Hãy cập nhật ứng dụng; dữ liệu được giữ nguyên.")
            db.executescript("""
                CREATE TABLE IF NOT EXISTS audit_drafts (
                    token TEXT PRIMARY KEY, report TEXT NOT NULL, updated_at INTEGER NOT NULL);
                CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
            """)
            db.execute("UPDATE metadata SET version=2")

    @contextmanager
    def connection(self):
        db = sqlite3.connect(self.path, timeout=15)
        db.row_factory = sqlite3.Row
        try:
            with db:
                yield db
        finally:
            db.close()

    def get(self, project_id):
        with self.connection() as db:
            row = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
            if row is None:
                raise BundleError("Không tìm thấy bộ lịch trên điện thoại.")
            return {"id": row["id"], "bundle": json.loads(row["bundle"]), "revision": row["revision"],
                    "source": json.loads(row["source"]) if row["source"] else None,
                    "synced_revision": row["synced_revision"], "deleted_at": row["deleted_at"]}

    def list(self, trash=False):
        with self.connection() as db:
            rows = db.execute("SELECT * FROM projects ORDER BY updated_at DESC").fetchall()
            result = []
            for row in rows:
                if bool(row["deleted_at"]) != bool(trash):
                    continue
                bundle = json.loads(row["bundle"])
                source = json.loads(row["source"]) if row["source"] else None
                result.append({"id": row["id"], "name": bundle["project"]["name"], "school_name": bundle["project"]["school_name"],
                               "classes": len(bundle["tables"]["classes"]), "teachers": len(bundle["tables"]["teachers"]),
                               "lessons": len(bundle["tables"]["lessons"]), "revision": row["revision"],
                               "source": source, "dirty": row["synced_revision"] != row["revision"]})
            return result

    def import_bundles(self, items):
        # Validate the entire batch before opening a write transaction.
        if not 1 <= len(items) <= 10:
            raise BundleError("Mỗi lượt nhập từ 1 đến 10 bộ lịch.")
        for item in items:
            validate_bundle(item["bundle"])
        result = []
        with self.lock, self.connection() as db:
            for item in items:
                key = secrets.token_hex(16)
                source = item.get("source")
                db.execute("INSERT INTO projects VALUES(?,?,?,?,?,?,?)",
                           (key, canonical(item["bundle"]), 1, canonical(source) if source else None,
                            1 if source else None, None, int(time.time())))
                result.append(key)
        return {"ids": result}

    def _save(self, project_id, expected, bundle, title, *, keep_history=True):
        validate_bundle(bundle)
        with self.lock, self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            old = db.execute("SELECT * FROM projects WHERE id=?", (project_id,)).fetchone()
            if not old or old["deleted_at"] or old["revision"] != expected:
                raise BundleError("Bộ lịch đã thay đổi. Hãy mở lại trước khi áp dụng.")
            if keep_history:
                db.execute("INSERT INTO history(project_id,title,bundle,created_at) VALUES(?,?,?,?)",
                           (project_id, title, old["bundle"], int(time.time())))
            db.execute("UPDATE projects SET bundle=?,revision=revision+1,updated_at=? WHERE id=?",
                       (canonical(bundle), int(time.time()), project_id))
        return self.get(project_id)

    def preview(self, project_id, expected, candidate):
        before = self.get(project_id)
        if before["revision"] != expected:
            raise BundleError("Bộ lịch đã thay đổi. Hãy mở lại dữ liệu.")
        candidate = copy.deepcopy(candidate)
        validate_bundle(candidate)
        from app.services.schedule_validation import teacher_subject_assignment_issues
        with project_database(candidate) as (db, project):
            if teacher_subject_assignment_issues(db, project, db.scalars(select(Assignment)).all()):
                raise BundleError("Có phân công dùng môn giáo viên chưa được khai báo dạy. Hãy sửa phân công hoặc danh sách môn được dạy trước.")
        old, new = before["bundle"]["tables"], candidate["tables"]
        if old["lessons"] and any(before["bundle"]["project"][key] != candidate["project"][key]
                                  for key in ("days", "sessions", "periods_per_session")):
            raise BundleError("Hãy tạo bản sao và đưa các tiết về kho trước khi đổi số ngày/buổi/tiết.")
        old_assignments = {a["id"]: a for a in old["assignments"]}
        new_assignments = {a["id"]: a for a in new["assignments"]}
        placed = {x["assignment_id"] for x in old["lessons"]}
        affected = {aid for aid in placed if old_assignments.get(aid) != new_assignments.get(aid)}
        pinned = {x["assignment_id"] for x in old["fixed_lessons"]} | {x["assignment_id"] for x in old["lessons"] if x["locked"]}
        if affected & pinned or old["fixed_lessons"] != new["fixed_lessons"]:
            raise BundleError("Hãy bỏ cố định các tiết liên quan trước khi sửa dữ liệu.")
        for lesson in old["lessons"]:
            if lesson["locked"] and lesson not in new["lessons"]:
                raise BundleError("Không được thay đổi tiết ghim bằng thao tác sửa dữ liệu.")
        original_placed = len(old["lessons"])
        if affected and candidate["post_schedule_editing"]:
            # Preserve valid blocks and remove surplus periods using the same
            # managed-edit block rules as the web application.
            with project_database(candidate) as (db, project):
                from app.services.schedule_operations.blocks import reconcile_assignment_lesson_blocks
                db.info["project_change_managed"] = True
                for assignment in db.scalars(select(Assignment)).all():
                    if assignment.id not in affected:
                        continue
                    rows = db.scalars(select(Lesson).where(Lesson.assignment_id == assignment.id).order_by(Lesson.slot)).all()
                    rows, error = reconcile_assignment_lesson_blocks(db, project, assignment, rows,
                        old_mode=old_assignments[assignment.id]["block_mode"])
                    if error:
                        raise BundleError(error)
                    # Non-required blocks are individual periods. Required-double
                    # reconciliation already respects the new group inventory.
                    if assignment.block_mode != "required_double":
                        for row in rows[assignment.periods_per_week:]:
                            if row.locked:
                                raise BundleError("Giảm số tiết ảnh hưởng đến tiết ghim.")
                            db.delete(row)
                db.flush()
                candidate = export_project(db, project)
                new = candidate["tables"]
        report = integrity(candidate)
        invalid = set(report["invalid_lesson_ids"])
        if (affected or invalid) and not candidate["post_schedule_editing"]:
            raise BundleError("Bật Chỉnh sửa sau xếp lịch trước khi sửa dữ liệu ảnh hưởng đến lịch.")
        if any(l["locked"] and l["id"] in invalid for l in new["lessons"]) or report["fixed_errors"]:
            raise BundleError("Thay đổi xung đột với tiết cố định. Hãy bỏ cố định trước.")
        blocks = {l["block_id"] for l in new["lessons"] if l["id"] in invalid and l["block_id"]}
        removed = [l for l in new["lessons"] if l["id"] in invalid or l["block_id"] in blocks]
        new["lessons"] = [l for l in new["lessons"] if l not in removed]
        token = secrets.token_urlsafe(32)
        self.previews = {k: v for k, v in self.previews.items() if v["expires"] > time.time()}
        self.previews[token] = {"id": project_id, "expected": expected, "bundle": candidate, "expires": time.time() + 600}
        removed_count = original_placed - len(new["lessons"])
        return {"token": token, "removed": removed_count, "affected_assignments": len(affected),
                "message": f"{len(affected)} phân công ảnh hưởng; {removed_count} tiết được gỡ khỏi lịch do xung đột hoặc giảm nhu cầu. Bản trước thay đổi được giữ để hoàn tác."}

    def apply_preview(self, token):
        preview = self.previews.pop(token, None)
        if not preview or preview["expires"] <= time.time():
            raise BundleError("Bản xem trước hết hạn. Hãy tính lại ảnh hưởng.")
        return self._save(preview["id"], preview["expected"], preview["bundle"], "Trước khi sửa dữ liệu")

    def history(self, project_id):
        with self.connection() as db:
            return [dict(r) for r in db.execute("SELECT id,title,created_at FROM history WHERE project_id=? ORDER BY id DESC", (project_id,))]

    def undo(self, project_id, expected, history_id):
        with self.connection() as db:
            row = db.execute("SELECT bundle FROM history WHERE project_id=? AND id=?", (project_id, history_id)).fetchone()
            if row is None:
                raise BundleError("Không tìm thấy bản dự phòng.")
        return self._save(project_id, expected, json.loads(row["bundle"]), "Trước khi khôi phục")

    def trash(self, project_id, expected, action):
        with self.lock, self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT revision,deleted_at FROM projects WHERE id=?", (project_id,)).fetchone()
            if not row or row["revision"] != expected:
                raise BundleError("Bộ lịch đã thay đổi. Hãy tải lại danh sách.")
            if action == "delete":
                if not row["deleted_at"]:
                    raise BundleError("Chỉ xóa vĩnh viễn bộ lịch trong thùng rác.")
                for table in ("history", "outbox"):
                    db.execute(f"DELETE FROM {table} WHERE project_id=?", (project_id,))
                db.execute("DELETE FROM projects WHERE id=?", (project_id,))
            else:
                db.execute("UPDATE projects SET deleted_at=?,revision=revision+1 WHERE id=?",
                           (None if action == "restore" else int(time.time()), project_id))
        return {"saved": True}

    def manual(self, project_id, expected, action, **options):
        value = self.get(project_id)
        if value["revision"] != expected:
            raise BundleError("Bộ lịch đã thay đổi. Hãy mở lại.")
        bundle = value["bundle"]
        tables = bundle["tables"]
        with project_database(bundle) as (db, project):
            from app.services.schedule_operations.blocks import lesson_block_members, normalize_assignment_fixed_rows
            if action == "place":
                assignment = db.get(Assignment, options["assignment_id"])
                if not assignment:
                    raise BundleError("Không tìm thấy phân công.")
                from app.scheduling.rules import assignment_groups, required_double_block_state
                existing = db.scalars(select(Lesson).where(Lesson.assignment_id == assignment.id)).all()
                sizes = required_double_block_state(project, assignment, existing).get("missing_sizes", []) if assignment.block_mode == "required_double" else [1]
                if len(existing) >= assignment.periods_per_week or not sizes:
                    raise BundleError("Phân công đã đủ tiết hoặc cấu trúc cụm tiết chưa hợp lệ.")
                slot, size = int(options["slot"]), sizes[0]
                block = secrets.token_hex(16)
                for offset in range(size):
                    db.add(Lesson(project_id=1, assignment_id=assignment.id, slot=slot + offset,
                                  locked=False, block_id=block, block_size=size))
            else:
                lesson = db.get(Lesson, options["lesson_id"])
                if not lesson:
                    raise BundleError("Không tìm thấy tiết học.")
                assignment = db.get(Assignment, lesson.assignment_id)
                rows = db.scalars(select(Lesson).where(Lesson.assignment_id == assignment.id)).all()
                group = lesson_block_members(rows, lesson)
                if action in {"move", "remove"} and any(r.locked for r in group):
                    raise BundleError("Hãy bỏ cố định cụm tiết trước khi di chuyển.")
                if action == "move":
                    delta = int(options["slot"]) - min(r.slot for r in group)
                    for row in group:
                        row.slot += delta
                elif action == "remove":
                    for row in group:
                        db.delete(row)
                elif action == "pin":
                    locked = not lesson.locked
                    for row in group:
                        row.locked = locked
                    db.flush()
                    message = normalize_assignment_fixed_rows(db, project, assignment, rows)
                    if message:
                        raise BundleError(message)
                else:
                    raise BundleError("Thao tác chỉnh lịch không hợp lệ.")
            db.flush()
            from app.services.schedule_operations.validation import schedule_integrity_report
            report = schedule_integrity_report(db, project)
            if not report["valid"]:
                raise BundleError(report["message"])
            result = export_project(db, project)
        return self._save(project_id, expected, result, "Trước khi chỉnh tiết")

    def start_solver(self, project_id, expected, mode, seconds):
        if mode not in {"full", "missing", "rebuild"}:
            raise BundleError("Chế độ xếp không hợp lệ.")
        with self.lock:
            if any(j["status"] == "running" for j in self.jobs.values()):
                raise BundleError("Một lượt xếp đang chạy. Hãy đợi hoặc hủy trước.")
            snapshot = self.get(project_id)
            if snapshot["revision"] != expected or snapshot["deleted_at"]:
                raise BundleError("Bộ lịch đã thay đổi. Hãy mở lại.")
            seconds = min(150, max(1, int(seconds)))
            job_id, event = secrets.token_hex(16), threading.Event()
            job = {"status": "running", "event": event, "started": time.time(), "seconds": seconds}
            self.jobs = {job_id: job}
        def run():
            try:
                with project_database(snapshot["bundle"]) as (db, project):
                    from app.services.schedule_validation import schedule_input_validation_report
                    validation = schedule_input_validation_report(db, project)
                    if not validation["valid"]:
                        raise BundleError(f"Dữ liệu có {validation['issue_count']} vấn đề. Mở Kiểm tra dữ liệu để xem chi tiết trước khi xếp.")
                    from app.scheduling.solver.engine import ga_schedule
                    from app.scheduling.solver.cp_sat import load_cp_sat
                    from app.scheduling.solver.context import cancellable_search
                    from app.services.schedule_operations.blocks import add_generated_lessons
                    native_solver = load_cp_sat() is not None
                    with cancellable_search(event):
                        result = ga_schedule(db, project, mode, tries=120, deadline=time.monotonic() + seconds)
                    if event.is_set():
                        job.update(status="cancelled", message="Đã hủy xếp; lịch đã lưu được giữ nguyên.")
                        return
                    existing = db.scalars(select(Lesson)).all()
                    if mode != "missing":
                        for row in existing:
                            if mode == "full" or not row.locked:
                                db.delete(row)
                        db.flush()
                    add_generated_lessons(db, project, result["lessons"])
                    db.flush()
                    from app.services.schedule_operations.validation import schedule_integrity_report
                    report = schedule_integrity_report(db, project)
                    if not report["valid"]:
                        raise BundleError(report["message"])
                    candidate = export_project(db, project)
                job.update(status="ready", bundle=candidate, expected=expected, project_id=project_id,
                           result={key: result.get(key) for key in ("unscheduled", "time_limit_reached", "proven_infeasible", "maximum_placed", "quality_status", "solver", "search_phases")},
                           engine="cp_sat" if native_solver else "portable_fallback")
            except Exception as exc:
                job.update(status="error", message=str(getattr(exc, "detail", exc)))
        threading.Thread(target=run, daemon=True).start()
        return {"job_id": job_id}

    def solver_status(self, job_id):
        job = self.jobs.get(job_id)
        if not job:
            raise BundleError("Lượt xếp không còn tồn tại. Lịch đã lưu được giữ nguyên.")
        return {k: v for k, v in job.items() if k not in {"event", "bundle"}}

    def apply_solver(self, job_id):
        job = self.jobs.get(job_id)
        if not job or job["status"] != "ready":
            raise BundleError("Chưa có kết quả xếp để lưu.")
        result = self._save(job["project_id"], job["expected"], job["bundle"], "Trước khi xếp tự động")
        job["status"] = "saved"
        return result

    def export_file(self, project_id, kind):
        value = self.get(project_id)
        bundle = value["bundle"]
        if kind == "backup":
            raw, suffix, mime = canonical(bundle).encode(), ".smarttkb", "application/json"
        elif kind == "excel":
            from app.excel_export import build_timetable_workbook, serialize_timetable_workbook
            data = copy.deepcopy(bundle["tables"])
            data["grade_requirements"] = data["grade_subject_requirements"]
            subjects = {r["id"]: r for r in data["subjects"]}
            teachers = {r["id"]: r for r in data["teachers"]}
            for assignment in data["assignments"]:
                assignment["subject_name"] = subjects[assignment["subject_id"]]["name"]
                assignment["subject_short"] = subjects[assignment["subject_id"]]["short_name"]
                assignment["teacher_name"] = teachers[assignment["teacher_id"]]["name"]
                assignment["teacher_short"] = teachers[assignment["teacher_id"]]["short_name"]
            from types import SimpleNamespace
            workbook = build_timetable_workbook(SimpleNamespace(**bundle["project"]), data, integrity=integrity(bundle))
            raw, suffix, mime = serialize_timetable_workbook(workbook), ".xlsx", "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
        else:
            raise BundleError("Định dạng xuất chưa được hỗ trợ.")
        return {"filename": bundle["project"]["name"] + suffix, "mime": mime, "base64": base64.b64encode(raw).decode()}

    def audit_file(self, filename, encoded):
        from app.schedule_audit.analyzer import analyze_standalone_schedule_file
        raw = base64.b64decode(encoded, validate=True)
        if len(raw) > MAX_BYTES:
            raise BundleError("Tệp vượt giới hạn 8 MiB.")
        report = analyze_standalone_schedule_file(filename=filename, content=raw, include_editable=True)
        token = secrets.token_hex(16)
        with self.lock, self.connection() as db:
            # One resumable working file avoids unbounded copies of large reports.
            db.execute("DELETE FROM audit_drafts")
            db.execute("INSERT INTO audit_drafts VALUES (?, ?, ?)", (token, canonical(report), int(time.time())))
        return self.audit_result(token)

    def _audit_report(self, token):
        with self.connection() as db:
            row = db.execute("SELECT report FROM audit_drafts WHERE token=?", (token,)).fetchone()
        if not row:
            raise BundleError("Không còn tệp đang kiểm tra. Hãy chọn tệp khác.")
        return json.loads(row[0])

    def audit_result(self, token=None):
        if token is None:
            with self.connection() as db:
                row = db.execute("SELECT token FROM audit_drafts ORDER BY updated_at DESC LIMIT 1").fetchone()
            if row is None:
                return None
            token = row[0]
        report = self._audit_report(token)
        with self.connection() as db:
            saved = db.execute("SELECT value FROM settings WHERE key='audit_limits'").fetchone()
        limits = json.loads(saved[0]) if saved else {"class_subject": [], "assignments": []}
        from app.schedule_audit.custom_limits import check_custom_weekly_workload
        return {"token": token, "filename": report["filename"], "summary": report["summary"],
                "issues": report["issues"], "viewer": report["viewer"], "limits": limits,
                "workload": check_custom_weekly_workload(report["viewer"], limits),
                "can_import": report["summary"]["errors"] == 0 and report["summary"]["recognized_lessons"] == report["summary"]["read_lessons"]}

    def edit_audit(self, token, cells):
        from app.schedule_audit.editing import apply_standalone_viewer_edits
        with self.lock:
            report = apply_standalone_viewer_edits(self._audit_report(token), {"viewer": {"cells": cells}})
            report["editable_lessons"] = report["data"]["lessons"]
            with self.connection() as db:
                db.execute("UPDATE audit_drafts SET report=?, updated_at=? WHERE token=?",
                           (canonical(report), int(time.time()), token))
        return self.audit_result(token)

    def save_audit_limits(self, token, limits):
        from app.schedule_audit.custom_limits import validate_limits
        validate_limits(limits)
        # Preserve blank quotas: they deliberately make a teacher's total unverified.
        allowed = {"class_subject": ("grade", "subject", "periods"),
                   "assignments": ("teacher", "subject", "class_name", "periods")}
        limits = {key: [{k: row.get(k, "") for k in fields} for row in limits.get(key, [])]
                  for key, fields in allowed.items()}
        if len(canonical(limits).encode()) > MAX_BYTES:
            raise BundleError("Bảng định mức quá lớn.")
        result = self.audit_result(token)  # Validate token before updating the local profile.
        with self.lock, self.connection() as db:
            db.execute("INSERT OR REPLACE INTO settings VALUES ('audit_limits', ?)", (canonical(limits),))
        return self.audit_result(result["token"])

    def import_schedule_file(self, token):
        report = self._audit_report(token)
        if not report or report["summary"]["errors"] or report["summary"]["recognized_lessons"] != report["summary"]["read_lessons"]:
            raise BundleError("Hãy xử lý lỗi trong tệp trước khi nhập thành bộ lịch.")
        from app.models import SchoolClass, Subject, Teacher, TeacherSubject
        data = report["data"]
        p = data["project"]
        bundle = empty_bundle(Path(report["filename"]).stem[:200] or "Lịch từ tệp", "Trường học", p["days"], p["sessions"], p["periods"])
        with project_database(bundle) as (db, project):
            for model, table in ((Subject, "subjects"), (Teacher, "teachers"), (SchoolClass, "classes"), (Assignment, "assignments")):
                allowed = set(model.__table__.columns.keys()) - {"project_id"}
                for row in data[table]:
                    if row.get("is_placeholder"):
                        raise BundleError("Tệp còn môn hoặc giáo viên chưa xác định. Hãy sửa tệp rồi nhập lại.")
                    db.add(model(project_id=1, **{k: v for k, v in row.items() if k in allowed}))
                db.flush()
            for teacher_id, subject_id in sorted({(a["teacher_id"], a["subject_id"]) for a in data["assignments"]}):
                db.add(TeacherSubject(project_id=1, teacher_id=teacher_id, subject_id=subject_id))
            for row in report["editable_lessons"]:
                db.add(Lesson(project_id=1, assignment_id=row["assignment_id"], slot=row["slot"],
                              block_id=secrets.token_hex(16), block_size=1, locked=False))
            db.flush()
            bundle = export_project(db, project)
        validate_bundle(bundle)
        result = self.import_bundles([{"bundle": bundle}])
        with self.connection() as db:
            db.execute("DELETE FROM audit_drafts WHERE token=?", (token,))
        return result

    def stage_upload(self, project_id, expected, credentials, email, as_new=False, confirmed_remote_revision=None):
        value = self.get(project_id)
        if value["revision"] != expected or value["deleted_at"]:
            raise BundleError("Bộ lịch đã thay đổi. Hãy mở lại trước khi đồng bộ.")
        source = value["source"]
        if not as_new and source and source["email"].lower() != email.lower():
            raise BundleError("Email đã xác minh khác tài khoản nguồn. Chọn tải lên thành bộ lịch mới.")
        key = secrets.token_hex(16)
        request = {**credentials, "bundle": value["bundle"], "operation_id": key}
        if not as_new and source:
            request.update(target_project_id=source["project_id"], expected_revision=confirmed_remote_revision or source["revision"])
        with self.lock, self.connection() as db:
            db.execute("INSERT INTO outbox VALUES(?,?,?,?,?)", (key, project_id, expected,
                canonical({"body": request, "email": email.lower()}), int(time.time())))
        return {"id": key, "request": request}

    def pending_uploads(self):
        with self.connection() as db:
            return [{"id": r["id"], "project_id": r["project_id"], "revision": r["revision"],
                     "created_at": r["created_at"], "email": json.loads(r["request"]).get("email", "")}
                    for r in db.execute("SELECT * FROM outbox ORDER BY created_at")]

    def upload_request(self, operation_id):
        with self.connection() as db:
            row = db.execute("SELECT request FROM outbox WHERE id=?", (operation_id,)).fetchone()
            if not row:
                raise BundleError("Không tìm thấy lượt đồng bộ chờ.")
            stored = json.loads(row["request"])
            return {"id": operation_id, "request": stored.get("body", stored)}

    def refresh_upload(self, operation_id, credentials, email):
        with self.lock, self.connection() as db:
            row = db.execute("SELECT request FROM outbox WHERE id=?", (operation_id,)).fetchone()
            stored = json.loads(row["request"]) if row else None
            if not stored or stored.get("email") != email.lower():
                raise BundleError("Hãy xác minh đúng email của lượt đồng bộ đang chờ.")
            stored["body"].update({k: credentials[k] for k in ("challenge_id", "device_secret", "grant")})
            db.execute("UPDATE outbox SET request=? WHERE id=?", (canonical(stored), operation_id))
        return {"id": operation_id, "request": stored["body"]}

    def complete_upload(self, operation_id, receipt):
        if not receipt.get("saved"):
            raise BundleError("Máy chủ chưa xác nhận lưu dữ liệu.")
        source = {key: receipt[key] for key in ("project_id", "email", "revision")}
        with self.lock, self.connection() as db:
            db.execute("BEGIN IMMEDIATE")
            row = db.execute("SELECT * FROM outbox WHERE id=?", (operation_id,)).fetchone()
            if not row:
                raise BundleError("Lượt đồng bộ đã được xử lý hoặc không tồn tại.")
            db.execute("UPDATE projects SET source=?,synced_revision=? WHERE id=?", (canonical(source), row["revision"], row["project_id"]))
            db.execute("DELETE FROM outbox WHERE id=?", (operation_id,))
        return self.get(row["project_id"])

    def call(self, operation, data):
        if operation == "list": return self.list(data.get("trash", False))
        if operation == "get": return self.get(data["id"])
        if operation == "new": return self.import_bundles([{"bundle": empty_bundle(**data)}])
        if operation == "clone":
            bundle = self.get(data["id"])["bundle"]
            bundle["project"]["name"] += " (bản sao)"
            return self.import_bundles([{"bundle": bundle}])
        if operation == "import": return self.import_bundles(data["items"])
        if operation == "restore_file": return self.import_bundles([{"bundle": read_bundle(base64.b64decode(data["base64"]))}])
        if operation == "preview": return self.preview(data["id"], data["revision"], data["bundle"])
        if operation == "apply_preview": return self.apply_preview(data["token"])
        if operation == "integrity": return integrity(self.get(data["id"])["bundle"])
        if operation == "history": return self.history(data["id"])
        if operation == "undo": return self.undo(data["id"], data["revision"], data["history_id"])
        if operation == "trash": return self.trash(data["id"], data["revision"], data["action"])
        if operation == "manual":
            return self.manual(data["id"], data["revision"], data["action"], **data.get("options", {}))
        if operation == "start_solver": return self.start_solver(data["id"], data["revision"], data["mode"], data.get("seconds", 30))
        if operation == "solver_status": return self.solver_status(data["job_id"])
        if operation == "cancel_solver":
            self.jobs[data["job_id"]]["event"].set()
            return {"cancelled": True}
        if operation == "apply_solver": return self.apply_solver(data["job_id"])
        if operation == "export": return self.export_file(data["id"], data["kind"])
        if operation == "audit_file": return self.audit_file(data["filename"], data["base64"])
        if operation == "audit_result": return self.audit_result(data.get("token"))
        if operation == "edit_audit": return self.edit_audit(data["token"], data["cells"])
        if operation == "save_audit_limits": return self.save_audit_limits(data["token"], data["limits"])
        if operation == "import_schedule_file": return self.import_schedule_file(data["token"])
        if operation == "stage_upload": return self.stage_upload(data["id"], data["revision"], data["credentials"], data["email"], data.get("as_new", False), data.get("confirmed_remote_revision"))
        if operation == "pending_uploads": return self.pending_uploads()
        if operation == "upload_request": return self.upload_request(data["operation_id"])
        if operation == "refresh_upload": return self.refresh_upload(data["operation_id"], data["credentials"], data["email"])
        if operation == "complete_upload": return self.complete_upload(data["operation_id"], data["receipt"])
        if operation == "discard_upload":
            with self.lock, self.connection() as db:
                db.execute("DELETE FROM outbox WHERE id=?", (data["operation_id"],))
            return {"saved": True}
        raise BundleError("Chức năng không hợp lệ.")


_runtime = None


def initialize(directory):
    global _runtime
    if _runtime is None:
        _runtime = Runtime(directory)
    return "ready"


def request(operation, payload):
    try:
        if _runtime is None:
            raise BundleError("Bộ nhớ ứng dụng chưa sẵn sàng.")
        value = _runtime.call(operation, json.loads(payload))
        return canonical({"ok": True, "data": value})
    except Exception as exc:
        return canonical({"ok": False, "message": str(getattr(exc, "detail", exc))})
