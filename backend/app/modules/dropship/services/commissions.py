"""Ghi nhận hoa hồng theo tiền thực thu (SPEC-BH-50 mục 8) và bút toán (mục 10).

Được gọi từ nghiệp vụ hóa đơn / thu tiền của module finance (import lazy):
- `on_invoice_issued(inv)`  – HĐ cấp mã (Chờ khách trả), HĐ điều chỉnh (HH-R4)
- `on_invoice_payment(inv)` – phân bổ / hủy phân bổ tiền (HH-R5, HH-R6, HH-R3)
"""

from sqlalchemy import select

from app.core.clock import aware, calendar_days, fmt_num, jround, now
from app.core.db import new_id
from app.core.services import notify
from app.extensions import db
from app.modules.dropship import rules as R
from app.modules.dropship.models import (
    E_HOLD,
    E_IN,
    E_OK,
    E_PAID,
    E_VOID,
    E_WAIT,
    S_WAIT_APPROVAL,
    S_WAIT_PARTNER,
    CommissionEntry,
    CommissionStatement,
    CustomerRegistration,
    SalesPartner,
)
from app.modules.finance.models import ISSUED_INV, Invoice
from app.modules.finance.services.journal import journal
from app.modules.sales.models import Order


OPEN_STATEMENT = (S_WAIT_PARTNER, S_WAIT_APPROVAL, "Có khiếu nại", "Nháp")


def _entry(**kw) -> CommissionEntry:
    e = CommissionEntry(id=new_id("ce"), created_at=now(), **kw)
    db.session.add(e)
    return e


def _protected_by(o: Order, at) -> CustomerRegistration | None:
    r = R.protection_of(o.customer_id)
    if r and r.partner_id == o.partner_id:
        return r
    return None


def _payable_account(p: SalesPartner) -> str:
    return "1388" if p.status == "Chấm dứt" else "3388"


def _doc(e: CommissionEntry) -> str:
    inv = db.session.get(Invoice, e.invoice_id) if e.invoice_id else None
    return f"HH {e.partner_id}" + (f" · HĐ {inv.number}" if inv and inv.number else "")


def _make_eligible(e: CommissionEntry, inv: Invoice | None) -> None:
    """HH-R1/R2: thu đủ → hệ số trả muộn; > 60 ngày → Không đủ điều kiện."""
    t = now()
    days = max(0, calendar_days(aware(inv.due_date), t)) if inv else 0
    f = R.late_factor(days)
    e.late_days, e.late_factor = days, f
    e.amount = jround(e.base_amount * f)
    if f == 0:
        e.status, e.reason = E_VOID, f"Khách trả đủ khi đã quá hạn {days} ngày (HH-R2)"
        return
    e.status, e.eligible_at = E_OK, t
    if f < 1:
        e.reason = f"Khách trả muộn {days} ngày – hệ số {int(f * 100)}% (HH-R2)"
    journal("Hoa hồng Sales thị trường đủ điều kiện", _doc(e), "641", "3388", e.amount)


def _unmake_eligible(e: CommissionEntry) -> None:
    journal("Đảo hoa hồng đủ điều kiện (hủy phân bổ)", _doc(e), "3388", "641", e.amount)
    e.status, e.eligible_at, e.late_factor, e.late_days, e.amount = E_WAIT, None, None, None, e.base_amount
    e.reason = "Hủy phân bổ tiền – chờ khách trả lại (HH-R6)"


def _clawback(e: CommissionEntry, qty: int, reason: str, adjust_invoice_id: str | None = None) -> CommissionEntry:
    """Sau khi đã chi (hoặc đã vào bảng kỳ đã duyệt): dòng Thu hồi số âm vào kỳ kế tiếp (HH-R4, HH-R6)."""
    p = db.session.get(SalesPartner, e.partner_id)
    amount = -jround(qty * e.unit * (e.late_factor or 1))
    c = _entry(partner_id=e.partner_id, kind="Thu hồi", customer_id=e.customer_id, order_id=e.order_id,
               invoice_id=e.invoice_id, adjust_invoice_id=adjust_invoice_id, source_entry_id=e.id,
               product_id=e.product_id, qty=-qty, unit=e.unit, base_amount=amount, late_factor=e.late_factor,
               amount=amount, status=E_OK, eligible_at=now(), reason=reason)
    journal("Thu hồi hoa hồng đã chi", _doc(e), _payable_account(p), "641", -amount)
    notify([p.user_id], "Thu hồi hoa hồng", f"{fmt_num(amount)} ₫ · {reason}", "/commissions", "warn")
    return c


