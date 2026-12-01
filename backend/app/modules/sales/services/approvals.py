"""Duyệt báo giá / đơn hàng / ngoại lệ lệnh xuất kho (SPEC-BH-10 mục 4.4, DUY-R1..R6)."""

from datetime import timedelta

from sqlalchemy import select

from app.core.clock import now
from app.core.services import ActionError, Actor, log, notify, set_status
from app.extensions import db
from app.modules.finance import rules as finance_rules
from app.modules.finance.models import BankTxn, CashReceipt
from app.modules.logistics.models import ReleaseOrder
from app.modules.logistics.services.releases import release_hold, release_value
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import ApprovalRequest, Customer, Order, Quote


def approve(a: Actor, ap: ApprovalRequest, note: str | None = None, condition: str | None = None) -> str:
    """DUY-R2: TP KD duyệt trước, chuyển GĐ nếu cấp cuối là GĐ; GĐ duyệt thẳng được. DUY-R4: có thể kèm điều kiện."""
    if ap.status != "Chờ duyệt":
        raise ActionError(f"Yêu cầu đã {ap.status}")
    if ap.requested_by == a.id:
        raise ActionError("Người lập không tự duyệt chứng từ của mình (DUY-R3)")
    if a.role != "GD" and not (a.role == "TPKD" and ap.current_level == "TPKD"):
        raise ActionError("Không đúng cấp duyệt")
    decision = {"by": a.id, "at": now().isoformat(), "note": note, "condition": condition}
    if a.role == "TPKD" and ap.final_level == "GD":
        ap.decisions = [*ap.decisions, {**decision, "action": "Chuyển cấp"}]
        ap.current_level = "GD"
        notify(["GD"], f"{ap.doc_type} chờ GĐ duyệt", f"{ap.doc_no} · TP KD đã đồng ý, cần GĐ duyệt cấp cuối",
               "/approvals", "warn")
        return "escalated"
    ap.decisions = [*ap.decisions, {**decision, "action": "Duyệt"}]
    ap.status = "Đã duyệt"
    text = " · ".join(x for x in [note, condition and f"Điều kiện: {condition}"] if x) or None
    c = db.session.get(Customer, ap.customer_id)
    if ap.doc_type == "Đơn hàng":
        o = db.session.get(Order, ap.doc_id)
        if condition:
            o.approval_condition = condition
        set_status(o, "Đã duyệt", a.id, text)
        notify([o.sales_rep_id, o.created_by], "Đơn đã được duyệt", f"{o.no} · {c.short}", f"/orders/{o.id}", "success")
        notify(["DIEUDO"], "Đơn đã duyệt – cần lên lệnh", f"{o.no} · {c.short} · giao {o.delivery_window}", "/dispatch")
    elif ap.doc_type == "Báo giá":
        q = db.session.get(Quote, ap.doc_id)
        set_status(q, "Đã duyệt", a.id, text)
        notify([q.sales_rep_id, q.created_by], "Báo giá đã được duyệt", q.no, f"/quotes/{q.id}", "success")
    else:
        r = db.session.get(ReleaseOrder, ap.doc_id)
        release_hold(r, a.id, f"Duyệt ngoại lệ{': ' + text if text else ''}")
    return "approved"


def return_approval(a: Actor, ap: ApprovalRequest, reason: str) -> None:
    """DUY-R4: từ chối / trả lại bắt buộc ghi lý do."""
    if not (reason or "").strip():
        raise ActionError("Từ chối hoặc trả lại bắt buộc ghi lý do (DUY-R4)")
    if ap.status != "Chờ duyệt":
        raise ActionError(f"Yêu cầu đã {ap.status}")
    if ap.requested_by == a.id:
        raise ActionError("Người lập không tự xử lý yêu cầu của mình")
    if a.role != "GD" and not (a.role == "TPKD" and ap.current_level == "TPKD"):
        raise ActionError("Không đúng cấp duyệt")
    ap.decisions = [*ap.decisions, {"by": a.id, "at": now().isoformat(), "action": "Trả lại", "note": reason}]
    ap.status = "Trả lại"
    if ap.doc_type == "Đơn hàng":
        o = db.session.get(Order, ap.doc_id)
        set_status(o, "Bị trả lại", a.id, reason)
        notify([o.sales_rep_id, o.created_by], "Đơn bị trả lại", f"{o.no}: {reason}", f"/orders/{o.id}", "danger")
    elif ap.doc_type == "Báo giá":
        q = db.session.get(Quote, ap.doc_id)
        set_status(q, "Nháp", a.id, f"Trả lại: {reason}")
        notify([q.sales_rep_id, q.created_by], "Báo giá bị trả lại", f"{q.no}: {reason}", f"/quotes/{q.id}", "danger")
    else:
        r = db.session.get(ReleaseOrder, ap.doc_id)
        log(r, r.status, a.id, f"Không duyệt ngoại lệ: {reason}")


def approval_context(ap: ApprovalRequest) -> dict:
    """HM-R4: người duyệt luôn thấy hạn mức, dư nợ dự kiến, mức vượt, HĐ quá hạn, lịch sử thanh toán 3 tháng."""
    c = db.session.get(Customer, ap.customer_id)
    since = now() - timedelta(days=90)
    payments = [
        {"at": t.at, "amount": t.amount, "ref": t.bank_ref, "channel": "Chuyển khoản"}
        for t in db.session.scalars(select(BankTxn).where(
            BankTxn.customer_id == c.id, BankTxn.status == "Đã hạch toán", BankTxn.at >= since))
    ] + [
        {"at": rc.at, "amount": rc.amount, "ref": rc.no, "channel": "Tiền mặt"}
        for rc in db.session.scalars(select(CashReceipt).where(CashReceipt.customer_id == c.id, CashReceipt.at >= since))
    ]
    payments.sort(key=lambda x: x["at"], reverse=True)
    doc = None
    if ap.doc_type in ("Đơn hàng", "Báo giá"):
        d = db.session.get(Order if ap.doc_type == "Đơn hàng" else Quote, ap.doc_id)
        if d:
            doc = {"no": d.no, "status": d.status, "amount": sales_rules.doc_amount(d.lines),
                   "liters": sales_rules.doc_liters(d.lines), "lines": d.lines}
    elif ap.doc_type == "Lệnh xuất kho":
        r = db.session.get(ReleaseOrder, ap.doc_id)
        if r:

            doc = {"no": r.no, "status": r.status, "amount": release_value(r),
                   "liters": sum(l.qty for l in r.lines), "lines": []}
    return {
        "customer": c, "exposure": finance_rules.exposure(c), "overdue_invoices": finance_rules.overdue_invoices(c.id),
        "payments_3m": payments, "document": doc,
    }
