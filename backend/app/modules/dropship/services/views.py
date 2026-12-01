"""Số liệu tổng hợp: trang chủ app Sales (ST-02), dashboard kênh (ST-15, mục 15)."""

from collections import defaultdict
from datetime import timedelta

from sqlalchemy import select

from app.core.clock import aware, calendar_days, now
from app.extensions import db
from app.modules.dropship import rules as R
from app.modules.dropship.models import (
    E_HOLD,
    E_IN,
    E_OK,
    E_PAID,
    E_VOID,
    E_WAIT,
    PROTECTED,
    R_ENDED,
    R_STAGE1,
    S_WAIT_PARTNER,
    CommissionEntry,
    CommissionStatement,
    CustomerRegistration,
    SalesPartner,
)
from app.modules.dropship.services.commissions import summary
from app.modules.finance import rules as finance_rules
from app.modules.finance.models import ISSUED_INV, Invoice
from app.modules.sales.models import Order


def month_liters(partner_id: str) -> int:
    """Sản lượng tháng của Sales = lít đã xuất hóa đơn trong tháng (dòng hoa hồng tạo trong tháng)."""
    t = now()
    start = t.replace(day=1, hour=0, minute=0, second=0, microsecond=0)
    return sum(e.qty for e in db.session.scalars(select(CommissionEntry).where(
        CommissionEntry.partner_id == partner_id, CommissionEntry.kind == "Hoa hồng",
        CommissionEntry.created_at >= start)))


def customer_debt(customer_id: str) -> dict:
    invs = finance_rules.open_invoices(customer_id)
    od = [i for i in invs if finance_rules.is_overdue(i)]
    return {"balance": sum(i.total - i.paid for i in invs), "overdue": sum(i.total - i.paid for i in od),
            "overdue_count": len(od), "max_overdue_days": max([finance_rules.overdue_days(i) for i in od] or [0])}


def home(p: SalesPartner) -> dict:
    t = now()
    s = summary(p.id)
    pol = R.policy_of(p)
    vol = month_liters(p.id)
    todos = []
    for r in db.session.scalars(select(CustomerRegistration).where(CustomerRegistration.partner_id == p.id,
                                                                   CustomerRegistration.status.in_(PROTECTED))):
        left = calendar_days(t, aware(r.protect_until)) if r.protect_until else 999
        if left <= R.CHANNEL_PARAMS["warn_days"]:
            todos.append({"kind": "protection", "text": f"{r.name} còn {max(0, left)} ngày bảo vệ"
                          + (" – cần đơn đầu" if r.status == R_STAGE1 else ""), "link": "/customers"})
    ids = R.visible_customer_ids(p.id)
    for i in db.session.scalars(select(Invoice).where(Invoice.customer_id.in_(ids), Invoice.status.in_(ISSUED_INV),
                                                      Invoice.total > Invoice.paid)) if ids else []:
        d = calendar_days(t, aware(i.due_date))
        if d < 0:
            todos.append({"kind": "overdue", "text": f"HĐ {i.number} · {i.customer.short} quá hạn {-d} ngày – nhắc khách",
                          "link": "/customers"})
        elif d <= 5:
            todos.append({"kind": "due", "text": f"HĐ {i.number} · {i.customer.short} đến hạn sau {d} ngày",
                          "link": "/customers"})
    for st in db.session.scalars(select(CommissionStatement).where(CommissionStatement.partner_id == p.id,
                                                                   CommissionStatement.status == S_WAIT_PARTNER)):
        todos.append({"kind": "statement", "text": f"Bảng hoa hồng kỳ {st.period} chờ bạn xác nhận",
                      "link": "/commissions"})
    return {
        "tiles": {"expected": s["expected"], "waiting": s["waiting"], "eligible": s["eligible"],
                  "paid": s["paid_this_month"], "held": s["held"]},
        "month_liters": vol, "tier_threshold": pol.tier_threshold if pol else 0,
        "tier_bonus": pol.tier_bonus if pol else 0, "todos": todos,
    }


def my_customers(p: SalesPartner) -> list[dict]:
    """ST-03: đăng ký của tôi; khách đang bảo vệ kèm công nợ. Khách hết bảo vệ chỉ còn tên, không còn số liệu (BM-R3)."""
    t = now()
    out = []
    for r in db.session.scalars(select(CustomerRegistration).where(CustomerRegistration.partner_id == p.id)
                                .order_by(CustomerRegistration.registered_at.desc())):
        prot = r.status in PROTECTED
        out.append({
            "id": r.id, "no": r.no, "name": r.name, "tax_code": r.tax_code, "customer_type": r.customer_type,
            "status": r.status, "source": r.source, "registered_at": r.registered_at,
            "protect_until": r.protect_until if prot else None,
            "days_left": calendar_days(t, aware(r.protect_until)) if prot and r.protect_until else None,
            "customer_id": r.customer_id if prot else None,
            "message": "Khách đã có người phụ trách" if r.status == "Bị chặn trùng" else r.reject_reason or r.end_reason,
            "debt": R.camelize(customer_debt(r.customer_id)) if prot and r.customer_id else None,
            "locations": [{"id": l.id, "name": l.name, "address": l.address, "region": l.region}
                          for l in (r.customer.locations if prot and r.customer else [])],
            "verified": bool(r.verified_at), "contact": r.contact, "demand": r.demand,
        })
    return out


