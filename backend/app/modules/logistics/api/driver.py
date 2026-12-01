"""SCR-09 Lệnh của tôi / giao hàng – SPEC-BH-10 LX-R6, mục 8 (GN-R1 offline)."""

from flask_smorest import Blueprint
from marshmallow import fields
from sqlalchemy import select

from app.core.api import commit
from app.core.auth import actor, current_user, require_roles
from app.core.errors import Forbidden
from app.core.schemas import CamelSchema, ReasonSchema, envelope, wrap
from app.core.services import ActionError, get_or_404
from app.extensions import db
from app.modules.hrm.models import Driver
from app.modules.hrm.schemas import DriverSchema
from app.modules.logistics.models import DeliveryNote, Trip
from app.modules.logistics.schemas import (
    DeliveryDetailSchema,
    DeliverySubmitSchema,
    DeliverySyncSchema,
    TripDetailSchema,
)
from app.modules.logistics.services import deliveries, releases


trips_bp = Blueprint("Driver – Chuyến của tôi (SCR-09)", __name__,
                     description="Nhận / từ chối lệnh, khởi hành. Chỉ thấy chuyến của chính tài xế đăng nhập")


deliveries_bp = Blueprint("Driver – Giao hàng (SCR-09)", __name__,
                          description="Check-in, nhập số giao theo ngăn, niêm chì, khách ký; chạy được khi mất mạng (GN-R1)")


class MyTripsQuerySchema(CamelSchema):
    scope = fields.String(load_default="active", metadata={"enum": ["active", "all"],
                                                           "description": "active = Kế hoạch / Đang chạy"})


def _me() -> Driver:
    d = db.session.scalars(select(Driver).where(Driver.user_id == current_user().id)).first()
    if d is None:
        raise Forbidden("Tài khoản chưa gắn hồ sơ tài xế")
    return d


def _my_trip(trip_id: str) -> Trip:
    t = get_or_404(Trip, trip_id, "chuyến")
    if t.driver_id != _me().id:
        raise Forbidden("Chuyến không phải của bạn")
    return t


def _my_delivery(delivery_id: str) -> DeliveryNote:
    g = get_or_404(DeliveryNote, delivery_id, "phiếu giao nhận")
    t = g.release.trip
    if t is None or t.driver_id != _me().id:
        raise Forbidden("Phiếu giao nhận không thuộc chuyến của bạn")
    return g


@trips_bp.get("/me")
@trips_bp.response(200, DriverSchema)
@require_roles("TAIXE")
def me():
    """Hồ sơ tài xế: chứng chỉ, cảnh báo hết hạn"""
    return _me()


@trips_bp.get("/trips")
@trips_bp.arguments(MyTripsQuerySchema, location="query")
@trips_bp.response(200, envelope(TripDetailSchema, "MyTripList"))
@require_roles("TAIXE")
def my_trips(args):
    """Lệnh của tôi: kho, giờ xuất, các điểm giao, người nhận, ghi chú"""
    q = select(Trip).where(Trip.driver_id == _me().id).order_by(Trip.planned_out.desc())
    if args["scope"] == "active":
        q = q.where(Trip.status.in_(("Kế hoạch", "Đang chạy")))
    return wrap(db.session.scalars(q.limit(100)))


@trips_bp.get("/trips/<trip_id>")
@trips_bp.response(200, TripDetailSchema)
@require_roles("TAIXE")
def trip_detail(trip_id):
    """Chi tiết chuyến kèm các PGN"""
    return _my_trip(trip_id)


@trips_bp.post("/trips/<trip_id>/accept")
@trips_bp.response(200, TripDetailSchema)
@require_roles("TAIXE")
def accept(trip_id):
    """Nhận lệnh: LXK Đã gán xe → Tài xế đã nhận"""
    t = _my_trip(trip_id)
    releases.accept_trip(actor(), t)
    commit()
    return t


@trips_bp.post("/trips/<trip_id>/reject")
@trips_bp.arguments(ReasonSchema)
@trips_bp.response(200, TripDetailSchema)
@require_roles("TAIXE")
def reject(data, trip_id):
    """Từ chối lệnh – bắt buộc lý do; LXK quay về điều độ (LX-R6)"""
    t = _my_trip(trip_id)
    releases.reject_trip(actor(), t, data["reason"])
    commit()
    return t


@trips_bp.post("/trips/<trip_id>/depart")
@trips_bp.response(200, TripDetailSchema)
@require_roles("TAIXE")
def depart(trip_id):
    """Khởi hành: LXK Đã xuất kho → Đang giao; báo NV KD, gửi Zalo người nhận"""
    t = _my_trip(trip_id)
    releases.depart(actor(), t)
    commit()
    return t


@deliveries_bp.get("/deliveries/<delivery_id>")
@deliveries_bp.response(200, DeliveryDetailSchema)
@require_roles("TAIXE")
def delivery_detail(delivery_id):
    """Phiếu giao nhận kèm số liệu xuất (để đối chiếu niêm chì, hao hụt)"""
    return _my_delivery(delivery_id)


@deliveries_bp.post("/deliveries/<delivery_id>/submit")
@deliveries_bp.arguments(DeliverySubmitSchema)
@deliveries_bp.response(200, DeliveryDetailSchema)
@require_roles("TAIXE")
def submit(data, delivery_id):
    """Nộp PGN: tính L15, cờ GPS ngoài 300 m, đối chiếu niêm chì. Online → xác nhận ngay; offline=true → chờ đồng bộ.
    Khiếu nại số lượng → chặn HĐ, mở biên bản; hao hụt vượt định mức → mở biên bản (GN-R2..R4)"""
    g = _my_delivery(delivery_id)
    if g.release.trip is None:
        raise ActionError("Phiếu nhận tại kho do thủ kho xác nhận")
    deliveries.submit_delivery(actor(), g, data, offline=data.pop("offline", False))
    commit()
    return g


@deliveries_bp.post("/deliveries/<delivery_id>/sync")
@deliveries_bp.arguments(DeliverySyncSchema)
@deliveries_bp.response(200, DeliveryDetailSchema)
@require_roles("TAIXE")
def sync(data, delivery_id):
    """Đồng bộ PGN đã ký khi mất mạng; lệch giờ thiết bị > 10 phút thì gắn cờ (GN-R1)"""
    g = _my_delivery(delivery_id)
    deliveries.sync_delivery(actor(), g, data["device_now"])
    commit()
    return g
