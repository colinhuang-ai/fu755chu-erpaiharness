"""Bước 3 – Lệnh xuất kho, chuyến xe, xuất kho (SPEC-BH-10 mục 7)."""

from datetime import timedelta

from sqlalchemy import select

from app.core.clock import add_days, aware, fmt_num, fmt_time, now
from app.core.db import new_id
from app.core.models import StatusHistory
from app.core.params import PARAMS
from app.core.services import ActionError, Actor, get_or_404, log, log_created, next_no, notify, set_status
from app.extensions import db
from app.modules.finance import rules as finance_rules
from app.modules.finance.services.journal import journal
from app.modules.hrm.models import Driver
from app.modules.inventory import rules as inventory_rules
from app.modules.inventory.models import Warehouse, WarehouseTank
from app.modules.logistics import rules as logistics_rules
from app.modules.logistics.models import DeliveryNote, ReleaseLine, ReleaseOrder, Trip, Vehicle
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import Customer, Order
from app.modules.sales.services.approval_requests import close_approvals_of, create_approval


HOLD = "Tạm giữ – công nợ"


CANCELLABLE = ("Mới", HOLD, "Đã gán xe", "Tài xế đã nhận")


def _line_value(o: Order, order_line_id: str, qty: int) -> int:
    ol = o.line(order_line_id)
    return qty * (ol.price if ol else 0)


def release_value(r: ReleaseOrder) -> int:
    return sum(_line_value(r.order, l.order_line_id, l.qty) for l in r.lines)


def hold_reason_for(o: Order, lines: list[tuple[str, int]], release_id: str | None = None) -> str | None:
    """Kiểm tra lần 2 khi phát lệnh (HM-R2, HM-R3, LX-R2). None nếu được phát."""
    c = db.session.get(Customer, o.customer_id)
    if c.sales_lock_reason:
        return f"Khách bị khóa bán: {c.sales_lock_reason}"
    if c.prepaid:
        need = sum(_line_value(o, lid, q) for lid, q in lines)
        others = sum(release_value(x) for x in db.session.scalars(select(ReleaseOrder).where(
            ReleaseOrder.customer_id == c.id, ReleaseOrder.id != (release_id or ""),
            ReleaseOrder.status.in_(("Mới", "Đã gán xe", "Tài xế đã nhận", "Đang xuất")))))
        if c.prepaid_balance - others < need:
            return (f"Khách trả trước: chưa nhận đủ tiền ({fmt_num(max(0, c.prepaid_balance - others))}"
                    f" / {fmt_num(need)} ₫)")
        return None
    approved_at = o.last_change("Đã duyệt") or o.date
    new_overdue = [i for i in finance_rules.overdue_invoices(c.id)
                   if add_days(i.due_date, PARAMS["grace_days"]) > aware(approved_at)]
    if new_overdue:
        return f"Phát sinh nợ quá hạn mới sau lúc duyệt ({', '.join(i.number or '' for i in new_overdue)})"
    ex = finance_rules.exposure(c)
    approved_over = db.session.scalars(select(StatusHistory.id).where(
        StatusHistory.doc_type == "order", StatusHistory.doc_id == o.id, StatusHistory.to_status == "Đã duyệt",
        StatusHistory.actor_id.notin_((o.created_by, "system"))).limit(1)).first() is not None
    if ex["over"] > 0 and not approved_over:
        return f"Dư nợ dự kiến vượt hạn mức {fmt_num(ex['over'])} ₫"
    return None


def _put_on_hold(r: ReleaseOrder, reason: str, note: str) -> None:
    r.hold_reason = reason
    set_status(r, HOLD, "system", note)


