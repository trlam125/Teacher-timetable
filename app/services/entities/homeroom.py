from fastapi import HTTPException
from sqlalchemy.orm import Session

from app.models import Teacher


def homeroom_fields(db: Session, project_id: int, fields: dict) -> dict:
    """Resolve a project teacher or a separately entered homeroom name."""
    teacher_id = fields.get("homeroom_teacher_id")
    if teacher_id not in (None, ""):
        if isinstance(teacher_id, bool) or not str(teacher_id).isdecimal():
            raise HTTPException(400, "Giáo viên chủ nhiệm không hợp lệ")
        try:
            teacher_id = int(teacher_id)
        except (TypeError, ValueError) as exc:
            raise HTTPException(400, "Giáo viên chủ nhiệm không hợp lệ") from exc
        if not 0 < teacher_id <= 2_147_483_647:
            raise HTTPException(400, "Giáo viên chủ nhiệm không hợp lệ")
        teacher = db.get(Teacher, teacher_id)
        if teacher is None or teacher.project_id != project_id:
            raise HTTPException(400, "Giáo viên chủ nhiệm không thuộc bộ thời khóa biểu")
        return {"homeroom_teacher_id": teacher.id, "homeroom_teacher_name": teacher.name}
    name = fields.get("homeroom_teacher_name") or ""
    if not isinstance(name, str) or len(name.strip()) > 120:
        raise HTTPException(400, "Tên giáo viên chủ nhiệm tối đa 120 ký tự")
    return {"homeroom_teacher_id": None, "homeroom_teacher_name": name.strip()}
