"""SCR-08 Xuất kho (máy tính bảng thủ kho) – SPEC-BH-10 LX-R7, R8, R10, GN-R8."""

from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.api import commit
from app.core.auth import actor, current_user, require_roles
from app.core.errors import ApiError
from app.core.services import ActionError, get_or_404
from app.extensions import db
from app.modules.inventory.models import Warehouse
from app.modules.logistics.models import DeliveryNote, ReleaseOrder
from app.modules.logistics.schemas import (
    DeliveryDetailSchema,
    DeliverySubmitSchema,
    ExportResultSchema,
    FinishExportSchema,
    ReleaseDetailSchema,
    WarehouseQueueQuerySchema,
    WarehouseQueueSchema,
)
from app.modules.logistics.services import deliveries, releases
from app.modules.logistics.services.views import warehouse_queue


bp = Blueprint("BO – Xuất kho (SCR-08)", __name__,
               description="Quét QR lệnh, nhập số đo theo ngăn, tính L15, niêm chì, ký hai bên; khách nhận tại kho ký PGN")


@bp.get("/warehouse/queue")
@bp.arguments(WarehouseQueueQuerySchema, location="query")
@bp.response(200, WarehouseQueueSchema)
@require_roles("THUKHO", "DIEUDO")
def queue(args):
    """Hàng chờ xuất của kho: lệnh tài xế đã nhận, đang xuất, khách nhận tại kho; PGN nhận tại kho chờ ký"""
    wid = args["warehouse_id"] or current_user().warehouse_id
    if not wid:
        raise ApiError("Chọn kho (warehouseId)", status=400)
    return warehouse_queue(get_or_404(Warehouse, wid, "kho"))


@bp.get("/warehouse/releases/by-no/<path:release_no>")
@bp.response(200, ReleaseDetailSchema)
@require_roles("THUKHO", "DIEUDO")
def by_no(release_no):
    """Tra lệnh theo số (quét QR lệnh)"""
    r = db.session.scalars(select(ReleaseOrder).where(ReleaseOrder.no == release_no)).first()
    if r is None:
        raise ApiError(f"Không tìm thấy lệnh {release_no}", status=404, code="not_found")
    return r


@bp.post("/releases/<release_id>/start-export")
@bp.response(200, ReleaseDetailSchema)
@require_roles("THUKHO")
def start_export(release_id):
    """Bắt đầu xuất: đúng xe, đúng tài xế; nhận tại kho thì kiểm tra phương tiện, giấy tờ (LX-R10)"""
    r = get_or_404(ReleaseOrder, release_id, "lệnh xuất kho")
    releases.start_export(actor(), r)
    commit()
    return r


@bp.post("/releases/<release_id>/finish-export")
@bp.arguments(FinishExportSchema)
@bp.response(200, ExportResultSchema)
@require_roles("THUKHO")
def finish_export(data, release_id):
    """Chốt xuất: tính VCF/L15 theo ngăn, đủ niêm chì; lệch quá dung sai phải có lý do. Trừ tồn, bút toán 157/156,
    chốt giá (GIA-R4), tự sinh PGN (LX-R8)"""
    r = get_or_404(ReleaseOrder, release_id, "lệnh xuất kho")
    g = releases.finish_export(actor(), r, data["readings"], data["valve_seal"], data["reason_if_off"])
    commit()
    return {"release": r, "delivery": g}


@bp.post("/warehouse/deliveries/<delivery_id>/submit")
@bp.arguments(DeliverySubmitSchema)
@bp.response(200, DeliveryDetailSchema)
@require_roles("THUKHO")
def submit_pickup(data, delivery_id):
    """Khách nhận tại kho ký PGN ngay tại kho (bước 4 rút gọn, GN-R8: số giao = số thực xuất)"""
    g = get_or_404(DeliveryNote, delivery_id, "phiếu giao nhận")
    if g.release.trip_id is not None:
        raise ActionError("Phiếu này giao bằng xe công ty – tài xế xác nhận trên app tài xế")
    deliveries.submit_delivery(actor(), g, data, offline=data.pop("offline", False))
    commit()
    return g
