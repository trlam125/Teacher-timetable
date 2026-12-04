from __future__ import annotations

from importlib.metadata import PackageNotFoundError, version
import os
import platform

from .scoring import _quality_timeout_seconds, _solver_timeout_seconds

SCHEDULER_REVISION = "2026-11-27-coverage-and-quality"


def scheduler_runtime_diagnostics() -> dict:
    try:
        ortools_version = version("ortools")
    except PackageNotFoundError:
        ortools_version = None
    load_error = None
    try:
        from .cp_sat import load_cp_sat
        cp_model = load_cp_sat()
        if cp_model is None:
            load_error = "Unavailable"
        else:
            cp_model.CpModel()
            if cp_model.__name__ == "app.offline.cpsat":
                ortools_version = "9.12.4544 (Android C++ JNI)"
    except (ImportError, OSError) as exc:
        load_error = type(exc).__name__
    return {
        "scheduler_revision": SCHEDULER_REVISION,
        "python_version": platform.python_version(),
        "cpu_count": os.cpu_count(),
        "search_budget_seconds": _solver_timeout_seconds(),
        "rebuild_budget_seconds": min(3600.0, _solver_timeout_seconds() * 2),
        "quality_budget_seconds": _quality_timeout_seconds(),
        "ortools_version": ortools_version,
        "cp_sat_available": load_error is None,
        "cp_sat_load_error": load_error,
    }
