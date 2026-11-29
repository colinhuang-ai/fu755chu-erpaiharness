"""Quy tắc nghiệp vụ thuần – port từ prototype/shared/src/rules.ts. Mã quy tắc tham chiếu SPEC-BH-10."""

import math
import re
import unicodedata
from datetime import timedelta

from sqlalchemy import func, select

from ..extensions import db
from ..models import (
    Customer,
    Driver,
    Invoice,
    Order,
    PricePeriod,
    Product,
    ReleaseLine,
    ReleaseOrder,
    Trip,
    Vehicle,
    Warehouse,
    WarehouseStock,
)
from .clock import add_days, aware, calendar_days, days_between, fmt_date, fmt_dec, fmt_num, jround, minutes_between, now
from .core import ActionError
from .params import PARAMS

LIVE_RELEASE = ("Mới", "Tạm giữ – công nợ", "Đã gán xe", "Tài xế đã nhận", "Đang xuất", "Đã xuất kho", "Đang giao", "Đã giao")
RESERVING = ("Mới", "Tạm giữ – công nợ", "Đã gán xe", "Tài xế đã nhận", "Đang xuất")
ISSUED_INV = ("Đã cấp mã", "Đã gửi khách", "Đã điều chỉnh")
LEVEL_RANK = {"TPKD": 1, "GD": 2}


def product(pid: str) -> Product:
    return db.session.get(Product, pid)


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
    p = product(line.product_id)
    return st is not None and line.price / (1 + p.vat_rate) < st.avg_cost


# ---------------- 4.2 VCF / L15 (ASTM D1250 bảng 54B, xấp xỉ) ----------------
def vcf(group: str, temp_c: float, density15: float) -> float:
    k0, k1 = (346.4228, 0.4388) if group == "gasoline" else (186.9696, 0.4862)
    alpha = k0 / (density15 * density15) + k1 / density15
    dt = temp_c - 15
    return jround(math.exp(-alpha * dt * (1 + 0.8 * alpha * dt)) * 10000) / 10000


def to_l15(liters: float, v: float) -> int:
    return jround(liters * v)


def reading_with_l15(product_id: str, liters: float, temp_c: float, density15: float) -> dict:
    p = product(product_id)
    if p is None:
        raise ActionError(f"Không có mặt hàng {product_id}")
    v = vcf(p.group, temp_c, density15)
    return {"vcf": v, "l15": to_l15(liters, v)}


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
    if any(is_overdue(i) for i in invs):
        payment = "Có quá hạn"
    elif paid == 0:
        payment = "Chưa thu"
    elif paid >= total and invoice == "Đã xuất đủ":
        payment = "Đã thu đủ"
    else:
        payment = "Thu một phần"
    return {"delivery": delivery, "invoice": invoice, "payment": payment, "ordered": ordered,
            "delivered": delivered, "invoiced": invoiced, "total": total, "paid": paid}


# ---------------- 4.3 Hạn mức, nợ quá hạn ----------------
def inv_balance(i: Invoice) -> int:
    return i.total - i.paid


def is_overdue(i: Invoice, at=None) -> bool:
    if i.status not in ISSUED_INV:
        return False
    at = aware(at) or now()
    return add_days(i.due_date, PARAMS["grace_days"]) < at and inv_balance(i) > PARAMS["overdue_ignore_amount"]


def overdue_days(i: Invoice, at=None) -> int:
    return max(0, calendar_days(i.due_date, aware(at) or now()))


def open_invoices(customer_id: str) -> list[Invoice]:
    return list(db.session.scalars(
        select(Invoice)
        .where(Invoice.customer_id == customer_id, Invoice.status.in_(ISSUED_INV), Invoice.total - Invoice.paid > 0)
        .order_by(Invoice.due_date)
    ))


def overdue_invoices(customer_id: str, at=None) -> list[Invoice]:
    return [i for i in open_invoices(customer_id) if is_overdue(i, at)]


def _undelivered_value(o: Order) -> int:
    return sum(max(0, l.qty - delivered_qty(o, l.product_id, o.billing_basis)) * l.price for l in o.lines)


def _delivered_not_invoiced_value(o: Order) -> int:
    return sum(
        max(0, delivered_qty(o, l.product_id, o.billing_basis) - invoiced_qty(o, l.product_id)) * l.price
        for l in o.lines
    )


