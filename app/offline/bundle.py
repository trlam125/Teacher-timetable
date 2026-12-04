"""Versioned, allowlisted project exchange format, shared by server and Android."""
from __future__ import annotations

import hashlib
import json

from sqlalchemy import Boolean, Integer, String, delete, insert, select

from app.models import Project, ProjectChangeSettings
from app.services.change_impact.state import MODELS, PROJECT_FIELDS

FORMAT = "vn.smarttkb.project"
VERSION = 1
MAX_BYTES = 8 * 1024 * 1024
MAX_ROWS = 50000


class BundleError(ValueError):
    pass


def canonical(value):
    return json.dumps(value, ensure_ascii=False, sort_keys=True, separators=(",", ":"), allow_nan=False)


def revision(bundle):
    return hashlib.sha256(canonical(bundle).encode()).hexdigest()


def export_project(db, project):
    tables = {}
    for model in MODELS:
        rows = []
        for row in db.execute(select(model.__table__).where(model.project_id == project.id).order_by(model.id)).mappings():
            values = {key: value for key, value in row.items() if key not in {"project_id", "submitted_by_user_id"}}
            rows.append(values)
        tables[model.__tablename__] = rows
    settings = db.get(ProjectChangeSettings, project.id)
    return {"format": FORMAT, "version": VERSION,
            "project": {key: getattr(project, key) for key in PROJECT_FIELDS},
            "post_schedule_editing": bool(settings and settings.post_schedule_editing), "tables": tables}


def _error(message):
    raise BundleError(message)


def _integer(value, label, low, high):
    if type(value) is not int or not low <= value <= high:
        _error(f"{label} phải là số nguyên từ {low} đến {high}.")


def validate_bundle(bundle):
    if not isinstance(bundle, dict) or set(bundle) != {"format", "version", "project", "post_schedule_editing", "tables"}:
        _error("Cấu trúc tệp Smart TKB không hợp lệ.")
    if bundle["format"] != FORMAT or type(bundle["version"]) is not int or bundle["version"] != VERSION:
        _error("Phiên bản tệp Smart TKB chưa được hỗ trợ.")
    if len(canonical(bundle).encode()) > MAX_BYTES:
        _error("Bộ dữ liệu vượt giới hạn 8 MiB.")
    project = bundle["project"]
    if not isinstance(project, dict) or set(project) != set(PROJECT_FIELDS):
        _error("Thiếu cấu hình bộ thời khóa biểu.")
    for key in ("name", "school_name"):
        if not isinstance(project[key], str) or not 1 <= len(project[key].strip()) <= 200:
            _error("Tên bộ lịch/tên trường không hợp lệ.")
    _integer(project["days"], "Số ngày", 1, 7)
    _integer(project["sessions"], "Số buổi", 1, 2)
    _integer(project["periods_per_session"], "Số tiết mỗi buổi", 1, 12)
    if type(bundle["post_schedule_editing"]) is not bool:
        _error("Trạng thái chỉnh sửa sau xếp không hợp lệ.")
    tables = bundle["tables"]
    if not isinstance(tables, dict) or set(tables) != {m.__tablename__ for m in MODELS}:
        _error("Danh sách bảng dữ liệu không hợp lệ.")
    ids = {}
    total = 0
    for model in MODELS:
        table = model.__tablename__
        rows = tables[table]
        if not isinstance(rows, list):
            _error(f"Bảng {table} không hợp lệ.")
        total += len(rows)
        if total > MAX_ROWS:
            _error("Bộ dữ liệu có quá nhiều dòng.")
        columns = {c.name: c for c in model.__table__.columns if c.name not in {"project_id", "submitted_by_user_id"}}
        seen = set()
        for row in rows:
            if not isinstance(row, dict) or set(row) != set(columns):
                _error(f"Các trường của bảng {table} không hợp lệ.")
            _integer(row["id"], f"Mã {table}", 1, 2147483647)
            if row["id"] in seen:
                _error(f"Mã dữ liệu bị trùng trong {table}.")
            seen.add(row["id"])
            for key, column in columns.items():
                value = row[key]
                if value is None:
                    if not column.nullable:
                        _error(f"{table}.{key} không được để trống.")
                elif isinstance(column.type, Boolean):
                    if type(value) is not bool:
                        _error(f"{table}.{key} phải là đúng/sai.")
                elif isinstance(column.type, Integer):
                    _integer(value, f"{table}.{key}", 0, 2147483647)
                else:
                    limit = column.type.length if isinstance(column.type, String) and column.type.length else 65536
                    if not isinstance(value, str) or len(value) > limit:
                        _error(f"{table}.{key} không hợp lệ hoặc quá dài.")
        ids[table] = seen
    maximum = project["days"] * project["sessions"] * project["periods_per_session"]
    def slots(raw):
        try:
            values = json.loads(raw)
        except (ValueError, TypeError):
            _error("Danh sách tiết tránh không hợp lệ.")
        if not isinstance(values, list) or any(type(v) is not int or not 0 <= v < maximum for v in values):
            _error("Danh sách tiết tránh nằm ngoài cấu hình bộ lịch.")
    slots(project["blocked_slots_json"])
    for model in MODELS:
        table = model.__tablename__
        for row in tables[table]:
            for column in model.__table__.columns:
                if column.name not in row or row[column.name] is None:
                    continue
                for fk in column.foreign_keys:
                    target = fk.column.table.name
                    if target in ids and row[column.name] not in ids[target]:
                        _error(f"Tham chiếu {table}.{column.name} không thuộc bộ dữ liệu.")
            for key in ("blocked_slots_json", "unavailable_json"):
                if key in row:
                    slots(row[key])
            if "slot" in row:
                _integer(row["slot"], "Vị trí tiết", 0, maximum - 1)
            if "block_mode" in row and row["block_mode"] not in {"free", "preferred_double", "required_double", "max_two_consecutive"}:
                _error("Chế độ tiết đôi không hợp lệ.")
            if "periods_per_week" in row:
                _integer(row["periods_per_week"], "Số tiết mỗi tuần", 1, 168)
            if "group_size" in row:
                _integer(row["group_size"], "Cỡ nhóm tiết", 1, 2)
            if "block_size" in row:
                _integer(row["block_size"], "Cỡ khối tiết", 1, 2)
        # Check business unique keys before any database mutations.
        for constraint in model.__table__.constraints:
            if constraint.__class__.__name__ != "UniqueConstraint":
                continue
            keys = [c.name for c in constraint.columns if c.name != "project_id"]
            seen = set()
            for row in tables[table]:
                values = tuple(row[key] for key in keys)
                if None not in values and values in seen:
                    _error(f"Dữ liệu bị trùng trong {table}.")
                seen.add(values)
    return bundle


