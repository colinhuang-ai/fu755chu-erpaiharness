"""Bán hàng qua Sales thị trường (SPEC-BH-50 mục 6): báo giá, đơn, xác minh đơn đầu, theo dõi đơn, link giới thiệu."""

from sqlalchemy import select

from app.core.clock import now
from app.core.errors import Forbidden
from app.core.services import ActionError, Actor, get_or_404, log, notify, set_status
from app.extensions import db
from app.modules.dropship import rules as R
from app.modules.dropship.models import CHANNEL, CustomerRegistration, SalesPartner
from app.modules.inventory.models import Product, Warehouse
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import Customer, Order, Quote
from app.modules.sales.services import orders as order_svc
from app.modules.sales.services import quotes as quote_svc


def partner_actor(p: SalesPartner) -> Actor:
    return Actor(p.user_id, "STT")


def ensure_owned(p: SalesPartner, customer_id: str, what: str = "khách hàng") -> CustomerRegistration:
    """KB-R1, BM-R2, AC-15: chỉ khách đang được bảo vệ của mình. Vi phạm → 403 + ghi nhật ký."""
    reg = R.protection_of(customer_id)
    if reg is None or reg.partner_id != p.id:
        log(p, p.status, p.user_id, f"Từ chối truy cập {what} ngoài phạm vi (khách {customer_id})")
        err = Forbidden("Không có quyền: khách không thuộc danh sách bạn đang được bảo vệ")
        err.commit = True  # vẫn lưu nhật ký truy cập trái phép (AC-15)
        raise err
    return reg


def _warehouse_for(c: Customer, location_id: str | None) -> str:
    region = sales_rules.region_for(c, location_id)
    w = db.session.scalars(select(Warehouse).where(Warehouse.region == region).order_by(Warehouse.id)).first() \
        or db.session.scalars(select(Warehouse).order_by(Warehouse.id)).first()
    return w.id


def _items(c: Customer, lines: list[dict]) -> list[dict]:
    """Giá bán = giá cơ sở − chiết khấu chính sách của khách − chiết khấu nhường (KB-R2)."""
    return [{"product_id": l["product_id"], "qty": l["qty"],
             "discount": sales_rules.discount_for(c, l["product_id"])["value"] + int(l.get("giveaway") or 0)}
            for l in lines]


def _stamp(doc, p: SalesPartner, lines: list[dict]) -> None:
    """Mục 6.1: kênh, Sales hưởng hoa hồng (theo đăng ký bảo vệ), người chịu trách nhiệm nội bộ, hoa hồng trên dòng."""
    pol = R.policy_of(p)
    doc.channel, doc.partner_id, doc.internal_owner_id = CHANNEL, p.id, p.manager_id
    for dl, src in zip(doc.lines, lines):
        for k, v in R.line_commission(pol, dl.product_id, src.get("giveaway") or 0).items():
            setattr(dl, k, v)


def _guard(p: SalesPartner, customer_id: str) -> Customer:
    why = R.can_sell(p)
    if why:
        raise ActionError(why)
    ensure_owned(p, customer_id)
    return db.session.get(Customer, customer_id)


def create_quote(p: SalesPartner, data: dict) -> tuple[Quote, dict]:
    """ST-04: lập báo giá rồi gửi duyệt ngay. Nhường ≤ hoa hồng gốc → không cần duyệt (AC-06)."""
    c = _guard(p, data["customer_id"])
    a = partner_actor(p)
    loc = data.get("location_id") or (c.locations[0].id if c.locations else None)
    q = quote_svc.new_quote(a, {
        "customer_id": c.id, "sales_rep_id": p.manager_id or c.sales_rep_id,
        "receive_mode": "Giao tận nơi" if loc else "Tự lấy tại kho", "location_id": loc,
        "warehouse_id": _warehouse_for(c, loc), "note": data.get("note"), "lines": _items(c, data["lines"]),
    })
    _stamp(q, p, data["lines"])
    db.session.flush()
    return q, quote_svc.submit_quote(a, q)


