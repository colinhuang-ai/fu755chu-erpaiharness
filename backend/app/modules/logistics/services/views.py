"""Dữ liệu tổng hợp màn hình điều độ (SCR-06/07) và xuất kho (SCR-08)."""

from datetime import date, datetime, time, timedelta

from sqlalchemy import or_, select

from app.core.clock import VN_TZ, now
from app.extensions import db
from app.modules.hrm.models import Driver
from app.modules.inventory.models import Warehouse
from app.modules.logistics.models import DeliveryNote, ReleaseOrder, Trip, Vehicle
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import Order


def _day_range(d: date):
    start = datetime.combine(d, time.min, tzinfo=VN_TZ)
    return start, start + timedelta(days=1)


def dispatch_board(d: date | None) -> dict:
    """SCR-06."""
    d = d or now().date()
    start, end = _day_range(d)
    orders = db.session.scalars(select(Order).where(Order.status.in_(("Đã duyệt", "Đang thực hiện")))
                                .order_by(Order.delivery_date)).all()
    to_release = []
    for o in orders:
        remaining = []
        for l in o.lines:
            rel = sales_rules.released_qty(o, l.product_id)
            if l.qty - rel > 0:
                remaining.append({"orderLineId": l.id, "productId": l.product_id, "qty": l.qty, "released": rel,
                                  "remaining": l.qty - rel})
        if remaining:
            o.remaining = remaining
            o.location = o.customer.location(o.location_id)
            to_release.append(o)
    releases = db.session.scalars(select(ReleaseOrder).where(or_(
        ReleaseOrder.status.in_(("Mới", "Tạm giữ – công nợ")),
        (ReleaseOrder.planned_out >= start) & (ReleaseOrder.planned_out < end),
    )).order_by(ReleaseOrder.planned_out)).all()
    trips = db.session.scalars(select(Trip).where(or_(
        Trip.status.in_(("Kế hoạch", "Đang chạy")), (Trip.planned_out >= start) & (Trip.planned_out < end),
    )).order_by(Trip.planned_out)).all()
    return {
        "date": d, "orders_to_release": to_release, "releases": releases, "trips": trips,
        "vehicles": db.session.scalars(select(Vehicle).order_by(Vehicle.plate)).all(),
        "drivers": db.session.scalars(select(Driver).order_by(Driver.code)).all(),
        "warehouses": db.session.scalars(select(Warehouse).order_by(Warehouse.code)).all(),
    }


def tracking() -> dict:
    """SCR-07."""
    start, _ = _day_range(now().date())
    trips = db.session.scalars(select(Trip).where(or_(
        Trip.status.in_(("Kế hoạch", "Đang chạy")), (Trip.status == "Kết thúc") & (Trip.planned_out >= start),
    )).order_by(Trip.planned_out)).all()
    pending = db.session.scalars(select(DeliveryNote).where(DeliveryNote.status == "Đã ký – chờ đồng bộ")).all()
    return {"trips": trips, "pending_sync": pending}


def warehouse_queue(w: Warehouse) -> dict:
    """SCR-08."""
    rels = db.session.scalars(select(ReleaseOrder).where(
        ReleaseOrder.warehouse_id == w.id,
        ReleaseOrder.status.in_(("Mới", "Tài xế đã nhận", "Đang xuất")),
    ).order_by(ReleaseOrder.planned_out)).all()
    to_export = [r for r in rels if r.status != "Mới" or (r.trip_id is None and r.order.receive_mode == "Nhận tại kho")]
    pickups = [g for g in db.session.scalars(select(DeliveryNote).where(DeliveryNote.status == "Chờ giao"))
               if g.release.trip_id is None and g.release.warehouse_id == w.id]
    return {"warehouse": w, "to_export": to_export, "pickups_to_sign": pickups}