def _refresh_statement(s: CommissionStatement) -> None:
    from app.modules.dropship.services.statements import recompute

    recompute(s)


def on_invoice_issued(inv: Invoice) -> None:
    o = inv.order
    if not o or not o.channel or not o.partner_id:
        return
    if inv.adjusts_id:
        _on_adjustment(inv, o)
        return
    p = db.session.get(SalesPartner, o.partner_id)
    reg = _protected_by(o, inv.date)
    ended = p.terminated_at and aware(inv.date) >= aware(p.terminated_at)
    total = 0
    for l in inv.lines:
        ol = next((x for x in o.lines if x.product_id == l.product_id), None)
        unit = float(ol.commission_unit or 0) if ol else 0.0
        base = jround(l.qty * unit)
        kw = dict(partner_id=p.id, customer_id=o.customer_id, order_id=o.id, invoice_id=inv.id,
                  product_id=l.product_id, qty=l.qty, unit=unit, base_amount=base, amount=base)
        if reg is None:
            _entry(**kw, status=E_VOID, amount=0, reason="Khách không còn được bảo vệ cho bạn khi lập hóa đơn (BV-R6)")
        elif ended:
            _entry(**kw, status=E_VOID, amount=0, reason="Hóa đơn lập sau ngày chấm dứt hợp đồng (ST-R5)")
        elif unit <= 0:
            _entry(**kw, status=E_VOID, amount=0, reason="Chiết khấu nhường vượt hoa hồng gốc – hoa hồng dòng bằng 0 (KB-R2)")
        else:
            _entry(**kw, status=E_WAIT)
            total += base
    if total:
        notify([p.user_id], "Hóa đơn đã cấp mã – hoa hồng chờ khách trả",
               f"HĐ {inv.number} · {fmt_num(total)} ₫ · hạn {aware(inv.due_date):%d/%m/%Y}", "/commissions", "info")
    db.session.flush()
    on_invoice_payment(inv)  # HH-R3: khách trả trước đã phân bổ đủ


def _on_adjustment(adj: Invoice, o: Order) -> None:
    """HH-R4: điều chỉnh giảm → chưa chi thì tính lại, đã chi thì Thu hồi; điều chỉnh tăng → thêm dòng mới."""
    orig = db.session.get(Invoice, adj.adjusts_id)
    for l in adj.lines:
        entries = db.session.scalars(select(CommissionEntry).where(
            CommissionEntry.invoice_id == orig.id, CommissionEntry.kind == "Hoa hồng",
            CommissionEntry.product_id == l.product_id, CommissionEntry.qty > 0).order_by(CommissionEntry.created_at.desc())).all()
        if l.qty > 0:
            ol = next((x for x in o.lines if x.product_id == l.product_id), None)
            unit = float(ol.commission_unit or 0) if ol else 0.0
            if entries and unit > 0 and _protected_by(o, adj.date):
                base = jround(l.qty * unit)
                _entry(partner_id=o.partner_id, customer_id=o.customer_id, order_id=o.id, invoice_id=orig.id,
                       adjust_invoice_id=adj.id, product_id=l.product_id, qty=l.qty, unit=unit, base_amount=base,
                       amount=base, status=E_WAIT, reason=f"HĐ điều chỉnh tăng {adj.number}")
            continue
        left = -l.qty
        for e in entries:
            if left <= 0:
                break
            if e.status == E_VOID:
                continue
            x = min(e.qty, left)
            left -= x
            st = db.session.get(CommissionStatement, e.statement_id) if e.statement_id else None
            if e.status in (E_WAIT, E_OK, E_HOLD) or (st and st.status in OPEN_STATEMENT):
                old = e.amount
                e.qty -= x
                e.base_amount = jround(e.qty * e.unit)
                e.amount = jround(e.base_amount * (e.late_factor or 1)) if e.status != E_WAIT else e.base_amount
                e.reason = f"Tính lại theo HĐ điều chỉnh giảm {adj.number} (HH-R4)"
                if e.status in (E_OK, E_IN):
                    journal("Giảm hoa hồng theo HĐ điều chỉnh", _doc(e), "3388", "641", old - e.amount)
                if st:
                    _refresh_statement(st)
            else:
                _clawback(e, x, f"HĐ điều chỉnh giảm {adj.number}: −{fmt_num(x)} lít", adj.id)


