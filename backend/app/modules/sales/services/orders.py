"""Bước 2 – Đơn hàng (SPEC-BH-10 mục 6)."""

from datetime import timedelta

from app.core.clock import add_days, aware, now
from app.core.db import new_id
from app.core.services import ActionError, Actor, get_or_404, log, log_created, next_no, notify, set_status
from app.extensions import db
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import Customer, Order, OrderLine, Quote
from app.modules.sales.services.approval_requests import close_approvals_of, create_approval
from app.modules.sales.services.quotes import payment_term_of, priced_lines


EDITABLE = ("Nháp", "Bị trả lại")


RUNNING_RELEASE = ("Mới", "Tạm giữ – công nợ", "Đã gán xe", "Tài xế đã nhận", "Đang xuất", "Đã xuất kho", "Đang giao")


def _check_place(c: Customer, receive_mode: str, location_id):
    if receive_mode == "Giao tận nơi" and not c.location(location_id):
        raise ActionError("Giao tận nơi: chọn địa điểm giao thuộc khách hàng")


def new_order(a: Actor, data: dict) -> Order:
    c = get_or_404(Customer, data["customer_id"], "khách hàng")
    if c.is_prospect:
        raise ActionError("Khách tiềm năng chưa hoàn thiện hồ sơ (MST, địa chỉ xuất HĐ) – chưa tạo đơn được")
    _check_place(c, data["receive_mode"], data.get("location_id"))
    if aware(data["delivery_date"]) < now() - timedelta(minutes=1):
        raise ActionError("Ngày giờ giao yêu cầu không được trước thời điểm hiện tại")
    o = Order(
        id=new_id("o"), no=next_no("DH"), customer_id=c.id, contract_id=c.contract_id,
        sales_rep_id=data.get("sales_rep_id") or c.sales_rep_id, created_by=a.id, date=now(),
        delivery_date=data["delivery_date"], delivery_window=data.get("delivery_window") or "",
        receive_mode=data["receive_mode"], location_id=data.get("location_id"),
        suggested_warehouse_id=data.get("suggested_warehouse_id"), payment_term=payment_term_of(c),
        pricing_basis=c.pricing_basis, billing_basis=c.billing_basis,
        note_for_dispatch=data.get("note_for_dispatch"), status="Nháp",
    )
    o.lines = priced_lines(OrderLine, c, o.location_id, o.suggested_warehouse_id, data["lines"], "ol")
    db.session.add(o)
    log_created(o, a.id)
    return o


def new_order_from_quote(a: Actor, q: Quote, c: Customer, lines: list[tuple]) -> Order:
    """BG-R5: kế thừa toàn bộ dòng và giá của báo giá."""
    o = Order(
        id=new_id("o"), no=next_no("DH"), customer_id=c.id, quote_id=q.id, contract_id=c.contract_id,
        sales_rep_id=q.sales_rep_id, created_by=a.id, date=now(), delivery_date=add_days(now(), 1),
        delivery_window="08:00–11:00", receive_mode=q.receive_mode, location_id=q.location_id,
        suggested_warehouse_id=q.warehouse_id, payment_term=q.payment_term, pricing_basis=c.pricing_basis,
        billing_basis=c.billing_basis, status="Nháp",
        channel=q.channel, partner_id=q.partner_id, internal_owner_id=q.internal_owner_id,
    )
    o.lines = [
        OrderLine(id=new_id("ol"), position=i, product_id=l.product_id, qty=qty, period_code=l.period_code,
                  base_price=l.base_price, discount=l.discount, price=l.price, commission_rate=l.commission_rate,
                  giveaway=l.giveaway, commission_unit=l.commission_unit, policy_code=l.policy_code)
        for i, (l, qty) in enumerate(lines)
    ]
    db.session.add(o)
    log_created(o, a.id, f"Tạo từ báo giá {q.no}")
    return o


def repeat_last_order(a: Actor, customer_id: str) -> Order:
    """DH-R8: nút 'Lặp lại đơn gần nhất' – giá theo kỳ hiện hành."""
    last = db.session.scalars(db.select(Order).where(Order.customer_id == customer_id, Order.status != "Đã hủy")
                              .order_by(Order.date.desc()).limit(1)).first()
    if last is None:
        raise ActionError("Khách chưa có đơn nào để lặp lại")
    return new_order(a, {
        "customer_id": customer_id, "delivery_date": add_days(now(), 1), "delivery_window": last.delivery_window,
        "receive_mode": last.receive_mode, "location_id": last.location_id,
        "suggested_warehouse_id": last.suggested_warehouse_id, "note_for_dispatch": last.note_for_dispatch,
        "lines": [{"product_id": l.product_id, "qty": l.qty, "discount": l.discount} for l in last.lines],
    })