def create_order(p: SalesPartner, data: dict) -> tuple[Order, dict]:
    """ST-04: lên đơn và gửi. Đơn đầu của khách mới → Chờ xác minh (KB-R4, AC-08)."""
    c = _guard(p, data["customer_id"])
    a = partner_actor(p)
    loc = data.get("location_id") or (c.locations[0].id if c.locations else None)
    o = order_svc.new_order(a, {
        "customer_id": c.id, "sales_rep_id": p.manager_id or c.sales_rep_id, "delivery_date": data["delivery_date"],
        "delivery_window": data.get("delivery_window") or "08:00–11:00",
        "receive_mode": "Giao tận nơi" if loc else "Tự lấy tại kho", "location_id": loc,
        "suggested_warehouse_id": _warehouse_for(c, loc), "note_for_dispatch": data.get("note"),
        "lines": _items(c, data["lines"]),
    })
    _stamp(o, p, data["lines"])
    db.session.flush()
    return o, order_svc.submit_order(a, o)


def hold_for_verification(a: Actor, o: Order) -> bool:
    """KB-R4: đơn đầu tiên của khách mới vào Chờ xác minh trước khi kiểm tra hạn mức."""
    reg = R.protection_of(o.customer_id)
    if reg is None or reg.verified_at:
        return False
    set_status(o, "Chờ xác minh", a.id, "Đơn đầu của khách mới kênh Sales thị trường – quản lý kênh xác minh (KB-R4)")
    notify([o.internal_owner_id or "QLK"], "Đơn đầu cần xác minh khách", f"{o.no} · {reg.name}", "/channel/verifications",
           "warn")
    return True


def verify_order(a: Actor, o: Order, checks: dict) -> dict:
    """ST-12: gọi xác nhận qua số tra độc lập, hoàn thiện hồ sơ, kiểm tra giấy chứng nhận đủ điều kiện → đi tiếp bước 2."""
    if o.status != "Chờ xác minh":
        raise ActionError(f"Đơn đang {o.status}, không ở Chờ xác minh")
    reg = R.protection_of(o.customer_id)
    if reg is None:
        raise ActionError("Khách không còn được bảo vệ cho Sales nào")
    c = db.session.get(Customer, o.customer_id)
    missing = [label for k, label in (("called", "Gọi xác nhận với khách qua số tra cứu độc lập"),
                                      ("profile", "Hoàn thiện hồ sơ khách (BR-BH-30)")) if not checks.get(k)]
    if c.type in ("Cửa hàng xăng dầu", "Đại lý", "Thương nhân") and not checks.get("license"):
        missing.append("Giấy chứng nhận đủ điều kiện kinh doanh xăng dầu")
    if not checks.get("passed", True):
        reason = checks.get("note") or "Xác minh không đạt"
        set_status(o, "Bị trả lại", a.id, f"Xác minh không đạt: {reason}")
        reg.verification = {**checks, "by": a.id, "at": now().isoformat(), "result": "Không đạt"}
        notify([o.created_by], "Đơn đầu không qua xác minh", f"{o.no}: {reason}", f"/orders/{o.id}", "danger")
        return {"auto": False, "violations": [], "final_level": None, "escalated_self": False, "exposure": None,
                "overdue": []}
    if missing:
        raise ActionError("Chưa hoàn tất danh mục xác minh", missing)
    reg.verified_at = now()
    reg.verification = {**checks, "by": a.id, "at": reg.verified_at.isoformat(), "result": "Đạt"}
    log(o, o.status, a.id, "Đã xác minh khách: " + (checks.get("note") or "đạt"))
    return order_svc.submit_order(Actor(o.created_by, "STT"), o, allowed=("Chờ xác minh",))