def dashboard() -> dict:
    """ST-15 / mục 15: sản lượng, doanh thu, hoa hồng, phễu, tuổi nợ theo Sales; khách sắp hết bảo vệ."""
    t = now()
    partners = db.session.scalars(select(SalesPartner).order_by(SalesPartner.code)).all()
    entries = db.session.scalars(select(CommissionEntry)).all()
    regs = db.session.scalars(select(CustomerRegistration)).all()
    by_p = defaultdict(list)
    for e in entries:
        by_p[e.partner_id].append(e)
    rows = []
    for p in partners:
        es = by_p[p.id]
        hh = [e for e in es if e.kind == "Hoa hồng"]
        liters = sum(e.qty for e in hh)
        revenue = 0
        for o in db.session.scalars(select(Order).where(Order.partner_id == p.id, Order.status != "Đã hủy")):
            for inv in o.invoices:
                if inv.status in ISSUED_INV:
                    revenue += sum(l.amount for l in inv.lines)
        commission = sum(e.amount for e in es if e.status in (E_OK, E_IN, E_PAID))
        voided_late = sum(e.base_amount for e in hh if e.status == E_VOID and "HH-R2" in (e.reason or ""))
        reduced = sum(e.base_amount - e.amount for e in hh if e.late_factor and e.late_factor < 1)
        pr = [r for r in regs if r.partner_id == p.id]
        on_time = [e for e in hh if e.late_days is not None]
        rows.append({
            "partner_id": p.id, "code": p.code, "name": p.name, "status": p.status, "tier": p.tier,
            "liters": liters, "revenue": revenue, "commission": commission,
            "commission_per_liter": round(commission / liters, 1) if liters else 0,
            "payable": sum(e.amount for e in es if e.status in (E_OK, E_IN)),
            "paid": sum(e.amount for e in es if e.status == E_PAID),
            "held": sum(e.amount for e in es if e.status == E_HOLD),
            "clawback": sum(e.amount for e in es if e.kind == "Thu hồi"),
            "waiting": sum(e.amount for e in es if e.status == E_WAIT),
            "lost_late": voided_late + reduced,
            "on_time_rate": round(100 * sum(1 for e in on_time if e.late_days <= 15) / len(on_time)) if on_time else None,
            "funnel": {"registered": len(pr), "approved": sum(1 for r in pr if r.approved_at),
                       "first_order": sum(1 for r in pr if r.first_delivery_at),
                       "repeat": sum(1 for r in pr if r.customer_id and len(db.session.scalars(select(Order.id).where(
                           Order.customer_id == r.customer_id, Order.status != "Đã hủy")).all()) > 1)},
            "new_customers": sum(1 for r in pr if r.approved_at and aware(r.approved_at) >= t - timedelta(days=90)),
        })
    expiring = [{"no": r.no, "name": r.name, "partner": next((p.code for p in partners if p.id == r.partner_id), ""),
                 "status": r.status, "protect_until": r.protect_until,
                 "days_left": calendar_days(t, aware(r.protect_until))}
                for r in regs if r.status in PROTECTED and r.protect_until
                and aware(r.protect_until) - t <= timedelta(days=30)]
    moved = [{"no": r.no, "name": r.name, "ended_at": r.ended_at, "reason": r.end_reason}
             for r in regs if r.status == R_ENDED]
    internal_l = internal_rev = 0
    for inv in db.session.scalars(select(Invoice).where(Invoice.status.in_(ISSUED_INV))):
        if inv.order and not inv.order.channel:
            internal_l += sum(l.qty for l in inv.lines)
            internal_rev += sum(l.amount for l in inv.lines)
    ch_l = sum(r["liters"] for r in rows)
    ch_c = sum(r["commission"] for r in rows)
    return {
        "partners": rows, "expiring": sorted(expiring, key=lambda x: x["days_left"]), "moved": moved,
        "totals": {"partners_active": sum(1 for p in partners if p.status == "Hoạt động"),
                   "liters": ch_l, "revenue": sum(r["revenue"] for r in rows), "commission": ch_c,
                   "commission_per_liter": round(ch_c / ch_l, 1) if ch_l else 0,
                   "payable": sum(r["payable"] for r in rows), "paid": sum(r["paid"] for r in rows),
                   "held": sum(r["held"] for r in rows), "clawback": sum(r["clawback"] for r in rows),
                   "internal_liters": internal_l, "internal_revenue": internal_rev},
    }