def exposure(c: Customer, exclude_order_id: str | None = None, extra: int = 0) -> dict:
    """Dư nợ dự kiến (4.3). `extra` = giá trị đơn đang xét chưa có trong dữ liệu."""
    receivable = sum(inv_balance(i) for i in open_invoices(c.id))
    dni = au = pending = 0
    for o in db.session.scalars(select(Order).where(Order.customer_id == c.id)):
        if o.id == exclude_order_id:
            continue
        if o.status in ("Đã duyệt", "Đang thực hiện", "Tạm giữ", "Đã giao đủ", "Đóng thiếu"):
            dni += _delivered_not_invoiced_value(o)
            if o.status in ("Đã duyệt", "Đang thực hiện", "Tạm giữ"):
                au += _undelivered_value(o)
        elif o.status == "Chờ duyệt":
            pending += doc_amount(o.lines)
    pending += extra
    projected = receivable + dni + au + pending - c.prepaid_balance
    over = max(0, projected - c.credit_limit)
    return {
        "limit": c.credit_limit, "receivable": receivable, "delivered_not_invoiced": dni,
        "approved_undelivered": au, "pending": pending, "prepaid": c.prepaid_balance, "projected": projected,
        "available": c.credit_limit - projected, "over": over,
        "over_pct": (over / c.credit_limit * 100) if c.credit_limit else 0,
    }


# ---------------- 4.4 Ma trận duyệt ----------------
def max_level(violations: list[dict]) -> str | None:
    lv = None
    for v in violations:
        if lv is None or LEVEL_RANK[v["level"]] > LEVEL_RANK[lv]:
            lv = v["level"]
    return lv


def _discount_violations(lines, warehouse_id: str | None) -> list[dict]:
    vs = []
    lim = PARAMS["discount_limit"]
    max_ck = max([0, *(l.discount for l in lines)])
    if max_ck > lim["NVKD"]:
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
                "detail": ", ".join(product(l.product_id).short for l in bad) + " thấp hơn giá vốn bình quân kho xuất",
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
    ex = exposure(c, exclude_order_id=o.id, extra=doc_amount(o.lines))
    od = overdue_invoices(c.id)
    if c.sales_lock_reason:
        vs.append({"code": "LOCKED", "label": "Khách đang khóa bán", "detail": c.sales_lock_reason, "level": "GD"})
    if not c.prepaid and ex["over"] > 0:
        vs.append({
            "code": "CREDIT", "label": "Vượt hạn mức công nợ",
            "detail": f"Vượt {fmt_num(ex['over'])} ₫ ({fmt_dec(ex['over_pct'])}%)",
            "level": "TPKD" if ex["over_pct"] <= PARAMS["credit_over_tpkd_pct"] else "GD",
        })
    if od:
        max_d = max(overdue_days(i) for i in od)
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


# ---------------- 7. Lệnh xuất kho, gán chuyến ----------------
def available_stock(warehouse_id: str, product_id: str, exclude_release_id: str | None = None) -> int:
    """LX-R1: tồn khả dụng = tồn sổ sách L15 − đã giữ cho LXK chưa xuất."""
    st = db.session.get(WarehouseStock, (warehouse_id, product_id))
    q = (select(func.coalesce(func.sum(ReleaseLine.qty), 0))
         .join(ReleaseOrder, ReleaseLine.release_id == ReleaseOrder.id)
         .where(ReleaseOrder.warehouse_id == warehouse_id, ReleaseOrder.status.in_(RESERVING),
                ReleaseLine.product_id == product_id))
    if exclude_release_id:
        q = q.where(ReleaseOrder.id != exclude_release_id)
    return (st.stock_l15 if st else 0) - int(db.session.scalar(q) or 0)


def _expired(expires, at) -> bool:
    return aware(expires) < at


def vehicle_issues(v: Vehicle, at=None, exclude_trip_id: str | None = None) -> list[dict]:
    """LX-R3: giấy tờ xe (đăng kiểm, kiểm định bồn, GP hàng nguy hiểm), xe đang bận."""
    at = aware(at) or now()
    out = []
    for d in v.docs or []:
        if _expired(d["expires"], at):
            out.append({"level": "block", "text": f"{d['name']} hết hạn {fmt_date(d['expires'])}"})
        elif days_between(at, aware(d["expires"])) <= 15:
            out.append({"level": "warn", "text": f"{d['name']} hết hạn {fmt_date(d['expires'])}"})
    busy = db.session.scalars(select(Trip).where(
        Trip.vehicle_id == v.id, Trip.status == "Đang chạy", Trip.id != (exclude_trip_id or ""))).first()
    if busy:
        out.append({"level": "block", "text": f"Xe đang ở chuyến {busy.no} chưa kết thúc"})
    return out