# ---------------- Theo dõi đơn (KB-R8) ----------------
RELEASE_STEP = {"Mới": "Đã lên lệnh", "Đã gán xe": "Đã lên lệnh", "Tài xế đã nhận": "Đã lên lệnh",
                "Đang xuất": "Đang xuất kho", "Đã xuất kho": "Đã xuất kho", "Đang giao": "Đang giao",
                "Đã giao": "Đã giao", "Tạm giữ – công nợ": "Tạm giữ", "Đã hủy": "Đã hủy"}


def order_tracking(o: Order) -> dict:
    """Dòng thời gian rút gọn: duyệt, xuất kho, đang giao, đã giao, hóa đơn, thanh toán. Không có tài xế, biển số, kho."""
    events = [{"at": h.at, "label": f"Đơn: {h.to_status}", "note": h.note} for h in o.history]
    shipments = []
    for r in o.releases:
        d = r.delivery
        shipments.append({
            "no": r.no, "status": RELEASE_STEP.get(r.status, r.status), "planned": r.planned_out,
            "exported_at": r.exported_at, "liters": sum(l.qty for l in r.lines),
            "delivery_no": d.no if d else None, "delivery_status": d.status if d else None,
            "delivered_at": d.finished_at if d else None,
        })
        if r.exported_at:
            events.append({"at": r.exported_at, "label": "Xe đã xuất kho", "note": r.no})
        if d and d.finished_at:
            events.append({"at": d.finished_at, "label": f"Phiếu giao nhận {d.status}", "note": d.no})
    invoices = []
    for i in o.invoices:
        if i.number:
            invoices.append({"number": i.number, "date": i.date, "due_date": i.due_date, "total": i.total,
                             "paid": i.paid, "status": i.status, "overdue_days": i.overdue_days})
            events.append({"at": i.date, "label": f"Hóa đơn {i.number}", "note": f"hạn {i.due_date:%d/%m/%Y}"})
    events.sort(key=lambda e: e["at"])
    return {"events": events, "shipments": shipments, "invoices": invoices, "progress": o.progress}


# ---------------- Giá, tình trạng hàng (mục 12.1) ----------------
def availability(region: str) -> dict[str, str]:
    """Chỉ 'Sẵn hàng / Hạn chế / Tạm hết' theo mặt hàng và vùng – không lộ tồn chi tiết."""
    out = {}
    whs = db.session.scalars(select(Warehouse).where(Warehouse.region == region)).all() \
        or db.session.scalars(select(Warehouse)).all()
    for pr in db.session.scalars(select(Product)):
        st = sum((w.stock_of(pr.id).stock_l15 if w.stock_of(pr.id) else 0) for w in whs)
        out[pr.id] = "Sẵn hàng" if st > 200_000 else "Hạn chế" if st > 50_000 else "Tạm hết"
    return out


def pricing_for(p: SalesPartner, customer_id: str, location_id: str | None) -> dict:
    """Giá cơ sở hiện hành, chiết khấu của khách, hoa hồng gốc → app tính hoa hồng còn lại khi kéo thanh trượt."""
    c = _guard(p, customer_id)
    pol = R.policy_of(p)
    region = sales_rules.region_for(c, location_id)
    period = sales_rules.active_period()
    av = availability(region)
    items = []
    for pr in db.session.scalars(select(Product).order_by(Product.id)):
        base = ((period.base if period else {}).get(pr.id) or {}).get(region)
        if base is None:
            continue
        rate = int((pol.rates or {}).get(pr.id, 0)) if pol else 0
        cd = sales_rules.discount_for(c, pr.id)["value"]
        items.append({"product_id": pr.id, "name": pr.short, "unit": pr.unit, "vat_rate": pr.vat_rate, "base_price": base,
                      "customer_discount": cd, "commission_rate": rate, "availability": av.get(pr.id),
                      "floor_price": base - cd - rate if pol and pol.method == "B" else None})
    return {"period_code": period.code if period else None, "region": region,
            "method": pol.method if pol else "A", "share_pct": pol.share_pct if pol else 0,
            "policy_code": pol.code if pol else None, "products": items}


