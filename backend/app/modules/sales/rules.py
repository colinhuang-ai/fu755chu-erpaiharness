"""Quy tắc kinh doanh: giá (4.1), tiến độ đơn (3.3), ma trận duyệt (4.4), thời hạn xử lý đơn (4.5)."""

from sqlalchemy import select

from app.core.clock import aware, fmt_dec, fmt_num, now
from app.core.params import PARAMS
from app.core.services import ActionError, make_sla
from app.extensions import db
from app.modules.finance import rules as finance_rules
from app.modules.finance.models import ISSUED_INV
from app.modules.inventory import rules as inventory_rules
from app.modules.inventory.models import Warehouse
from app.modules.logistics.models import LIVE_RELEASE
from app.modules.sales.models import Customer, Order, PricePeriod


LEVEL_RANK = {"TPKD": 1, "GD": 2}


# ---------------- 4.1 Giá ----------------
def active_period(at=None) -> PricePeriod | None:
    at = aware(at) or now()
    return db.session.scalars(
        select(PricePeriod).where(PricePeriod.effective_from <= at).order_by(PricePeriod.effective_from.desc()).limit(1)
    ).first()


def upcoming_period(at=None) -> PricePeriod | None:
    at = aware(at) or now()
    return db.session.scalars(
        select(PricePeriod).where(PricePeriod.effective_from > at).order_by(PricePeriod.effective_from).limit(1)
    ).first()


def discount_for(c: Customer, product_id: str) -> dict:
    """GIA-R2: nguồn chiết khấu theo thứ tự ưu tiên."""
    return {"value": int((c.discount_per_liter or {}).get(product_id, 0)), "source": c.discount_source}


def region_for(c: Customer, location_id: str | None, warehouse_id: str | None = None) -> str:
    loc = c.location(location_id) if location_id else None
    if loc:
        return loc.region
    w = db.session.get(Warehouse, warehouse_id) if warehouse_id else None
    return w.region if w else "V1"


def price_line(product_id: str, region: str, discount: int, qty: int, at=None) -> dict:
    """GIA-R1..R3: dựng dòng giá đầy đủ (giá cơ sở khóa, người dùng chỉ sửa chiết khấu)."""
    p = active_period(at)
    if p is None:
        raise ActionError("Chưa có bảng giá kỳ điều hành đang hiệu lực (GIA-R1)")
    base = (p.base.get(product_id) or {}).get(region)
    if base is None:
        raise ActionError(f"Bảng giá {p.code} chưa có giá cho mặt hàng {product_id} vùng {region}")
    return {"product_id": product_id, "qty": qty, "period_code": p.code, "base_price": base,
            "discount": discount, "price": base - discount}


def doc_amount(lines) -> int:
    return sum(l.qty * l.price for l in lines)


def doc_liters(lines) -> int:
    return sum(l.qty for l in lines)


def below_cost(line, warehouse_id: str | None) -> bool:
    """GIA-R6: giá bán chưa thuế thấp hơn giá vốn bình quân kho xuất."""
    w = db.session.get(Warehouse, warehouse_id) if warehouse_id else None
    if not w:
        return False
    st = w.stock_of(line.product_id)
    p = inventory_rules.product(line.product_id)
    return st is not None and line.price / (1 + p.vat_rate) < st.avg_cost


# ---------------- Tiến độ đơn (3.3) ----------------
def delivered_qty(order: Order, product_id: str, basis: str = "L15") -> int:
    q = 0
    for r in order.releases:
        d = r.delivery
        if not d or d.status != "Đã xác nhận" or not d.readings:
            continue
        for rd in d.readings:
            if rd["productId"] == product_id:
                q += rd["l15"] if basis == "L15" else rd["liters"]
    return q


def released_qty(order: Order, product_id: str) -> int:
    return sum(l.qty for r in order.releases if r.status in LIVE_RELEASE for l in r.lines if l.product_id == product_id)


def invoiced_qty(order: Order, product_id: str) -> int:
    return sum(l.qty for i in order.invoices if i.status in ISSUED_INV for l in i.lines if l.product_id == product_id)


def order_progress(o: Order) -> dict:
    tol = PARAMS["qty_tolerance_pct"] / 100
    ordered = delivered = invoiced = 0
    all_full = True
    for l in o.lines:
        dq = delivered_qty(o, l.product_id, o.billing_basis)
        ordered += l.qty
        delivered += dq
        invoiced += invoiced_qty(o, l.product_id)
        if dq < l.qty * (1 - tol):
            all_full = False
    if delivered == 0:
        delivery = "Chưa giao"
    elif all_full or o.status == "Đóng thiếu":
        delivery = "Đã giao đủ"
    else:
        delivery = "Giao một phần"
    if invoiced == 0:
        invoice = "Chưa xuất"
    elif invoiced >= delivered > 0:
        invoice = "Đã xuất đủ"
    else:
        invoice = "Xuất một phần"
    invs = [i for i in o.invoices if i.status in ISSUED_INV]
    total = sum(i.total for i in invs)
    paid = sum(i.paid for i in invs)
    if any(finance_rules.is_overdue(i) for i in invs):
        payment = "Có quá hạn"
    elif paid == 0:
        payment = "Chưa thu"
    elif paid >= total and invoice == "Đã xuất đủ":
        payment = "Đã thu đủ"
    else:
        payment = "Thu một phần"
    return {"delivery": delivery, "invoice": invoice, "payment": payment, "ordered": ordered,
            "delivered": delivered, "invoiced": invoiced, "total": total, "paid": paid}


