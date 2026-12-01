"""SCR-10 Biên bản hao hụt / khiếu nại – SPEC-BH-10 GN-R2..R5, E05."""

from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.api import commit
from app.core.auth import actor, authenticated, require_roles
from app.core.schemas import envelope, wrap
from app.core.services import get_or_404
from app.extensions import db
from app.modules.logistics.models import DeliveryNote, LossReport
from app.modules.logistics.schemas import (
    ConcludeLossSchema,
    DeliveryDetailSchema,
    LossQuerySchema,
    LossReportDetailSchema,
    LossReportSchema,
    ResolveComplaintSchema,
)
from app.modules.logistics.services import deliveries as svc


bp = Blueprint("BO – Hao hụt, khiếu nại (SCR-10)", __name__,
               description="Biên bản hao hụt: Mở → Đã xác định lỗi → Đóng; khiếu nại số lượng chặn hóa đơn đến khi chốt số")


def _detail(lr: LossReport) -> LossReport:
    lr.delivery = db.session.get(DeliveryNote, lr.delivery_id)
    return lr


@bp.get("/loss-reports")
@bp.arguments(LossQuerySchema, location="query")
@bp.response(200, envelope(LossReportSchema, "LossReportList"))
@authenticated
def list_loss_reports(args):
    """Danh sách biên bản hao hụt / khiếu nại số lượng"""
    q = select(LossReport).order_by(LossReport.opened_at.desc())
    if args["kind"]:
        q = q.where(LossReport.kind == args["kind"])
    if args["status"]:
        q = q.where(LossReport.status.in_(args["status"]))
    return wrap(db.session.scalars(q.limit(500)))


@bp.get("/loss-reports/<report_id>")
@bp.response(200, LossReportDetailSchema)
@authenticated
def get_loss_report(report_id):
    """Chi tiết: số liệu xuất – giao, niêm chì, ảnh, kết luận"""
    return _detail(get_or_404(LossReport, report_id, "biên bản"))


@bp.post("/loss-reports/<report_id>/resolve-complaint")
@bp.arguments(ResolveComplaintSchema)
@bp.response(200, LossReportDetailSchema)
@require_roles("NVKD", "TPKD", "DIEUDO")
def resolve_complaint(data, report_id):
    """Chốt số với khách sau khiếu nại → PGN Đã xác nhận, sinh HĐ với số đã chốt (E05)"""
    lr = get_or_404(LossReport, report_id, "biên bản")
    svc.resolve_complaint(actor(), lr, data["agreed_l15"], data["conclusion"])
    commit()
    return _detail(lr)


@bp.post("/loss-reports/<report_id>/conclude")
@bp.arguments(ConcludeLossSchema)
@bp.response(200, LossReportDetailSchema)
@require_roles("THUKHO", "DIEUDO", "GD")
def conclude(data, report_id):
    """Xác định nguyên nhân hao hụt: khách quan / lỗi cá nhân (GN-R2)"""
    lr = get_or_404(LossReport, report_id, "biên bản")
    svc.conclude_loss(actor(), lr, data)
    commit()
    return _detail(lr)


@bp.post("/loss-reports/<report_id>/close")
@bp.response(200, LossReportDetailSchema)
@require_roles("THUKHO", "GD")
def close(report_id):
    """Duyệt biên bản, ghi bút toán hao hụt vượt định mức (1388 hoặc 632)"""
    lr = get_or_404(LossReport, report_id, "biên bản")
    svc.close_loss(actor(), lr)
    commit()
    return _detail(lr)


@bp.get("/deliveries/<delivery_id>")
@bp.response(200, DeliveryDetailSchema)
@authenticated
def get_delivery(delivery_id):
    """Chi tiết phiếu giao nhận"""
    return get_or_404(DeliveryNote, delivery_id, "phiếu giao nhận")