def on_invoice_payment(inv: Invoice) -> None:
    """HH-R5: thu đủ → Đủ điều kiện ngay. HH-R6: hủy phân bổ → quay về Chờ khách trả / Thu hồi nếu đã chi."""
    if inv.status not in ISSUED_INV:
        return
    entries = db.session.scalars(select(CommissionEntry).where(
        CommissionEntry.invoice_id == inv.id, CommissionEntry.kind == "Hoa hồng", CommissionEntry.qty > 0)).all()
    if not entries:
        return
    p = db.session.get(SalesPartner, entries[0].partner_id)
    if inv.total > 0 and inv.paid >= inv.total:
        got = 0
        for e in entries:
            if e.status == E_WAIT:
                if p.fraud_hold:
                    e.status, e.reason = E_HOLD, "Sales tạm ngưng vì nghi gian lận (ST-R4)"
                    continue
                _make_eligible(e, inv)
                got += e.amount if e.status == E_OK else 0
        if got:
            notify([p.user_id], "Hoa hồng đủ điều kiện", f"HĐ {inv.number} đã thu đủ · {fmt_num(got)} ₫ chờ kỳ chi",
                   "/commissions", "success")
        _new_customer_bonus(inv, p)
        return
    for e in entries:
        if e.status == E_OK and not e.statement_id:
            _unmake_eligible(e)
        elif e.status == E_IN:
            st = db.session.get(CommissionStatement, e.statement_id)
            if st and st.status in OPEN_STATEMENT:
                e.statement_id = None
                _unmake_eligible(e)
                _refresh_statement(st)
            else:
                _redo_after_clawback(e, f"Hủy phân bổ tiền HĐ {inv.number} (HH-R6)")
        elif e.status == E_PAID:
            _redo_after_clawback(e, f"Hủy phân bổ tiền HĐ {inv.number} sau khi đã chi (HH-R6)")


def _redo_after_clawback(e: CommissionEntry, reason: str) -> None:
    """Thu hồi phần đã chi và mở lại một dòng Chờ khách trả để khách trả lại thì vẫn được hưởng."""
    if db.session.scalars(select(CommissionEntry.id).where(CommissionEntry.source_entry_id == e.id,
                                                           CommissionEntry.kind == "Thu hồi")).first():
        return
    _clawback(e, e.qty, reason)
    _entry(partner_id=e.partner_id, customer_id=e.customer_id, order_id=e.order_id, invoice_id=e.invoice_id,
           product_id=e.product_id, qty=e.qty, unit=e.unit, base_amount=e.base_amount, amount=e.base_amount,
           status=E_WAIT, source_entry_id=e.id, reason="Mở lại sau thu hồi – chờ khách trả")
    e.kind = "Hoa hồng (đã thu hồi)"