def create_release(a: Actor, o: Order, data: dict) -> ReleaseOrder:
    """LX-R1 (tồn khả dụng), LX-R2 (kiểm tra lần 2), DH-R4 (tổng lệnh ≤ đặt × (1 + dung sai))."""
    if o.status not in ("Đã duyệt", "Đang thực hiện"):
        raise ActionError(f"Đơn đang {o.status}, chưa lên lệnh được")
    w = get_or_404(Warehouse, data["warehouse_id"], "kho")
    tol = 1 + PARAMS["qty_tolerance_pct"] / 100
    errs: list[str] = []
    lines: list[ReleaseLine] = []
    asked: dict[str, int] = {}
    for item in data["lines"]:
        if item["qty"] <= 0:
            continue
        ol = o.line(item["order_line_id"])
        if ol is None:
            errs.append(f"Dòng {item['order_line_id']} không thuộc đơn {o.no}")
            continue
        p = inventory_rules.product(ol.product_id)
        asked[ol.product_id] = asked.get(ol.product_id, 0) + item["qty"]
        avail = inventory_rules.available_stock(w.id, ol.product_id)
        if asked[ol.product_id] > avail:
            errs.append(f"{p.short}: kho {w.code} chỉ còn khả dụng {fmt_num(avail)} L15, "
                        f"không đủ {fmt_num(asked[ol.product_id])} (LX-R1)")
        already = sales_rules.released_qty(o, ol.product_id)
        if already + item["qty"] > ol.qty * tol:
            errs.append(f"{p.short}: tổng lệnh {fmt_num(already + item['qty'])} vượt số lượng đặt × (1 + dung sai) (DH-R4)")
        tank = next((t for t in w.tanks if t.product_id == ol.product_id), None)
        lines.append(ReleaseLine(id=new_id("rl"), order_line_id=ol.id, product_id=ol.product_id, qty=item["qty"],
                                 tank_id=tank.id if tank else None, compartments=[]))
    if not lines:
        errs.append("Chưa nhập số lượng lệnh")
    if errs:
        raise ActionError("Không lập được lệnh xuất kho", errs)
    r = ReleaseOrder(id=new_id("r"), no=next_no("LXK", w.code), customer_id=o.customer_id, location_id=o.location_id,
                     warehouse_id=w.id, planned_out=data["planned_out"], status="Mới", lines=lines)
    if o.receive_mode == "Nhận tại kho":
        r.customer_vehicle = {"plate": "", "driver": "", "idNo": "", "permit": "", "letter": ""}
    r.order = o
    db.session.add(r)
    log_created(r, a.id)
    hold = hold_reason_for(o, [(l.order_line_id, l.qty) for l in lines], r.id)
    if hold:
        _put_on_hold(r, hold, f"Kiểm tra lần 2 không đạt: {hold}")
        c = db.session.get(Customer, o.customer_id)
        notify([o.sales_rep_id, "DIEUDO", "TPKD"], "Lệnh xuất kho bị tạm giữ", f"{r.no} · {c.short}: {hold}",
               f"/orders/{o.id}", "warn")
    if o.status == "Đã duyệt":
        set_status(o, "Đang thực hiện", a.id, f"Tạo {r.no}")
    return r


def request_release_exception(a: Actor, r: ReleaseOrder, note: str | None) -> None:
    """HM-R3 / E12: xin GĐ duyệt ngoại lệ cho LXK đang tạm giữ (ma trận 4.4)."""
    if r.status != HOLD:
        raise ActionError("Chỉ xin duyệt ngoại lệ cho lệnh đang Tạm giữ – công nợ")
    c = db.session.get(Customer, r.customer_id)
    code = "PREPAID" if c.prepaid else ("LOCKED" if c.sales_lock_reason else "CREDIT")
    label = {"PREPAID": "Khách trả trước chưa đủ tiền", "LOCKED": "Khách đang khóa bán",
             "CREDIT": "Công nợ khi phát lệnh"}[code]
    create_approval(a, "Lệnh xuất kho", r.id, r.no, r.customer_id,
                    [{"code": code, "label": label, "detail": r.hold_reason or "", "level": "GD"}], "GD", True)
    log(r, r.status, a.id, f"Xin duyệt ngoại lệ{': ' + note if note else ''}")