def driver_issues(d: Driver, at=None, exclude_trip_id: str | None = None) -> list[dict]:
    """LX-R4: chứng chỉ bắt buộc còn hạn, đang trong ca – chặn cứng, không ai được bỏ qua."""
    at = aware(at) or now()
    out = []
    for c in d.certs or []:
        if _expired(c["expires"], at):
            out.append({"level": "block", "text": f"{c['name']} hết hạn {fmt_date(c['expires'])}"})
        elif days_between(at, aware(c["expires"])) <= 30:
            out.append({"level": "warn", "text": f"{c['name']} hết hạn {fmt_date(c['expires'])}"})
    if not d.on_shift:
        out.append({"level": "block", "text": "Không trong ca làm việc"})
    busy = db.session.scalars(select(Trip).where(
        Trip.driver_id == d.id, Trip.status == "Đang chạy", Trip.id != (exclude_trip_id or ""))).first()
    if busy:
        out.append({"level": "warn", "text": f"Đang chạy chuyến {busy.no}"})
    return out


def compartment_issues(v: Vehicle, assignments: dict[int, list[dict]]) -> list[dict]:
    """LX-R3: không vượt dung tích ngăn, không trộn hai mặt hàng trong một ngăn."""
    out = []
    for c in v.compartments or []:
        items = assignments.get(c["no"], [])
        total = sum(x["qty"] for x in items)
        if total > c["capacity"]:
            out.append({"level": "block",
                        "text": f"Ngăn {c['no']}: {fmt_num(total)} L vượt dung tích {fmt_num(c['capacity'])} L"})
        if len({x["product_id"] for x in items}) > 1:
            out.append({"level": "block", "text": f"Ngăn {c['no']}: không được trộn hai mặt hàng"})
    known = {c["no"] for c in v.compartments or []}
    for no in assignments:
        if no not in known:
            out.append({"level": "block", "text": f"Xe {v.plate} không có ngăn {no}"})
    return out


def suggest_compartments(v: Vehicle, lines: list[dict], used: set[int] | None = None) -> dict[str, list[dict]]:
    """LX-R5: gợi ý xếp dòng vào ngăn (dòng lớn trước, ưu tiên ngăn vừa khít nhất)."""
    used = used or set()
    free = sorted([c for c in v.compartments or [] if c["no"] not in used], key=lambda c: -c["capacity"])
    result: dict[str, list[dict]] = {}
    for l in sorted(lines, key=lambda x: -x["qty"]):
        left = l["qty"]
        result[l["key"]] = []
        while left > 0 and free:
            idx = next((i for i, c in enumerate(free) if c["capacity"] >= left), 0)
            c = free.pop(idx)
            q = min(left, c["capacity"])
            result[l["key"]].append({"no": c["no"], "qty": q})
            left -= q
    return result


# ---------------- 8. Hao hụt vận chuyển ----------------
def loss_calc(export_l15: int, deliver_l15: int, norm_pct: float) -> dict:
    loss = export_l15 - deliver_l15
    loss_pct = (loss / export_l15 * 100) if export_l15 else 0
    return {"loss": loss, "loss_pct": loss_pct, "norm_l15": jround(export_l15 * norm_pct / 100), "over": loss_pct > norm_pct}


# ---------------- 9. Hóa đơn ----------------
def invoice_line(p: Product, qty: int, price_incl_vat: int) -> dict:
    """HD-R2: đơn giá chưa GTGT; chênh lệch làm tròn dồn vào tiền thuế."""
    gross = jround(qty * price_incl_vat)
    unit_price = jround(price_incl_vat / (1 + p.vat_rate) * 100) / 100
    amount = jround(qty * unit_price)
    return {"product_id": p.id, "qty": qty, "price_incl_vat": price_incl_vat, "unit_price": unit_price,
            "amount": amount, "vat_rate": p.vat_rate, "vat": gross - amount}


def invoice_total(lines: list[dict]) -> int:
    return sum(l["amount"] + l["vat"] for l in lines)


# ---------------- 10. Tự khớp sao kê ----------------
def norm_text(t: str) -> str:
    t = unicodedata.normalize("NFD", (t or "").upper())
    return "".join(ch for ch in t if not unicodedata.combining(ch)).replace("Đ", "D")