# ---------------- 4.4 Ma trận duyệt ----------------
def max_level(violations: list[dict]) -> str | None:
    lv = None
    for v in violations:
        if lv is None or LEVEL_RANK[v["level"]] > LEVEL_RANK[lv]:
            lv = v["level"]
    return lv


def channel_excess(line) -> int:
    """KB-R2 (SPEC-BH-50): phần chiết khấu nhường vượt hoa hồng gốc. 0 với dòng nội bộ."""
    if line.giveaway is None:
        return 0
    return max(0, line.giveaway - (line.commission_rate or 0))


def _discount_violations(lines, warehouse_id: str | None) -> list[dict]:
    vs = []
    lim = PARAMS["discount_limit"]
    # Phần nhường ≤ hoa hồng gốc không tính vào chiết khấu cần duyệt (công ty không mất thêm biên lợi nhuận)
    own = [l.discount - min(l.giveaway or 0, l.commission_rate or 0) for l in lines]
    excess = [l for l in lines if channel_excess(l) > 0]
    if excess:
        top = max(own)
        vs.append({
            "code": "CHANNEL_DISCOUNT", "label": "Chiết khấu vượt hoa hồng (kênh Sales thị trường)",
            "detail": ", ".join(f"{inventory_rules.product(l.product_id).short} vượt {channel_excess(l)} đ/lít"
                                for l in excess) + " – hoa hồng dòng bằng 0 (KB-R2)",
            "level": "TPKD" if top <= lim["TPKD"] else "GD",
        })
    max_ck = max([0, *own])
    if max_ck > lim["NVKD"] and not excess:
        vs.append({
            "code": "DISCOUNT", "label": "Chiết khấu vượt mức NV",
            "detail": f"CK {max_ck} đ/lít > mức NV {lim['NVKD']} đ/lít",
            "level": "TPKD" if max_ck <= lim["TPKD"] else "GD",
        })
    if warehouse_id:
        bad = [l for l in lines if below_cost(l, warehouse_id)]
        if bad:
            vs.append({
                "code": "BELOW_COST", "label": "Giá dưới giá vốn",
                "detail": ", ".join(inventory_rules.product(l.product_id).short for l in bad) + " thấp hơn giá vốn bình quân kho xuất",
                "level": "GD",
            })
    return vs


def _finalize(vs: list[dict], actor_role: str | None, exposure_=None, overdue=None) -> dict:
    """DUY-R1 (một yêu cầu gom mọi lý do), DUY-R3 (TP KD tự lập → lên GĐ)."""
    final_level = max_level(vs)
    escalated_self = False
    if final_level == "TPKD" and actor_role == "TPKD":
        final_level, escalated_self = "GD", True
    return {"violations": vs, "final_level": final_level, "auto": not vs, "escalated_self": escalated_self,
            "exposure": exposure_, "overdue": overdue or []}


def check_quote(q, actor_role: str | None = None) -> dict:
    """BG-R2."""
    return _finalize(_discount_violations(q.lines, q.warehouse_id), actor_role)


def check_order(o: Order, actor_role: str | None = None) -> dict:
    """DH-R1: kiểm tra hạn mức, nợ quá hạn, khóa bán, chiết khấu, giá dưới vốn."""
    c = db.session.get(Customer, o.customer_id)
    vs: list[dict] = []
    ex = finance_rules.exposure(c, exclude_order_id=o.id, extra=doc_amount(o.lines))
    od = finance_rules.overdue_invoices(c.id)
    if c.sales_lock_reason:
        vs.append({"code": "LOCKED", "label": "Khách đang khóa bán", "detail": c.sales_lock_reason, "level": "GD"})
    if not c.prepaid and ex["over"] > 0:
        vs.append({
            "code": "CREDIT", "label": "Vượt hạn mức công nợ",
            "detail": f"Vượt {fmt_num(ex['over'])} ₫ ({fmt_dec(ex['over_pct'])}%)",
            "level": "TPKD" if ex["over_pct"] <= PARAMS["credit_over_tpkd_pct"] else "GD",
        })
    if od:
        max_d = max(finance_rules.overdue_days(i) for i in od)
        vs.append({
            "code": "OVERDUE", "label": "Có nợ quá hạn", "detail": f"{len(od)} HĐ quá hạn, lâu nhất {max_d} ngày",
            "level": "TPKD" if max_d <= PARAMS["overdue_tpkd_days"] else "GD",
        })
    vs.extend(_discount_violations(o.lines, o.suggested_warehouse_id))
    return _finalize(vs, actor_role, ex, od)


def can_approve(role: str, user_id: str, ap) -> bool:
    """DUY-R2 (GĐ duyệt thẳng được), DUY-R3 (người lập không tự duyệt)."""
    if ap.status != "Chờ duyệt" or ap.requested_by == user_id:
        return False
    if role == "GD":
        return True
    return role == "TPKD" and ap.current_level == "TPKD"


def order_sla(o: Order) -> dict | None:
    if o.status == "Chờ duyệt":
        return make_sla("Đơn chờ duyệt", "TP KD / GĐ", o.last_change("Chờ duyệt") or o.date, 30)
    return None