# ---------------- Gán chuyến (LX-R3..R5) ----------------
def validate_assignment(asg: dict) -> dict:
    v = get_or_404(Vehicle, asg["vehicle_id"], "xe")
    d = get_or_404(Driver, asg["driver_id"], "tài xế")
    trip = db.session.get(Trip, asg["trip_id"]) if asg.get("trip_id") else None
    vi = logistics_rules.vehicle_issues(v, None, asg.get("trip_id"))
    di = logistics_rules.driver_issues(d, None, asg.get("trip_id"))
    comps = asg.get("compartments") or {}
    rel_ids = list(dict.fromkeys([*(trip.release_ids if trip else []), *asg["release_ids"]]))
    releases = {rid: get_or_404(ReleaseOrder, rid, "lệnh xuất kho") for rid in rel_ids}
    per: dict[int, list[dict]] = {}
    for r in releases.values():
        if r.status == "Đã hủy":
            continue
        for l in r.lines:
            for c in comps.get(l.id, l.compartments or []):
                per.setdefault(int(c["no"]), []).append({"product_id": l.product_id, "qty": c["qty"]})
    ci = logistics_rules.compartment_issues(v, per)
    unassigned: list[str] = []
    first_wh = releases[rel_ids[0]].warehouse_id if rel_ids else None
    for rid in asg["release_ids"]:
        r = releases[rid]
        if r.warehouse_id != first_wh:
            unassigned.append(f"{r.no}: khác kho xuất với chuyến")
        for l in r.lines:
            s = sum(c["qty"] for c in comps.get(l.id, []))
            if s != l.qty:
                unassigned.append(f"{r.no} · {inventory_rules.product(l.product_id).short}: đã xếp {fmt_num(s)}/{fmt_num(l.qty)} L vào ngăn")
    blocks = [i["text"] for i in [*vi, *di, *ci] if i["level"] == "block"] + unassigned
    warns = [i["text"] for i in [*vi, *di] if i["level"] == "warn"]
    return {"blocks": blocks, "warns": warns, "vehicle_issues": vi, "driver_issues": di, "compartment_issues": ci}


def suggest_for(vehicle_id: str, release_ids: list[str], trip_id: str | None = None) -> dict:
    v = get_or_404(Vehicle, vehicle_id, "xe")
    used: set[int] = set()
    if trip_id:
        t = get_or_404(Trip, trip_id, "chuyến")
        used = {c["no"] for r in t.releases for l in r.lines for c in (l.compartments or [])}
    lines = [{"key": l.id, "product_id": l.product_id, "qty": l.qty}
             for rid in release_ids for l in get_or_404(ReleaseOrder, rid, "lệnh xuất kho").lines]
    return logistics_rules.suggest_compartments(v, lines, used)


def assign_trip(a: Actor, asg: dict) -> Trip:
    val = validate_assignment(asg)
    if val["blocks"]:
        raise ActionError("Không gán được chuyến", val["blocks"])
    releases = [db.session.get(ReleaseOrder, rid) for rid in asg["release_ids"]]
    for r in releases:
        if r.status != "Mới":
            raise ActionError(f"{r.no} đang {r.status}, chỉ gán được lệnh Mới")
        hold = hold_reason_for(r.order, [(l.order_line_id, l.qty) for l in r.lines], r.id)
        if hold:
            _put_on_hold(r, hold, hold)
            raise ActionError("Lệnh bị tạm giữ khi kiểm tra lần 2 (HM-R2)", [hold], commit=True)
    v = db.session.get(Vehicle, asg["vehicle_id"])
    d = db.session.get(Driver, asg["driver_id"])
    t = db.session.get(Trip, asg["trip_id"]) if asg.get("trip_id") else None
    if t and t.status != "Kế hoạch":
        raise ActionError(f"Chuyến {t.no} đang {t.status}, không gắn thêm lệnh được")
    if t is None:
        first = releases[0]
        t = Trip(id=new_id("t"), no=next_no("CX"), vehicle_id=v.id, driver_id=d.id, assistant=asg.get("assistant"),
                 warehouse_id=first.warehouse_id, planned_out=first.planned_out, status="Kế hoạch", assigned_at=now())
        db.session.add(t)
        log_created(t, a.id)
    comps = asg.get("compartments") or {}
    for r in releases:
        for l in r.lines:
            l.compartments = [{"no": int(c["no"]), "qty": c["qty"]} for c in comps.get(l.id, [])]
        r.trip = t
        set_status(r, "Đã gán xe", a.id, f"{t.no} · {v.plate} · {d.name}")
    t.assigned_at = now()
    w = db.session.get(Warehouse, t.warehouse_id)
    notify([d.user_id], "Có lệnh mới", f"{t.no} · {w.name} {fmt_time(t.planned_out)} → {len(t.releases)} điểm giao",
           f"/trips/{t.id}")
    return t