def update_order(a: Actor, o: Order, data: dict) -> dict | None:
    """Sửa đơn. Nháp/Bị trả lại: sửa tự do. Sau duyệt theo DH-R3."""
    c = db.session.get(Customer, o.customer_id)
    if o.status in EDITABLE:
        for f in ("delivery_date", "delivery_window", "receive_mode", "location_id", "suggested_warehouse_id",
                  "note_for_dispatch", "sales_rep_id"):
            if f in data:
                setattr(o, f, data[f])
        _check_place(c, o.receive_mode, o.location_id)
        if "lines" in data:
            o.lines = priced_lines(OrderLine, c, o.location_id, o.suggested_warehouse_id, data["lines"], "ol")
        return None
    if o.status not in ("Đã duyệt", "Đang thực hiện"):
        raise ActionError(f"Đơn đang {o.status}, không sửa được (NK-R2)")
    # DH-R3: giảm số lượng / đổi ngày giao / ghi chú → không duyệt lại; tăng SL, đổi CK → kiểm tra lại như DH-R1
    for f in ("delivery_date", "delivery_window", "note_for_dispatch"):
        if f in data:
            setattr(o, f, data[f])
    if any(k in data for k in ("receive_mode", "location_id", "customer_id")):
        raise ActionError("Đơn đã duyệt: không đổi hình thức nhận, địa điểm hoặc khách – hủy và lập đơn mới")
    recheck = False
    changes = []
    for item in data.get("lines", []):
        line = o.line(item.get("id") or "")
        if line is None:
            raise ActionError("Đơn đã duyệt: chỉ sửa được dòng có sẵn (gửi kèm id dòng)")
        if "qty" in item and item["qty"] != line.qty:
            if item["qty"] < line.released_qty:
                raise ActionError(f"Không giảm thấp hơn số đã lên lệnh ({line.released_qty})")
            recheck |= item["qty"] > line.qty
            changes.append(f"SL {line.qty}→{item['qty']}")
            line.qty = item["qty"]
        if item.get("discount") is not None and item["discount"] != line.discount:
            recheck = True
            changes.append(f"CK {line.discount}→{item['discount']}")
            line.discount = item["discount"]
            line.price = line.base_price - line.discount
    if changes:
        log(o, o.status, a.id, "Sửa đơn: " + ", ".join(changes))
    if recheck:
        r = sales_rules.check_order(o, a.role)
        if not r["auto"]:
            set_status(o, "Chờ duyệt", a.id, "Sửa sau duyệt: " + "; ".join(v["label"] for v in r["violations"]))
            o.approval_id = create_approval(a, "Đơn hàng", o.id, o.no, o.customer_id, r["violations"],
                                            r["final_level"], r["escalated_self"]).id
        return r
    return None


def submit_order(a: Actor, o: Order, allowed: tuple = EDITABLE) -> dict:
    """DH-R1, DH-R2, DH-R9. Đơn kênh Sales thị trường của khách mới: Chờ xác minh trước (SPEC-BH-50 KB-R4)."""
    if o.status not in allowed:
        raise ActionError("Chỉ gửi được đơn Nháp hoặc Bị trả lại")
    c = db.session.get(Customer, o.customer_id)
    if c.is_prospect:
        raise ActionError("Khách tiềm năng chưa hoàn thiện hồ sơ – chưa tạo đơn được")
    if o.channel and allowed == EDITABLE:
        from app.modules.dropship.services import selling as channel_selling

        if channel_selling.hold_for_verification(a, o):
            return {"auto": False, "violations": [], "final_level": None, "escalated_self": False,
                    "exposure": None, "overdue": [], "verification": True}
    r = sales_rules.check_order(o, a.role)
    if r["auto"]:
        note = ("Khách trả trước – không xét hạn mức. Đã gửi đề nghị thanh toán" if c.prepaid
                else "Trong hạn mức, duyệt tự động")
        set_status(o, "Đã duyệt", a.id, note)
        notify(["DIEUDO"], "Đơn đã duyệt – cần lên lệnh", f"{o.no} · {c.short} · giao {o.delivery_window}", "/dispatch")
    else:
        set_status(o, "Chờ duyệt", a.id, "; ".join(v["label"] for v in r["violations"]))
        o.approval_id = create_approval(a, "Đơn hàng", o.id, o.no, o.customer_id, r["violations"],
                                        r["final_level"], r["escalated_self"]).id
    return r


def short_close_order(a: Actor, o: Order, reason: str) -> None:
    """DH-R5: đóng phần chưa giao, bắt buộc lý do."""
    if o.status not in ("Đã duyệt", "Đang thực hiện"):
        raise ActionError(f"Đơn đang {o.status}, không đóng thiếu được")
    if not reason:
        raise ActionError("Bắt buộc ghi lý do đóng thiếu (DH-R5)")
    if any(r.status in RUNNING_RELEASE for r in o.releases):
        raise ActionError("Đơn còn lệnh xuất kho đang chạy, chưa đóng thiếu được")
    o.short_close_reason = reason
    set_status(o, "Đóng thiếu", a.id, reason)
    from app.modules.finance.services.invoices import maybe_complete

    maybe_complete(o)


def cancel_order(a: Actor, o: Order, reason: str) -> None:
    """DH-R6: chỉ hủy khi chưa có LXK từ Đang xuất trở đi; LXK chưa xuất bị hủy theo."""
    from app.modules.logistics.services.releases import cancel_release

    if o.status not in ("Nháp", "Chờ xác minh", "Chờ duyệt", "Bị trả lại", "Đã duyệt", "Đang thực hiện", "Tạm giữ"):
        raise ActionError(f"Đơn đang {o.status}, không hủy được")
    if not reason:
        raise ActionError("Bắt buộc ghi lý do hủy")
    approvers = ("TPKD", "GD", "QLK") if o.channel else ("TPKD", "GD")  # KB-R7: đơn kênh cần quản lý kênh đồng ý
    if o.status in ("Đã duyệt", "Đang thực hiện", "Tạm giữ") and a.role not in approvers:
        raise ActionError("Đơn đã duyệt: cần quản lý kênh hủy (hoặc đồng ý hủy)" if o.channel
                          else "Đơn đã duyệt: cần TP KD hủy (hoặc đồng ý hủy)")
    if any(r.status in ("Đang xuất", "Đã xuất kho", "Đang giao", "Đã giao") for r in o.releases):
        raise ActionError("Đơn đã có lệnh từ Đang xuất trở đi, không hủy được (DH-R6)")
    for r in list(o.releases):
        if r.status != "Đã hủy":
            cancel_release(a, r, f"Hủy theo đơn {o.no}")
    set_status(o, "Đã hủy", a.id, reason)
    close_approvals_of(o.id)