# ---------------- Link giới thiệu (KB-R10, KB-R11) ----------------
def partner_by_ref(code: str) -> SalesPartner:
    p = db.session.scalars(select(SalesPartner).where(SalesPartner.referral_code == code.upper())).first()
    if p is None or p.status != "Hoạt động":
        raise ActionError("Link giới thiệu không còn hiệu lực")
    return p


def referral_request(code: str, data: dict) -> dict:
    """KB-R11: tạo đăng ký khách cho Sales, kiểm tra trùng như BV-R1. Trùng → chuyển người đang phụ trách."""
    from app.modules.dropship.services.registrations import register

    p = partner_by_ref(code)
    demand = {"productId": data.get("product_id"), "litersPerMonth": data.get("liters") or 0,
              "currentSupplier": data.get("current_supplier") or "", "fromReferral": True}
    r = register(Actor("public", "PUBLIC"), p, {
        "tax_code": data["tax_code"], "name": data["name"], "customer_type": data.get("customer_type"),
        "contact": {"name": data.get("contact_name", ""), "title": "", "phone": data["phone"]},
        "location": {"address": data.get("address", ""), "region": data.get("region") or "V1"}, "demand": demand,
    }, source="Link giới thiệu")
    if r.status == "Bị chặn trùng":
        prot = R.registration_check(p, r.tax_code, exclude_id=r.id)
        cust = prot["customer"]
        owner = None
        other = db.session.scalars(select(CustomerRegistration).where(
            CustomerRegistration.tax_code == r.tax_code, CustomerRegistration.id != r.id,
            CustomerRegistration.status.in_(("Bảo vệ – chờ đơn đầu", "Bảo vệ – đã có đơn")))).first()
        if other:
            owner = db.session.get(SalesPartner, other.partner_id).user_id
        elif cust:
            owner = cust.sales_rep_id
        if owner:
            notify([owner], "Yêu cầu báo giá chuyển từ link giới thiệu",
                   f"{r.name} · {data.get('liters') or 0} lít/tháng · SĐT {data['phone']}", "/", "info")
    else:
        notify([p.user_id], "Có yêu cầu báo giá qua link giới thiệu",
               f"{r.name} · {data.get('liters') or 0} lít/tháng – báo giá nháp được tạo khi đăng ký khách được duyệt",
               "/customers", "success")
    return {"ok": True, "message": "Cảm ơn quý khách. Bộ phận kinh doanh sẽ liên hệ trong giờ làm việc."}


def draft_quote_from_referral(r: CustomerRegistration) -> Quote | None:
    """KB-R11: yêu cầu qua link được duyệt đăng ký → báo giá nháp theo nhu cầu khách nhập, Sales làm tiếp."""
    d = r.demand or {}
    if not d.get("fromReferral") or not d.get("productId") or not r.customer_id:
        return None
    p = db.session.get(SalesPartner, r.partner_id)
    c = db.session.get(Customer, r.customer_id)
    loc = c.locations[0].id if c.locations else None
    lines = [{"product_id": d["productId"], "qty": int(d.get("litersPerMonth") or 1000) or 1000, "giveaway": 0}]
    q = quote_svc.new_quote(partner_actor(p), {
        "customer_id": c.id, "sales_rep_id": p.manager_id or c.sales_rep_id, "receive_mode": "Giao tận nơi" if loc else
        "Tự lấy tại kho", "location_id": loc, "warehouse_id": _warehouse_for(c, loc),
        "note": "Tạo từ yêu cầu qua link giới thiệu", "lines": _items(c, lines),
    })
    _stamp(q, p, lines)
    notify([p.user_id], "Báo giá nháp từ link giới thiệu", f"{q.no} · {c.short} – kiểm tra và gửi khách", "/quotes", "info")
    return q


def get_doc(p: SalesPartner, model, doc_id: str, what: str):
    """BM-R3: khách hết bảo vệ thì chứng từ của khách biến mất khỏi app."""
    doc = get_or_404(model, doc_id, what)
    ensure_owned(p, doc.customer_id, f"{what} {getattr(doc, 'no', doc_id)}")
    return doc
