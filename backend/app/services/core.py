"""Hạ tầng nghiệp vụ dùng chung: người thực hiện, nhật ký, thông báo, bút toán, đánh số chứng từ, duyệt."""

from dataclasses import dataclass

from ..common.errors import ApiError, NotFound
from ..extensions import db
from ..models import ApprovalRequest, Customer, DocSequence, JournalEntry, Notification, StatusHistory
from ..models.base import new_id
from .clock import jround, now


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


# ---------------- Bút toán (mục 12) ----------------
def journal(event: str, doc_no: str, debit: str, credit: str, amount: float) -> None:
    db.session.add(JournalEntry(id=new_id("j"), at=now(), event=event, doc_no=doc_no,
                                debit=debit, credit=credit, amount=jround(amount)))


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


# ---------------- Yêu cầu duyệt (DUY-R1..R3) ----------------
def close_approvals_of(doc_id: str) -> None:
    for ap in db.session.scalars(
        db.select(ApprovalRequest).where(ApprovalRequest.doc_id == doc_id, ApprovalRequest.status == "Chờ duyệt")
    ):
        ap.status = "Trả lại"


def create_approval(actor: Actor, doc_type: str, doc_id: str, doc_no: str, customer_id: str,
                    violations: list[dict], final_level: str, escalated_self: bool = False) -> ApprovalRequest:
    close_approvals_of(doc_id)
    current = "GD" if escalated_self or actor.role == "TPKD" else "TPKD"
    ap = ApprovalRequest(
        id=new_id("ap"), doc_type=doc_type, doc_id=doc_id, doc_no=doc_no, customer_id=customer_id,
        requested_by=actor.id, requested_at=now(), violations=violations, final_level=final_level,
        current_level=current, status="Chờ duyệt", decisions=[],
    )
    db.session.add(ap)
    to = ["GD"] if current == "GD" else ["TPKD", *(["GD"] if final_level == "GD" else [])]
    c = db.session.get(Customer, customer_id)
    notify(to, f"{doc_type} chờ duyệt",
           f"{doc_no} · {c.short if c else ''} · {', '.join(v['label'] for v in violations)}", "/approvals", "warn")
    return ap
