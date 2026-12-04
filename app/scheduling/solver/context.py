"""Request-wide search budget and common candidate helpers."""
from __future__ import annotations

from dataclasses import dataclass
from contextlib import contextmanager
from contextvars import ContextVar
import time

_cancel_event = ContextVar("scheduler_cancel_event", default=None)


def cancellation_event():
    return _cancel_event.get()


@contextmanager
def cancellable_search(event):
    token = _cancel_event.set(event)
    try:
        yield
    finally:
        _cancel_event.reset(token)


@dataclass(frozen=True, slots=True)
class SearchBudget:
    deadline: float

    def time_left(self) -> float:
        event = _cancel_event.get()
        if event is not None and event.is_set():
            return 0.0
        return max(0.0, self.deadline - time.monotonic())

    def expired(self, reserve: float = 0.0) -> bool:
        return self.time_left() <= reserve


def genes_from_candidate(candidate: dict, task_count: int) -> list[int | None]:
    genes = list(candidate.get("genes", []))
    return genes if len(genes) == task_count else [None] * task_count


def candidate_key(candidate: dict) -> tuple:
    """Mandatory pins come first, then coverage and soft preferences."""
    return candidate.get("missing_fixed", 0), candidate["unscheduled"], candidate["score"]
