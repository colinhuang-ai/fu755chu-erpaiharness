"""Bước 1 – Báo giá (SPEC-BH-10 mục 5)."""

from datetime import timedelta

from app.core.clock import add_days, aware, end_of_day, now
from app.core.db import new_id
from app.core.services import ActionError, Actor, get_or_404, log_created, next_no, set_status
from app.extensions import db
from app.modules.inventory import rules as inventory_rules
from app.modules.inventory.models import Warehouse
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import Customer, Order, Quote, QuoteLine
from app.modules.sales.services.approval_requests import close_approvals_of, create_approval


OPEN_STATUSES = ("Nháp", "Chờ duyệt", "Đã duyệt", "Đã gửi", "Đã chốt")


def payment_term_of(c: Customer) -> str:
    return "Trả trước" if c.prepaid else f"Trả chậm {c.payment_term_days} ngày"


def default_valid_until():
    """Trước giờ hiệu lực kỳ giá kế tiếp (nếu đã biết) hoặc cuối ngày + 2 ngày."""
    up = sales_rules.upcoming_period()
    if up:
        return aware(up.effective_from) - timedelta(minutes=1)
    return end_of_day(add_days(now(), 2))


def priced_lines(model, c: Customer, location_id, warehouse_id, items: list[dict], prefix: str):
    """BG-R1: giá tự điền theo 4.1; người dùng chỉ sửa chiết khấu và số lượng."""
    if not items:
        raise ActionError("Chưa có dòng hàng")
    region = sales_rules.region_for(c, location_id, warehouse_id)
    out = []
    for i, it in enumerate(items):
        if inventory_rules.product(it["product_id"]) is None:
            raise ActionError(f"Không có mặt hàng {it['product_id']}")
        discount = it.get("discount")
        if discount is None:
            discount = sales_rules.discount_for(c, it["product_id"])["value"]
        pl = sales_rules.price_line(it["product_id"], region, discount, it["qty"])
        out.append(model(id=new_id(prefix), position=i, **pl))
    return out


def _validate_place(c: Customer, receive_mode: str, location_id, warehouse_id):
    if receive_mode == "Giao tận nơi" and not c.location(location_id):
        raise ActionError("Giao tận nơi: chọn địa điểm giao thuộc khách hàng")
    if warehouse_id and db.session.get(Warehouse, warehouse_id) is None:
        raise ActionError(f"Không có kho {warehouse_id}")


def new_quote(a: Actor, data: dict) -> Quote:
    c = get_or_404(Customer, data["customer_id"], "khách hàng")
    _validate_place(c, data["receive_mode"], data.get("location_id"), data["warehouse_id"])
    q = Quote(
        id=new_id("q"), no=next_no("BG"), customer_id=c.id, prospect=data.get("prospect"),
        sales_rep_id=data.get("sales_rep_id") or c.sales_rep_id, created_by=a.id, date=now(),
        valid_until=data.get("valid_until") or default_valid_until(), receive_mode=data["receive_mode"],
        location_id=data.get("location_id"), warehouse_id=data["warehouse_id"],
        payment_term=data.get("payment_term") or payment_term_of(c), note=data.get("note"), status="Nháp",
    )
    q.lines = priced_lines(QuoteLine, c, q.location_id, q.warehouse_id, data["lines"], "ql")
    db.session.add(q)
    log_created(q, a.id)
    return q


def update_quote(a: Actor, q: Quote, data: dict) -> Quote:
    """Chỉ sửa tự do khi Nháp (NK-R2: khóa sửa từ Đã gửi; Chờ duyệt/Đã duyệt phải trả về Nháp)."""
    if q.status != "Nháp":
        raise ActionError(f"Báo giá đang {q.status}, chỉ sửa được khi Nháp")
    c = db.session.get(Customer, q.customer_id)
    for f in ("valid_until", "receive_mode", "location_id", "warehouse_id", "payment_term", "note", "prospect", "sales_rep_id"):
        if f in data:
            setattr(q, f, data[f])
    _validate_place(c, q.receive_mode, q.location_id, q.warehouse_id)
    if "lines" in data:
        q.lines = priced_lines(QuoteLine, c, q.location_id, q.warehouse_id, data["lines"], "ql")
    return q