def _new_customer_bonus(inv: Invoice, p: SalesPartner) -> None:
    """CS-R2: thưởng cố định khi khách mới thanh toán đủ hóa đơn đầu tiên, đơn đầu từ ngưỡng lít."""
    pol = R.policy_of(p)
    if not pol or not pol.new_customer_bonus:
        return
    if db.session.scalars(select(CommissionEntry.id).where(
            CommissionEntry.partner_id == p.id, CommissionEntry.customer_id == inv.customer_id,
            CommissionEntry.kind == "Thưởng khách mới")).first():
        return
    first_inv = db.session.scalars(select(Invoice).where(
        Invoice.customer_id == inv.customer_id, Invoice.status.in_(ISSUED_INV), Invoice.adjusts_id.is_(None))
        .order_by(Invoice.date, Invoice.created_at).limit(1)).first()
    if not first_inv or first_inv.id != inv.id:
        return
    first_order = db.session.scalars(select(Order).where(Order.customer_id == inv.customer_id, Order.status != "Đã hủy")
                                     .order_by(Order.date).limit(1)).first()
    liters = sum(l.qty for l in first_order.lines) if first_order else 0
    if first_order is None or first_order.partner_id != p.id or liters < pol.new_customer_min_liters:
        return
    e = _entry(partner_id=p.id, kind="Thưởng khách mới", customer_id=inv.customer_id, order_id=first_order.id,
               invoice_id=inv.id, qty=0, unit=0, base_amount=pol.new_customer_bonus, amount=pol.new_customer_bonus,
               late_factor=1, status=E_OK, eligible_at=now(),
               reason=f"Khách mới trả đủ hóa đơn đầu, đơn đầu {fmt_num(liters)} lít (CS-R2)")
    journal("Thưởng khách mới Sales thị trường", _doc(e), "641", "3388", e.amount)
    notify([p.user_id], "Thưởng khách mới", f"{fmt_num(e.amount)} ₫", "/commissions", "success")


def tick() -> list[str]:
    """AC-11: đến ngày thứ 61 sau hạn mà khách chưa trả đủ → Không đủ điều kiện."""
    msgs = []
    t = now()
    for e in db.session.scalars(select(CommissionEntry).where(CommissionEntry.status == E_WAIT)).all():
        inv = db.session.get(Invoice, e.invoice_id) if e.invoice_id else None
        if not inv or inv.paid >= inv.total:
            continue
        days = calendar_days(aware(inv.due_date), t)
        if days > R.CHANNEL_PARAMS["void_overdue_days"]:
            e.status, e.amount = E_VOID, 0
            e.reason = f"Hóa đơn {inv.number} quá hạn {days} ngày chưa thu đủ (HH-R2)"
            p = db.session.get(SalesPartner, e.partner_id)
            notify([p.user_id], "Hoa hồng không đủ điều kiện", e.reason, "/commissions", "danger")
            msgs.append(e.reason)
    return msgs


# ---------------- Tổng hợp cho app (ST-02, ST-06) ----------------
def expected(partner_id: str) -> int:
    """Dự kiến: đơn đã duyệt, phần chưa xuất hóa đơn × hoa hồng còn lại (không lưu – đổi theo đơn)."""
    total = 0
    for o in db.session.scalars(select(Order).where(
            Order.partner_id == partner_id,
            Order.status.in_(("Chờ xác minh", "Chờ duyệt", "Đã duyệt", "Đang thực hiện", "Tạm giữ", "Đã giao đủ")))):
        for l in o.lines:
            total += jround(max(0, l.qty - l.invoiced_qty) * float(l.commission_unit or 0))
    return total


def summary(partner_id: str) -> dict:
    t = now()
    rows = db.session.scalars(select(CommissionEntry).where(CommissionEntry.partner_id == partner_id)).all()
    month = [e for e in rows if e.status == E_PAID and e.paid_at and aware(e.paid_at).strftime("%Y-%m") == t.strftime("%Y-%m")]
    return {
        "expected": expected(partner_id),
        "waiting": sum(e.amount for e in rows if e.status == E_WAIT),
        "eligible": sum(e.amount for e in rows if e.status in (E_OK, E_IN)),
        "held": sum(e.amount for e in rows if e.status == E_HOLD),
        "paid_this_month": sum(e.amount for e in month),
        "paid_total": sum(e.amount for e in rows if e.status == E_PAID),
    }