def cancel_release(a: Actor, r: ReleaseOrder, reason: str) -> None:
    """LX-R9: chỉ hủy trước Đang xuất; trả lại tồn đã giữ, báo tài xế."""
    if r.status not in CANCELLABLE:
        raise ActionError("Chỉ hủy được lệnh trước khi Đang xuất (LX-R9)")
    if not reason:
        raise ActionError("Bắt buộc ghi lý do hủy")
    t = r.trip
    set_status(r, "Đã hủy", a.id, reason)
    if t:
        d = db.session.get(Driver, t.driver_id)
        notify([d.user_id], "Lệnh bị hủy", f"{r.no} trong {t.no}: {reason}", f"/trips/{t.id}", "danger")
        if all(x.status == "Đã hủy" for x in t.releases) and t.status != "Đã hủy":
            set_status(t, "Đã hủy", a.id, reason)
    o = r.order
    notify([o.sales_rep_id], "Lệnh xuất kho bị hủy", f"{r.no}: {reason}", f"/orders/{o.id}", "warn")
    close_approvals_of(r.id)


def release_hold(r: ReleaseOrder, by: str, note: str) -> None:
    if r.status != HOLD:
        return
    r.hold_reason = None
    set_status(r, "Mới", by, note)
    o = r.order
    if o.status == "Tạm giữ":
        set_status(o, o.prev_status or "Đang thực hiện", by, note)
    c = db.session.get(Customer, r.customer_id)
    notify(["DIEUDO", o.sales_rep_id], "Lệnh được giải phóng", f"{r.no} · {c.short}: {note}", "/dispatch", "success")
    close_approvals_of(r.id)


def recheck_holds(customer_id: str) -> list[str]:
    """HM-R5: tự kiểm tra lại các LXK đang tạm giữ của khách khi có tiền về."""
    released = []
    for r in db.session.scalars(select(ReleaseOrder).where(
            ReleaseOrder.customer_id == customer_id, ReleaseOrder.status == HOLD)):
        hold = hold_reason_for(r.order, [(l.order_line_id, l.qty) for l in r.lines], r.id)
        if not hold:
            release_hold(r, "system", "Tự kiểm tra lại khi có tiền về (HM-R5)")
            released.append(r.no)
        else:
            r.hold_reason = hold
    return released


# ---------------- Tài xế (LX-R6) ----------------
def accept_trip(a: Actor, t: Trip) -> None:
    if t.status != "Kế hoạch" or not any(r.status == "Đã gán xe" for r in t.releases):
        raise ActionError("Chuyến không có lệnh chờ nhận")
    for r in t.releases:
        if r.status == "Đã gán xe":
            set_status(r, "Tài xế đã nhận", a.id)
    t.accepted_at = now()
    log(t, t.status, a.id, "Tài xế nhận lệnh")


