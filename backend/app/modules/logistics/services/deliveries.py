"""Bước 4 – Giao hàng, phiếu giao nhận, biên bản hao hụt / khiếu nại (SPEC-BH-10 mục 8, E04–E06)."""

from app.core.clock import aware, fmt_dec, fmt_num, jround, minutes_between, now
from app.core.db import new_id
from app.core.params import PARAMS
from app.core.services import ActionError, Actor, log_created, next_no, notify, set_status
from app.extensions import db
from app.modules.finance.services.journal import journal
from app.modules.hrm.models import User
from app.modules.inventory import rules as inventory_rules
from app.modules.inventory.models import Warehouse
from app.modules.logistics import rules as logistics_rules
from app.modules.logistics.models import DeliveryNote, LossReport, ReleaseOrder
from app.modules.sales.models import Contract, Customer


KTBH_SYSTEM = Actor("system", "KTBH")


def _build_readings(items: list[dict]) -> list[dict]:
    out = []
    for x in items:
        calc = inventory_rules.reading_with_l15(x["product_id"], x["liters"], x["temp_c"], x["density15"])
        out.append({"no": x["no"], "productId": x["product_id"], "liters": x["liters"], "tempC": x["temp_c"],
                    "density15": x["density15"], **calc, "method": x.get("method") or "Đồng hồ xe",
                    "customerTank": x.get("customer_tank") or ""})
    return out


def submit_delivery(a: Actor, g: DeliveryNote, data: dict, offline: bool = False) -> DeliveryNote:
    """Tài xế (hoặc thủ kho khi nhận tại kho) nhập số giao, niêm chì, khách ký.
    GN-R1: offline=True → lưu 'Đã ký – chờ đồng bộ', xác nhận khi gọi /sync."""
    if g.status != "Chờ giao":
        raise ActionError(f"Phiếu giao nhận đang {g.status}")
    r = g.release
    pickup = r.trip_id is None
    if not pickup and r.status == "Đã xuất kho":
        set_status(r, "Đang giao", a.id, "Tự chuyển khi nộp phiếu giao nhận")
    elif not pickup and r.status != "Đang giao":
        raise ActionError(f"Lệnh {r.no} đang {r.status}, chưa giao được")
    if data.get("readings"):
        readings = _build_readings(data["readings"])
    elif pickup:  # GN-R8: nhận tại kho → số giao = số thực xuất
        readings = [{"no": x["no"], "productId": x["productId"], "liters": x["liters"], "tempC": x["tempC"],
                     "density15": x["density15"], "vcf": x["vcf"], "l15": x["l15"], "method": "Đồng hồ xe",
                     "customerTank": ""} for x in (r.readings or [])]
    else:
        raise ActionError("Chưa nhập số liệu giao theo ngăn")
    if data.get("opinion") == "Có khiếu nại" and not data.get("complaint"):
        raise ActionError("Khách có khiếu nại: ghi loại và nội dung khiếu nại")
    expected = {x["no"]: x.get("seal", "") for x in (r.readings or [])}
    g.seals = [{"no": s["no"], "expected": s.get("expected") or expected.get(s["no"], ""), "actual": s.get("actual", ""),
                "intact": s.get("intact", True), "photo": s.get("photo", False)} for s in data.get("seals") or []]
    dist = (data.get("gps") or {}).get("distance_m")
    g.gps = None if dist is None else {"distanceM": dist, "flagged": dist > PARAMS["gps_radius_m"]}
    g.readings = readings
    g.receiver = data["receiver"]
    g.opinion = data.get("opinion") or "Đồng ý"
    g.complaint = data.get("complaint")
    g.photos = data.get("photos") or []
    g.arrived_at = data.get("arrived_at") or now()
    g.finished_at = now()
    g.device_signed_at = data.get("device_signed_at") or now()
    if offline:
        set_status(g, "Đã ký – chờ đồng bộ", a.id, "Mất mạng – lưu trên máy")
        return g
    g.server_received_at = now()
    _flag_skew(g, data.get("device_now"))
    _finalize(a, g)
    return g


def _flag_skew(g: DeliveryNote, device_now) -> None:
    if device_now:
        g.clock_skew_flag = abs(minutes_between(now(), aware(device_now))) > PARAMS["clock_skew_min"]