def allocate(customer_id: str, amount: int, prefer_invoice_ids: list[str] | None = None) -> dict:
    """TT-R1: HĐ chỉ định → HĐ có số dư bằng đúng số tiền → FIFO theo ngày đến hạn."""
    prefer_invoice_ids = prefer_invoice_ids or []
    open_ = open_invoices(customer_id)
    allocations: list[dict] = []
    left = amount

    def take(i: Invoice):
        nonlocal left
        if left <= 0:
            return
        already = next((a["amount"] for a in allocations if a["invoice_id"] == i.id), 0)
        q = min(left, inv_balance(i) - already)
        if q <= 0:
            return
        allocations.append({"invoice_id": i.id, "amount": q})
        left -= q

    for iid in prefer_invoice_ids:
        inv = next((i for i in open_ if i.id == iid), None)
        if inv:
            take(inv)
    if not prefer_invoice_ids:
        exact = next((i for i in open_ if inv_balance(i) == amount), None)
        if exact:
            take(exact)
    for i in open_:
        take(i)
    # gộp các phần của cùng một HĐ
    merged: dict[str, int] = {}
    for a in allocations:
        merged[a["invoice_id"]] = merged.get(a["invoice_id"], 0) + a["amount"]
    return {"allocations": [{"invoice_id": k, "amount": v} for k, v in merged.items()], "overpay": max(0, left)}


def match_txn(t) -> dict:
    """Bảng 10.2: dừng ở quy tắc đầu tiên khớp."""
    content = norm_text(t.content)
    # Quy tắc 1: số HĐ (7 chữ số) hoặc số đơn hàng trong nội dung
    numbers = set(re.findall(r"\d{7}", content))
    if numbers:
        inv = db.session.scalars(select(Invoice).where(
            Invoice.number.in_(numbers), Invoice.status.in_(ISSUED_INV)).order_by(Invoice.created_at.desc())).first()
        if inv:
            r = allocate(inv.customer_id, t.amount, [inv.id])
            return {"rule": 1, "customer_id": inv.customer_id, "status": "Tự khớp", **r,
                    "reason": f"Nội dung chứa số HĐ {inv.number}"}
    order_nos = set(re.findall(r"DH-\d{4}-\d{5}", content))
    if order_nos:
        o = db.session.scalars(select(Order).where(Order.no.in_(order_nos))).first()
        if o:
            inv_ids = [i.id for i in sorted(o.invoices, key=lambda i: i.due_date)]
            r = allocate(o.customer_id, t.amount, inv_ids)
            return {"rule": 1, "customer_id": o.customer_id, "status": "Tự khớp",
                    "allocations": r["allocations"] if inv_ids else [],
                    "overpay": r["overpay"] if inv_ids else t.amount, "reason": f"Nội dung chứa số đơn {o.no}"}
    # Quy tắc 2: tài khoản định danh riêng của khách
    if t.to_account:
        va = db.session.scalars(select(Customer).where(Customer.virtual_account == t.to_account)).first()
        if va:
            return {"rule": 2, "customer_id": va.id, "status": "Tự khớp", **allocate(va.id, t.amount),
                    "reason": "Tiền về tài khoản định danh của khách"}
    customers = list(db.session.scalars(select(Customer).order_by(Customer.code)))
    # Quy tắc 3: STK người chuyển đã ghi nhận cho khách
    acc = next((c for c in customers if t.from_account and t.from_account in (c.bank_accounts or [])), None)
    if acc:
        return {"rule": 3, "customer_id": acc.id, "status": "Gợi ý", **allocate(acc.id, t.amount),
                "reason": "STK người chuyển đã ghi nhận cho khách"}
    # Quy tắc 4: MST hoặc mã khách trong nội dung
    tax = next((c for c in customers if (c.tax_code and c.tax_code in content) or (c.code and c.code in content)), None)
    if tax:
        return {"rule": 4, "customer_id": tax.id, "status": "Gợi ý", **allocate(tax.id, t.amount),
                "reason": "Nội dung chứa MST / mã khách"}
    return {"rule": None, "customer_id": None, "status": "Chưa xác định", "allocations": [], "overpay": 0,
            "reason": "Không quy tắc nào khớp"}


# ---------------- 4.5 Thời hạn xử lý ----------------
def _sla(label: str, holder: str, start, minutes: int) -> dict:
    due = aware(start) + timedelta(minutes=minutes)
    left = minutes_between(now(), due)
    return {"label": label, "holder": holder, "due_at": due, "overdue": left < 0,
            "escalated": left < -minutes, "minutes_left": left}


def order_sla(o: Order) -> dict | None:
    if o.status == "Chờ duyệt":
        return _sla("Đơn chờ duyệt", "TP KD / GĐ", o.last_change("Chờ duyệt") or o.date, 30)
    return None


def release_sla(r: ReleaseOrder) -> dict | None:
    if r.status == "Đã gán xe" and r.trip and r.trip.assigned_at:
        return _sla("Tài xế chưa nhận lệnh", "Tài xế", r.trip.assigned_at, 30)
    if r.status == "Mới":
        return _sla("LXK chưa gán xe", "Điều độ", aware(r.planned_out) - timedelta(hours=4), 120)
    return None
