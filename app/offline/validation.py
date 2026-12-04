"""Run the same scheduling rules against a disposable local project database."""
from __future__ import annotations

from contextlib import contextmanager
from sqlalchemy import create_engine, insert
from sqlalchemy.orm import Session

from app.models import Base, Project, ProjectChangeSettings, User
from app.offline.bundle import validate_bundle
from app.services.change_impact.state import MODELS


@contextmanager
def project_database(bundle):
    validate_bundle(bundle)
    engine = create_engine("sqlite://")
    try:
        Base.metadata.create_all(engine)
        with Session(engine, expire_on_commit=False) as db:
            user = User(id=1, email="local@offline.invalid", password_hash="", name="Thiết bị này", role="super_admin")
            project = Project(id=1, owner_id=1, **bundle["project"])
            db.add(user)
            db.flush()
            db.add(project)
            db.flush()
            db.add(ProjectChangeSettings(project_id=1, post_schedule_editing=bundle["post_schedule_editing"]))
            for model in MODELS:
                rows = []
                for source in bundle["tables"][model.__tablename__]:
                    row = {**source, "project_id": 1}
                    if "submitted_by_user_id" in model.__table__.columns:
                        row["submitted_by_user_id"] = None
                    rows.append(row)
                if rows:
                    db.execute(insert(model), rows)
            db.flush()
            yield db, project
    finally:
        engine.dispose()


def integrity(bundle):
    from app.services.schedule_operations.validation import schedule_integrity_report
    with project_database(bundle) as (db, project):
        return schedule_integrity_report(db, project)