def sync_delivery(a: Actor, g: DeliveryNote, device_now=None) -> DeliveryNote:
    """GN-R1: đồng bộ phiếu đã ký offline; lệch giờ thiết bị quá 10 phút thì gắn cờ."""
    if g.status != "Đã ký – chờ đồng bộ":
        return g
    g.server_received_at = now()
    _flag_skew(g, device_now)
    _finalize(a, g, "Đồng bộ thành công")
    return g


def _finalize(a: Actor, g: DeliveryNote, note: str | None = None) -> None:
    r = g.release
    o = r.order
    c = db.session.get(Customer, g.customer_id)
    complaint = g.complaint or {}
    if g.opinion == "Có khiếu nại" and complaint.get("type") == "Số lượng":
        # GN-R4 / E05: chặn hóa đơn đến khi chốt số với khách
        set_status(g, "Khách khiếu nại", a.id, complaint.get("note"))
        lr = LossReport(id=new_id("lr"), no=next_no("BBKN"), kind="Khiếu nại số lượng", delivery_id=g.id,
                        release_id=r.id, opened_at=now(), reason=complaint.get("note") or "", export_l15=r.export_l15,
                        deliver_l15=g.deliver_l15, norm_pct=inventory_rules.product(r.lines[0].product_id).loss_norm_pct,
                        status="Mở")
        db.session.add(lr)
        log_created(lr, "system", 'Khách chọn "Có khiếu nại số lượng"')
        notify([o.sales_rep_id, "DIEUDO", "TPKD"], "Khách khiếu nại số lượng",
               f"{g.no} · {c.short}: {complaint.get('note', '')}", "/claims", "danger")
        return
    confirm_delivery(a, g, note)


def confirm_delivery(a: Actor, g: DeliveryNote, note: str | None = None) -> None:
    """GN-R2..R6: xác nhận PGN → LXK Đã giao, giá vốn, hao hụt, HĐ nháp, cập nhật đơn và chuyến."""
    from app.modules.finance.services.invoices import draft_invoice, issue_invoice

    r = g.release
    o = r.order
    c = db.session.get(Customer, g.customer_id)
    w = db.session.get(Warehouse, r.warehouse_id)
    set_status(g, "Đã xác nhận", a.id, note)
    set_status(r, "Đã giao", "system", f"{g.no} đã xác nhận")
    exp_l15, del_l15 = r.export_l15, g.deliver_l15
    avg = w.stock_of(r.lines[0].product_id).avg_cost
    if r.trip_id:
        journal("PGN Đã xác nhận", g.no, "632", "157", del_l15 * avg)
        norm = inventory_rules.product(r.lines[0].product_id).loss_norm_pct
        lc = logistics_rules.loss_calc(exp_l15, del_l15, norm)
        seal_bad = any(not s["intact"] or s["actual"] != s["expected"] for s in (g.seals or []))
        if lc["loss"] > 0:
            journal("Hao hụt trong định mức", g.no, "632", "157", min(lc["loss"], lc["norm_l15"]) * avg)
        if lc["over"] or seal_bad:
            reason = ("Niêm chì không nguyên vẹn hoặc sai số (GN-R3)" if seal_bad else
                      f"Hao hụt vận chuyển {fmt_dec(lc['loss_pct'], 2)}% vượt định mức {fmt_dec(norm, 1)}%")
            lr = LossReport(id=new_id("lr"), no=next_no("BBHH"), kind="Hao hụt", delivery_id=g.id, release_id=r.id,
                            opened_at=now(), reason=reason, export_l15=exp_l15, deliver_l15=del_l15, norm_pct=norm,
                            status="Mở")
            db.session.add(lr)
            log_created(lr, "system", "Tự mở khi PGN xác nhận (GN-R2)")
            notify(["THUKHO", "DIEUDO", "GD"], "Niêm chì bất thường" if seal_bad else "Hao hụt vượt định mức",
                   f"{g.no} · {c.short} · {reason}", "/claims", "danger")
    notify([o.sales_rep_id], "Giao xong, PGN đã xác nhận",
           f"{g.no} · {c.short} · {fmt_num(del_l15)} L15. Đã gửi PDF cho khách qua Zalo", f"/orders/{o.id}", "success")
    from app.modules.dropship.services.registrations import mark_first_delivery

    mark_first_delivery(c.id, g.finished_at)  # SPEC-BH-50 BV-R4: đơn đầu đã giao → bảo vệ giai đoạn 2
    inv = draft_invoice(g)  # HD-R1
    if c.auto_invoice:
        issue_invoice(KTBH_SYSTEM, inv)
    else:
        notify(["KTBH"], "HĐ nháp chờ phát hành", f"Từ {g.no} · {c.short}", "/invoices")
    if o.progress["delivery"] == "Đã giao đủ" and o.status in ("Đang thực hiện", "Đã duyệt"):
        set_status(o, "Đã giao đủ", "system", "Mọi dòng giao trong dung sai")  # DH-R5
    t = r.trip
    if t and all(x.status in ("Đã giao", "Đã hủy") for x in t.releases) and t.status != "Kết thúc":
        set_status(t, "Kết thúc", "system", "Mọi lệnh đã giao")
    ct = db.session.get(Contract, c.contract_id) if c.contract_id else None
    if ct:
        ct.delivered_liters += del_l15  # DH-R7


