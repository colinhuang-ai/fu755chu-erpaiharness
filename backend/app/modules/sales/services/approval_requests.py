"""Tạo / đóng yêu cầu duyệt (DUY-R1..R3) – dùng chung cho báo giá, đơn, LXK tạm giữ."""

from app.core.clock import now
from app.core.db import new_id
from app.core.services import Actor, notify
from app.extensions import db
from app.modules.sales.models import ApprovalRequest, Customer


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