def submit_quote(a: Actor, q: Quote) -> dict:
    """BG-R2: Nháp → Chờ duyệt | Đã duyệt."""
    if q.status != "Nháp":
        raise ActionError("Chỉ gửi duyệt / hoàn tất được báo giá Nháp")
    r = sales_rules.check_quote(q, a.role)
    if r["auto"]:
        set_status(q, "Đã duyệt", a.id, "Không có lý do cần duyệt")
    else:
        set_status(q, "Chờ duyệt", a.id, "; ".join(v["label"] for v in r["violations"]))
        create_approval(a, "Báo giá", q.id, q.no, q.customer_id, r["violations"], r["final_level"], r["escalated_self"])
    return r


def send_quote(a: Actor, q: Quote, via: str) -> None:
    """BG-R4: gửi PDF qua Zalo/Email, lưu thời điểm và kênh."""
    if q.status != "Đã duyệt":
        raise ActionError("Báo giá chưa được duyệt, chưa gửi khách được (BG-R2)")
    q.sent_via, q.sent_at = via, now()
    set_status(q, "Đã gửi", a.id, f"Gửi qua {via}")


def quote_won(a: Actor, q: Quote):
    """BG-R5: khách chốt → tạo đơn nháp kế thừa dòng và giá; tạo thêm đơn được đến khi hết số lượng báo giá."""
    from app.modules.sales.services.orders import new_order_from_quote

    c = db.session.get(Customer, q.customer_id)
    if c.is_prospect:
        raise ActionError("Khách tiềm năng chưa hoàn thiện hồ sơ (MST, địa chỉ xuất HĐ) – chưa tạo đơn được (BR-BH-30)")
    if q.status == "Hết hiệu lực":
        raise ActionError('Báo giá đã hết hiệu lực. Dùng "Sao chép thành báo giá mới" để lấy giá mới (BG-R3)')
    if q.status not in ("Đã gửi", "Đã chốt"):
        raise ActionError(f"Báo giá đang {q.status}, chỉ ghi nhận khách chốt khi Đã gửi")
    if aware(q.valid_until) < now():
        raise ActionError("Báo giá đã quá hạn hiệu lực")
    # số lượng còn lại của báo giá (Q11) – trừ các đơn chưa hủy

    used: dict[str, int] = {}
    for o in db.session.scalars(db.select(Order).where(Order.quote_id == q.id, Order.status != "Đã hủy")):
        for l in o.lines:
            used[l.product_id] = used.get(l.product_id, 0) + l.qty
    lines = []
    for l in q.lines:
        left = l.qty - used.get(l.product_id, 0)
        if left > 0:
            lines.append((l, left))
    if not lines:
        raise ActionError("Đã dùng hết số lượng báo giá")
    o = new_order_from_quote(a, q, c, lines)
    if q.status != "Đã chốt":
        set_status(q, "Đã chốt", a.id, f"Tạo đơn {o.no}")
    return o


def quote_rejected(a: Actor, q: Quote, reason: str) -> None:
    """BG-R6: bắt buộc lý do để báo cáo tỷ lệ chốt."""
    if q.status != "Đã gửi":
        raise ActionError("Chỉ ghi nhận khách từ chối với báo giá Đã gửi")
    if not reason:
        raise ActionError("Bắt buộc chọn lý do khách từ chối (BG-R6)")
    q.reject_reason = reason
    set_status(q, "Khách từ chối", a.id, reason)


def cancel_quote(a: Actor, q: Quote) -> None:
    if q.status not in ("Nháp", "Chờ duyệt", "Đã duyệt"):
        raise ActionError("Chỉ hủy được báo giá chưa gửi khách")
    set_status(q, "Đã hủy", a.id)
    close_approvals_of(q.id)


def copy_quote(a: Actor, q: Quote) -> Quote:
    """Sao chép thành báo giá mới với giá kỳ hiện hành (BG-R3)."""
    return new_quote(a, {
        "customer_id": q.customer_id, "sales_rep_id": q.sales_rep_id, "receive_mode": q.receive_mode,
        "location_id": q.location_id, "warehouse_id": q.warehouse_id, "payment_term": q.payment_term,
        "note": q.note, "prospect": q.prospect,
        "lines": [{"product_id": l.product_id, "qty": l.qty, "discount": l.discount} for l in q.lines],
    })


def expire_quotes() -> list[str]:
    """BG-R3: hết hiệu lực khi đến 'hiệu lực đến'."""
    out = []
    t = now()
    for q in db.session.scalars(db.select(Quote).where(Quote.status.in_(OPEN_STATUSES))):
        if aware(q.valid_until) < t:
            set_status(q, "Hết hiệu lực", "system", "Quá hạn hiệu lực (BG-R3)")
            close_approvals_of(q.id)
            out.append(q.no)
    return out