def resolve_complaint(a: Actor, lr: LossReport, agreed_l15: int, conclusion: str) -> None:
    """E05: chốt số với khách → PGN Đã xác nhận với số đã chốt."""
    if lr.kind != "Khiếu nại số lượng" or lr.status != "Mở":
        raise ActionError("Chỉ chốt số cho biên bản khiếu nại số lượng đang mở")
    if not conclusion:
        raise ActionError("Ghi kết luận đối chiếu với khách")
    g = db.session.get(DeliveryNote, lr.delivery_id)
    if g.status != "Khách khiếu nại":
        raise ActionError(f"Phiếu giao nhận đang {g.status}")
    readings = [dict(x) for x in (g.readings or [])]
    if readings:
        diff = agreed_l15 - sum(x["l15"] for x in readings)
        readings[0]["l15"] += diff
        readings[0]["liters"] = jround(readings[0]["l15"] / readings[0]["vcf"])
        g.readings = readings
    lr.agreed_l15, lr.conclusion, lr.deliver_l15 = agreed_l15, conclusion, agreed_l15
    set_status(lr, "Đóng", a.id, f"Chốt {fmt_num(agreed_l15)} L15 với khách: {conclusion}")
    confirm_delivery(a, g, f"Chốt số sau khiếu nại: {fmt_num(agreed_l15)} L15")


def conclude_loss(a: Actor, lr: LossReport, data: dict) -> None:
    """GN-R2: biên bản hao hụt xác định nguyên nhân (khách quan / lỗi cá nhân)."""
    if lr.kind != "Hao hụt" or lr.status != "Mở":
        raise ActionError("Chỉ kết luận được biên bản hao hụt đang mở")
    if not data.get("conclusion"):
        raise ActionError("Ghi kết luận biên bản")
    if data["cause"] == "Lỗi cá nhân" and not data.get("fault_user_id"):
        raise ActionError("Chọn người chịu lỗi")
    lr.cause, lr.fault_user_id, lr.conclusion = data["cause"], data.get("fault_user_id"), data["conclusion"]
    who = db.session.get(User, lr.fault_user_id) if lr.fault_user_id else None
    set_status(lr, "Đã xác định lỗi", a.id, f"{lr.cause}{' – ' + who.name if who else ''}")


def close_loss(a: Actor, lr: LossReport) -> None:
    """Duyệt biên bản, ghi bút toán hao hụt vượt định mức (mục 12)."""
    if lr.status != "Đã xác định lỗi":
        raise ActionError("Biên bản chưa xác định nguyên nhân")

    r = db.session.get(ReleaseOrder, lr.release_id)
    w = db.session.get(Warehouse, r.warehouse_id)
    lc = logistics_rules.loss_calc(lr.export_l15, lr.deliver_l15, lr.norm_pct)
    amount = max(0, lc["loss"] - lc["norm_l15"]) * w.stock_of(r.lines[0].product_id).avg_cost
    if lr.cause == "Lỗi cá nhân":
        who = db.session.get(User, lr.fault_user_id)
        journal("Hao hụt vượt định mức – lỗi cá nhân", lr.no, f"1388 ({who.name if who else lr.fault_user_id})", "157", amount)
    else:
        journal("Hao hụt vượt định mức – không xác định lỗi", lr.no, "632", "157", amount)
    set_status(lr, "Đóng", a.id, "Đã duyệt biên bản, ghi bút toán")
