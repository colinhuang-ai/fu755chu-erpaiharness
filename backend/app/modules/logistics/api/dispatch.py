"""SCR-06 Bảng điều độ, SCR-07 Theo dõi chuyến, danh mục xe bồn – SPEC-BH-10 mục 7."""

from datetime import datetime, time, timedelta

from flask_smorest import Blueprint
from marshmallow import fields
from sqlalchemy import select

from app.core.api import commit
from app.core.auth import SALES, actor, authenticated, require_roles
from app.core.clock import VN_TZ
from app.core.schemas import CamelSchema, NoteSchema, ReasonSchema, envelope, wrap
from app.core.services import get_or_404
from app.extensions import db
from app.modules.logistics.models import ReleaseOrder, Trip, Vehicle
from app.modules.logistics.schemas import (
    AssignValidationSchema,
    CustomerVehicleSchema,
    DispatchBoardSchema,
    ReleaseCreateSchema,
    ReleaseDetailSchema,
    ReleaseSchema,
    SuggestInputSchema,
    SuggestResultSchema,
    TrackingSchema,
    TripAssignSchema,
    TripDetailSchema,
    TripQuerySchema,
    TripSchema,
    VehicleSchema,
)
from app.modules.logistics.services import releases as svc, views as logistics_views
from app.modules.sales.models import Order


bp = Blueprint("BO – Điều độ (SCR-06, SCR-07)", __name__,
               description="Lệnh xuất kho: Mới → Đã gán xe → Tài xế đã nhận → Đang xuất → Đã xuất kho → Đang giao → Đã giao")


class BoardQuerySchema(CamelSchema):
    date = fields.Date(load_default=None, metadata={"description": "Ngày làm việc (mặc định hôm nay)"})


class ReleaseQuerySchema(CamelSchema):
    status = fields.List(fields.String(), load_default=None)
    warehouse_id = fields.String(load_default=None)
    order_id = fields.String(load_default=None)


@bp.get("/dispatch/board")
@bp.arguments(BoardQuerySchema, location="query")
@bp.response(200, DispatchBoardSchema)
@require_roles("DIEUDO", "TPKD", "GD")
def board(args):
    """Bảng điều độ: đơn chờ lên lệnh theo ngày giao, LXK, lịch xe, cảnh báo giấy tờ xe / tài xế, tồn khả dụng"""
    return logistics_views.dispatch_board(args["date"])


@bp.get("/tracking")
@bp.response(200, TrackingSchema)
@require_roles("DIEUDO", "TPKD", "GD")
def tracking():
    """Theo dõi chuyến: vị trí, trạng thái LXK, PGN chờ đồng bộ (SCR-07)"""
    return logistics_views.tracking()


@bp.get("/releases")
@bp.arguments(ReleaseQuerySchema, location="query")
@bp.response(200, envelope(ReleaseSchema, "ReleaseList"))
@authenticated
def list_releases(args):
    """Danh sách lệnh xuất kho"""
    q = select(ReleaseOrder).order_by(ReleaseOrder.planned_out.desc())
    if args["status"]:
        q = q.where(ReleaseOrder.status.in_(args["status"]))
    if args["warehouse_id"]:
        q = q.where(ReleaseOrder.warehouse_id == args["warehouse_id"])
    if args["order_id"]:
        q = q.where(ReleaseOrder.order_id == args["order_id"])
    return wrap(db.session.scalars(q.limit(500)))


@bp.get("/releases/<release_id>")
@bp.response(200, ReleaseDetailSchema)
@authenticated
def get_release(release_id):
    """Chi tiết lệnh xuất kho kèm PGN và nhật ký"""
    return get_or_404(ReleaseOrder, release_id, "lệnh xuất kho")


@bp.post("/orders/<order_id>/releases")
@bp.arguments(ReleaseCreateSchema)
@bp.response(201, ReleaseDetailSchema)
@require_roles("DIEUDO")
def create_release(data, order_id):
    """Lập LXK từ đơn: kiểm tra tồn khả dụng (LX-R1), tổng lệnh ≤ đặt × (1 + dung sai) (DH-R4), kiểm tra công nợ lần 2 (HM-R2)"""
    o = get_or_404(Order, order_id, "đơn hàng")
    r = svc.create_release(actor(), o, data)
    commit()
    return r