def reject_trip(a: Actor, t: Trip, reason: str) -> None:
    """Từ chối phải chọn lý do, LXK quay về điều độ."""
    if not reason:
        raise ActionError("Bắt buộc chọn lý do từ chối")
    if t.status != "Kế hoạch" or any(r.status not in ("Đã gán xe", "Tài xế đã nhận", "Đã hủy") for r in t.releases):
        raise ActionError("Chuyến đã bắt đầu xuất kho, không từ chối được")
    for r in list(t.releases):
        if r.status in ("Đã gán xe", "Tài xế đã nhận"):
            for l in r.lines:
                l.compartments = []
            r.trip = None
            set_status(r, "Mới", a.id, f"Tài xế từ chối: {reason}")
    set_status(t, "Đã hủy", a.id, f"Tài xế từ chối: {reason}")
    d = db.session.get(Driver, t.driver_id)
    notify(["DIEUDO"], "Tài xế từ chối lệnh", f"{t.no} · {d.name}: {reason}", "/dispatch", "danger")


def depart(a: Actor, t: Trip) -> None:
    moved = [r for r in t.releases if r.status == "Đã xuất kho"]
    if not moved:
        raise ActionError("Chưa có lệnh nào Đã xuất kho để khởi hành")
    for r in moved:
        set_status(r, "Đang giao", a.id, "Tài xế bấm Khởi hành")
    t.departed_at = now()
    log(t, t.status, a.id, "Khởi hành")
    for r in moved:
        c = db.session.get(Customer, r.customer_id)
        loc = c.location(r.location_id)
        if loc:
            notify([r.order.sales_rep_id], "Xe đã xuất kho", f"{r.no} → {loc.name}. Đã gửi Zalo cho {loc.receiver}",
                   f"/orders/{r.order_id}")


# ---------------- Thủ kho (LX-R7, R8, R10) ----------------
def update_customer_vehicle(a: Actor, r: ReleaseOrder, data: dict) -> None:
    if r.trip_id or r.order.receive_mode != "Nhận tại kho":
        raise ActionError("Chỉ áp dụng cho lệnh khách nhận tại kho")
    if r.status not in ("Mới", HOLD):
        raise ActionError("Lệnh đã bắt đầu xuất, không sửa phương tiện được")
    r.customer_vehicle = {**(r.customer_vehicle or {}), **data}
    log(r, r.status, a.id, f"Cập nhật phương tiện khách: {data.get('plate', '')}")


def start_export(a: Actor, r: ReleaseOrder) -> None:
    pickup = r.trip_id is None
    if pickup and r.status != "Mới":
        raise ActionError("Lệnh nhận tại kho phải ở trạng thái Mới")
    if not pickup and r.status != "Tài xế đã nhận":
        raise ActionError("Tài xế chưa nhận lệnh, chưa bắt đầu xuất được")
    if pickup:
        if r.order.receive_mode != "Nhận tại kho":
            raise ActionError("Lệnh chưa được gán chuyến")
        cv = r.customer_vehicle or {}
        if not all(cv.get(k) for k in ("plate", "driver", "idNo", "permit")):
            raise ActionError("Thiếu thông tin phương tiện / giấy tờ người nhận của khách (LX-R10)")
        hold = hold_reason_for(r.order, [(l.order_line_id, l.qty) for l in r.lines], r.id)
        if hold:
            _put_on_hold(r, hold, f"Kiểm tra lần 2 không đạt: {hold}")
            raise ActionError("Lệnh bị tạm giữ khi kiểm tra lần 2 (HM-R2)", [hold], commit=True)
    set_status(r, "Đang xuất", a.id,
               "Đã kiểm tra phương tiện, giấy tờ khách" if pickup else "Đã quét QR lệnh: đúng xe, đúng tài xế")
    if r.trip and r.trip.status == "Kế hoạch":
        set_status(r.trip, "Đang chạy", "system", f"{r.no} đang xuất")


def _reprice_on_export(r: ReleaseOrder, period) -> None:
    """GIA-R4: chốt giá theo kỳ đang hiệu lực lúc xuất kho (hoặc giữ giá N giờ sau duyệt)."""
    o = r.order
    if o.pricing_basis == "Duyệt đơn":
        approved_at = o.last_change("Đã duyệt")
        if approved_at and now() - aware(approved_at) <= timedelta(hours=PARAMS["price_hold_hours"]):
            return
    c = db.session.get(Customer, o.customer_id)
    region = sales_rules.region_for(c, o.location_id, r.warehouse_id)
    line_ids = {l.order_line_id for l in r.lines}
    for l in o.lines:
        if l.id in line_ids and l.period_code != period.code:
            l.period_code = period.code
            l.base_price = period.base[l.product_id][region]
            l.price = l.base_price - l.discount


