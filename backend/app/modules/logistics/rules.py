"""Quy tắc điều độ: giấy tờ xe / tài xế, ngăn xe (mục 7), hao hụt (mục 8), thời hạn xử lý LXK (4.5)."""

from datetime import timedelta

from sqlalchemy import select

from app.core.clock import aware, days_between, fmt_date, fmt_num, jround, now
from app.core.services import make_sla
from app.extensions import db
from app.modules.hrm.models import Driver
from app.modules.logistics.models import ReleaseOrder, Trip, Vehicle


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


def release_sla(r: ReleaseOrder) -> dict | None:
    if r.status == "Đã gán xe" and r.trip and r.trip.assigned_at:
        return make_sla("Tài xế chưa nhận lệnh", "Tài xế", r.trip.assigned_at, 30)
    if r.status == "Mới":
        return make_sla("LXK chưa gán xe", "Điều độ", aware(r.planned_out) - timedelta(hours=4), 120)
    return None