@bp.post("/releases/<release_id>/cancel")
@bp.arguments(ReasonSchema)
@bp.response(200, ReleaseDetailSchema)
@require_roles("DIEUDO")
def cancel_release(data, release_id):
    """Hủy LXK trước khi Đang xuất – trả lại tồn đã giữ, báo tài xế và NV KD (LX-R9)"""
    r = get_or_404(ReleaseOrder, release_id, "lệnh xuất kho")
    svc.cancel_release(actor(), r, data["reason"])
    commit()
    return r


@bp.post("/releases/<release_id>/request-exception")
@bp.arguments(NoteSchema)
@bp.response(200, ReleaseDetailSchema)
@require_roles(*SALES)
def request_exception(data, release_id):
    """Xin GĐ duyệt ngoại lệ cho LXK đang Tạm giữ – công nợ (HM-R3, E12)"""
    r = get_or_404(ReleaseOrder, release_id, "lệnh xuất kho")
    svc.request_release_exception(actor(), r, data["note"])
    commit()
    return r


@bp.patch("/releases/<release_id>/customer-vehicle")
@bp.arguments(CustomerVehicleSchema)
@bp.response(200, ReleaseDetailSchema)
@require_roles("DIEUDO", "THUKHO", "NVKD", "TPKD")
def update_customer_vehicle(data, release_id):
    """Khách nhận tại kho: biển số, tài xế, CCCD, giấy phép hàng nguy hiểm, giấy giới thiệu (BR-BH-17)"""
    r = get_or_404(ReleaseOrder, release_id, "lệnh xuất kho")
    svc.update_customer_vehicle(actor(), r, data)
    commit()
    return r


@bp.post("/trips/suggest-compartments")
@bp.arguments(SuggestInputSchema)
@bp.response(200, SuggestResultSchema)
@require_roles("DIEUDO")
def suggest(data):
    """Gợi ý xếp các dòng LXK vào ngăn theo dung tích (LX-R5)"""
    return {"compartments": svc.suggest_for(data["vehicle_id"], data["release_ids"], data["trip_id"])}


@bp.post("/trips/validate")
@bp.arguments(TripAssignSchema)
@bp.response(200, AssignValidationSchema)
@require_roles("DIEUDO")
def validate_assignment(data):
    """Kiểm tra gán chuyến trước khi lưu: giấy tờ xe, chứng chỉ tài xế, dung tích ngăn, trộn hàng (LX-R3, R4)"""
    return svc.validate_assignment(data)


@bp.post("/trips")
@bp.arguments(TripAssignSchema)
@bp.response(201, TripDetailSchema)
@require_roles("DIEUDO")
def assign_trip(data):
    """Gán chuyến: xe + tài xế + xếp ngăn cho một hoặc nhiều LXK cùng kho. Vi phạm LX-R3/R4 chặn cứng"""
    t = svc.assign_trip(actor(), data)
    commit()
    return t


@bp.get("/trips")
@bp.arguments(TripQuerySchema, location="query")
@bp.response(200, envelope(TripSchema, "TripList"))
@authenticated
def list_trips(args):
    """Danh sách chuyến xe"""
    q = select(Trip).order_by(Trip.planned_out.desc())
    if args["status"]:
        q = q.where(Trip.status.in_(args["status"]))
    if args["date"]:
        start = datetime.combine(args["date"], time.min, tzinfo=VN_TZ)
        q = q.where(Trip.planned_out >= start, Trip.planned_out < start + timedelta(days=1))
    return wrap(db.session.scalars(q.limit(500)))


@bp.get("/trips/<trip_id>")
@bp.response(200, TripDetailSchema)
@authenticated
def get_trip(trip_id):
    """Chi tiết chuyến: xe, tài xế, các LXK và PGN"""
    return get_or_404(Trip, trip_id, "chuyến")


@bp.get("/vehicles")
@bp.response(200, envelope(VehicleSchema, "VehicleList"))
@authenticated
def list_vehicles():
    """Xe bồn, ngăn, giấy tờ và cảnh báo (LX-R3)"""
    return wrap(db.session.scalars(select(Vehicle).order_by(Vehicle.plate)))