def finish_export(a: Actor, r: ReleaseOrder, readings_in: list[dict], valve_seal: str | None,
                  reason_if_off: str | None) -> DeliveryNote:
    """LX-R7 (lệch quá dung sai phải có lý do), LX-R8 (trừ tồn, bút toán 157/156, chốt giá, tạo PGN)."""
    if r.status != "Đang xuất":
        raise ActionError("Lệnh chưa ở trạng thái Đang xuất")
    products = {l.product_id for l in r.lines}
    readings = []
    for x in readings_in:
        if x["product_id"] not in products:
            raise ActionError(f"Ngăn {x['no']}: mặt hàng {x['product_id']} không có trong lệnh")
        if x.get("tank_id"):  # thủ kho đổi bể xuất
            tank = db.session.get(WarehouseTank, x["tank_id"])
            if tank is None or tank.warehouse_id != r.warehouse_id or tank.product_id != x["product_id"]:
                raise ActionError(f"Ngăn {x['no']}: bể {x['tank_id']} không thuộc kho xuất hoặc không chứa mặt hàng này")
            for l in r.lines:
                if l.product_id == x["product_id"]:
                    l.tank_id = tank.id
        calc = inventory_rules.reading_with_l15(x["product_id"], x["liters"], x["temp_c"], x["density15"])
        meter_start = x.get("meter_start") or 0
        readings.append({
            "no": x["no"], "productId": x["product_id"], "meterStart": meter_start,
            "meterEnd": x.get("meter_end") or meter_start + x["liters"], "liters": x["liters"],
            "tempC": x["temp_c"], "density15": x["density15"], **calc, "seal": x.get("seal") or "",
        })
    if not readings:
        raise ActionError("Chưa nhập số liệu thực xuất")
    if any(not x["seal"] for x in readings) or (r.trip_id and not valve_seal):
        raise ActionError("Chưa đủ số niêm chì các ngăn và van xả")
    tol = PARAMS["qty_tolerance_pct"] / 100
    off = []
    for l in r.lines:
        got = sum(x["liters"] for x in readings if x["productId"] == l.product_id)
        if abs(got - l.qty) > l.qty * tol:
            off.append(f"{inventory_rules.product(l.product_id).short}: thực xuất {fmt_num(got)} L lệch lệnh {fmt_num(l.qty)} L "
                       f"quá ±{PARAMS['qty_tolerance_pct']}%")
    if off and not reason_if_off:
        raise ActionError("Thực xuất lệch quá dung sai – bắt buộc ghi lý do (LX-R7)", off)
    r.readings, r.valve_seal, r.exported_at = readings, valve_seal, now()
    p = sales_rules.active_period()
    r.export_period_code = p.code
    _reprice_on_export(r, p)
    w = db.session.get(Warehouse, r.warehouse_id)
    cost = 0
    for x in readings:
        st = w.stock_of(x["productId"])
        st.stock_l15 -= x["l15"]
        cost += x["l15"] * st.avg_cost
    set_status(r, "Đã xuất kho", a.id, " · ".join(s for s in [f"Chốt giá {p.code}", reason_if_off] if s))
    journal("LXK Đã xuất kho" if r.trip_id else "Xuất kho (khách nhận tại kho)", r.no,
            "157" if r.trip_id else "632", f"156 ({w.code})", cost)
    g = DeliveryNote(id=new_id("g"), no=next_no("PGN"), customer_id=r.customer_id, location_id=r.location_id,
                     status="Chờ giao")
    g.release = r
    db.session.add(g)
    log_created(g, "system", "Tự sinh khi LXK Đã xuất kho")
    return g
