"""Đổi kỳ giá (GIA-R5, E01) và tác vụ định kỳ."""

from sqlalchemy import select

from app.core.models import AppSetting
from app.core.services import log, notify, set_status
from app.extensions import db
from app.modules.logistics.models import ReleaseOrder
from app.modules.logistics.services.releases import HOLD, hold_reason_for
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import Customer, Order, Quote
from app.modules.sales.services.approval_requests import close_approvals_of
from app.modules.sales.services.quotes import OPEN_STATUSES, expire_quotes


APPLIED_KEY = "applied_period"


def apply_price_period() -> dict:
    """Khi kỳ giá mới có hiệu lực: báo giá chưa chốt hết hiệu lực; đơn chưa xuất tính lại giá tạm tính;
    LXK chưa xuất bị tạm giữ nếu giá trị tăng làm vượt hạn mức."""
    p = sales_rules.active_period()
    expired, repriced, held = [], [], []
    for q in db.session.scalars(select(Quote).where(Quote.status.in_(OPEN_STATUSES))):
        if any(l.period_code != p.code for l in q.lines):
            set_status(q, "Hết hiệu lực", "system", f"Kỳ giá {p.code} có hiệu lực (BG-R3)")
            close_approvals_of(q.id)
            expired.append(q.no)
    for o in db.session.scalars(select(Order).where(
            Order.status.in_(("Đã duyệt", "Đang thực hiện", "Tạm giữ", "Chờ duyệt", "Nháp")),
            Order.pricing_basis == "Xuất kho")):
        c = db.session.get(Customer, o.customer_id)
        region = sales_rules.region_for(c, o.location_id, o.suggested_warehouse_id)
        changed = False
        for l in o.lines:
            exported = sum(rl.qty for r in o.releases if r.exported_at for rl in r.lines if rl.order_line_id == l.id)
            if exported >= l.qty or l.period_code == p.code:
                continue
            l.period_code, l.base_price = p.code, p.base[l.product_id][region]
            l.price = l.base_price - l.discount
            changed = True
        if changed:
            repriced.append(o.no)
            log(o, o.status, "system", f"Tính lại giá tạm tính theo {p.code} (GIA-R5)")
            notify([o.sales_rep_id], "Đơn được tính lại giá", f"{o.no} · theo kỳ {p.code}", f"/orders/{o.id}")
    for r in db.session.scalars(select(ReleaseOrder).where(
            ReleaseOrder.status.in_(("Mới", "Đã gán xe", "Tài xế đã nhận")))).all():
        hold = hold_reason_for(r.order, [(l.order_line_id, l.qty) for l in r.lines], r.id)
        if hold:
            r.hold_reason = hold
            set_status(r, HOLD, "system", f"Đổi kỳ giá làm vượt hạn mức: {hold}")
            held.append(r.no)
            notify(["DIEUDO", r.order.sales_rep_id], "Lệnh bị tạm giữ do đổi giá", f"{r.no}: {hold}", "/dispatch", "warn")
    return {"period": p.code, "expired": expired, "repriced": repriced, "held": held}


def system_tick() -> list[str]:
    """Chạy định kỳ (cron / worker): đổi kỳ giá (GIA-R5), báo giá quá hạn hiệu lực (BG-R3)."""
    msgs = []
    p = sales_rules.active_period()
    setting = db.session.get(AppSetting, APPLIED_KEY)
    if p and (setting is None or setting.value.get("code") != p.code):
        r = apply_price_period()
        if setting is None:
            setting = AppSetting(key=APPLIED_KEY, value={}, note="Kỳ giá đã chạy xử lý GIA-R5")
            db.session.add(setting)
        setting.value = {"code": p.code}
        held = f", {len(r['held'])} lệnh tạm giữ" if r["held"] else ""
        msgs.append(f"Kỳ giá {p.code} có hiệu lực: {len(r['expired'])} báo giá hết hiệu lực, "
                    f"{len(r['repriced'])} đơn tính lại giá{held}")
    msgs.extend(f"{no} hết hiệu lực" for no in expire_quotes())
    return msgs
