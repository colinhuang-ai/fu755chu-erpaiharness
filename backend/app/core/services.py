"""Hạ tầng nghiệp vụ dùng chung: người thực hiện, nhật ký, thông báo, đánh số chứng từ, thời hạn xử lý."""

from dataclasses import dataclass
from datetime import timedelta

from app.core.clock import aware, minutes_between, now
from app.core.db import new_id
from app.core.errors import ApiError, NotFound
from app.core.models import DocSequence, Notification, StatusHistory
from app.extensions import db


class ActionError(ApiError):
    """Thao tác bị chặn bởi quy tắc nghiệp vụ (409). `details` liệt kê từng lý do."""

    def __init__(self, message: str, details: list[str] | None = None, commit: bool = False):
        super().__init__(message, status=409, code="action_blocked", details=details or None, commit=commit)


@dataclass(frozen=True)
class Actor:
    id: str
    role: str

    @classmethod
    def of(cls, user) -> "Actor":
        return cls(user.id, user.role)


SYSTEM = Actor("system", "SYSTEM")


def get_or_404(model, obj_id: str, what: str):
    obj = db.session.get(model, obj_id)
    if obj is None:
        raise NotFound(f"{what} '{obj_id}'")
    return obj


# ---------------- Nhật ký (NK-R1) ----------------
def log(doc, to: str, by: str, note: str | None = None, from_status: str | None = ...) -> None:
    db.session.add(StatusHistory(
        doc_type=doc.__doc_type__, doc_id=doc.id, at=now(), actor_id=by,
        from_status=doc.status if from_status is ... else from_status, to_status=to, note=note,
    ))


def log_created(doc, by: str, note: str | None = None) -> None:
    log(doc, doc.status, by, note, from_status=None)


def set_status(doc, to: str, by: str, note: str | None = None) -> None:
    log(doc, to, by, note)
    doc.status = to


# ---------------- Thông báo (mục 13) ----------------
def notify(to: list[str], title: str, body: str, link: str | None = None, kind: str = "info") -> None:
    recipients = list(dict.fromkeys(x for x in to if x))
    db.session.add(Notification(id=new_id("n"), at=now(), to=recipients, title=title, body=body,
                                link=link, kind=kind, read_by=[]))


# ---------------- Đánh số chứng từ (4.6) ----------------
def next_value(key: str, start: int = 0) -> int:
    seq = db.session.get(DocSequence, key, with_for_update=True)
    if seq is None:
        seq = DocSequence(key=key, value=start)
        db.session.add(seq)
    seq.value += 1
    return seq.value


def next_no(prefix: str, mid: str = "") -> str:
    """BG-2611-00012, LXK-KHO1-2611-00456 … (YYMM theo đồng hồ nghiệp vụ)."""
    n = next_value(prefix + mid)
    return f"{prefix}-{mid + '-' if mid else ''}{now():%y%m}-{n:05d}"


# ---------------- 4.5 Thời hạn xử lý ----------------
def make_sla(label: str, holder: str, start, minutes: int) -> dict:
    due = aware(start) + timedelta(minutes=minutes)
    left = minutes_between(now(), due)
    return {"label": label, "holder": holder, "due_at": due, "overdue": left < 0,
            "escalated": left < -minutes, "minutes_left": left}