def read_bundle(raw):
    if len(raw) > MAX_BYTES:
        _error("Tệp vượt giới hạn 8 MiB.")
    def unique(pairs):
        result = {}
        for key, value in pairs:
            if key in result:
                _error("Tệp có trường JSON trùng tên.")
            result[key] = value
        return result
    try:
        value = json.loads(raw, object_pairs_hook=unique, parse_constant=lambda _: _error("Số JSON không hợp lệ."))
        return validate_bundle(value)
    except (ValueError, TypeError, RecursionError) as exc:
        raise BundleError(str(exc) if isinstance(exc, BundleError) else "Không đọc được tệp Smart TKB.") from exc


def replace_project(db, project, bundle):
    """Caller owns transaction and project lock. Reallocate every imported row ID."""
    validate_bundle(bundle)
    for model in reversed(MODELS):
        db.execute(delete(model).where(model.project_id == project.id))
    db.flush()
    mappings = {}
    for model in MODELS:
        table = model.__tablename__
        mappings[table] = {}
        batch = []
        for source in bundle["tables"][table]:
            values = {k: v for k, v in source.items() if k != "id"}
            values["project_id"] = project.id
            for column in model.__table__.columns:
                for fk in column.foreign_keys:
                    target = fk.column.table.name
                    if target in mappings and values.get(column.name) is not None:
                        values[column.name] = mappings[target][values[column.name]]
            if "submitted_by_user_id" in model.__table__.columns:
                values["submitted_by_user_id"] = None
            batch.append(values)
        if batch:
            generated = db.scalars(insert(model).returning(model.id, sort_by_parameter_order=True), batch).all()
            mappings[table] = {source["id"]: new_id for source, new_id in zip(bundle["tables"][table], generated)}
    for key in PROJECT_FIELDS:
        setattr(project, key, bundle["project"][key])
    settings = db.get(ProjectChangeSettings, project.id)
    if settings is None:
        db.add(ProjectChangeSettings(project_id=project.id, post_schedule_editing=bundle["post_schedule_editing"]))
    else:
        settings.post_schedule_editing = bundle["post_schedule_editing"]
    db.flush()


def create_project(db, owner_id, bundle):
    validate_bundle(bundle)
    project = Project(owner_id=owner_id, **bundle["project"])
    db.add(project)
    db.flush()
    replace_project(db, project, bundle)
    return project
