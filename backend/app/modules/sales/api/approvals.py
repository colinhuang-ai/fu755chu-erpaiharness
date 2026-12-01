"""SCR-05 Hộp duyệt – SPEC-BH-10 mục 4.4 (ma trận duyệt), HM-R4, DUY-R1..R6."""

from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.api import commit
from app.core.auth import APPROVERS, actor, authenticated, current_user, require_roles
from app.core.schemas import ReasonSchema, envelope, wrap
from app.core.services import get_or_404
from app.extensions import db
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import ApprovalRequest
from app.modules.sales.schemas import ApprovalCardSchema, ApprovalQuerySchema, ApproveResultSchema, ApproveSchema
from app.modules.sales.services import approvals as svc


bp = Blueprint("BO – Duyệt (SCR-05)", __name__,
               description="Thẻ yêu cầu duyệt với hạn mức, dư nợ dự kiến, mức vượt, HĐ quá hạn, lịch sử thanh toán 3 tháng")


def _card(ap: ApprovalRequest) -> ApprovalRequest:
    u = current_user()
    ap.can_approve = sales_rules.can_approve(u.role, u.id, ap)
    ap.context = svc.approval_context(ap)
    return ap


@bp.get("/approvals")
@bp.arguments(ApprovalQuerySchema, location="query")
@bp.response(200, envelope(ApprovalCardSchema, "ApprovalList"))
@authenticated
def list_approvals(args):
    """Hộp duyệt – mặc định các yêu cầu Chờ duyệt; `actionable=true` chỉ lấy yêu cầu tôi duyệt được"""
    q = select(ApprovalRequest).order_by(ApprovalRequest.requested_at.desc()).limit(args["limit"])
    if args["status"]:
        q = q.where(ApprovalRequest.status == args["status"])
    cards = [_card(ap) for ap in db.session.scalars(q)]
    if args["actionable"]:
        cards = [c for c in cards if c.can_approve]
    return wrap(cards)


@bp.get("/approvals/<approval_id>")
@bp.response(200, ApprovalCardSchema)
@authenticated
def get_approval(approval_id):
    """Chi tiết một yêu cầu duyệt (HM-R4)"""
    return _card(get_or_404(ApprovalRequest, approval_id, "yêu cầu duyệt"))


@bp.post("/approvals/<approval_id>/approve")
@bp.arguments(ApproveSchema)
@bp.response(200, ApproveResultSchema)
@require_roles(*APPROVERS)
def approve(data, approval_id):
    """Duyệt (có thể kèm điều kiện). TP KD duyệt khi cấp cuối là GĐ → chuyển GĐ (DUY-R2)"""
    ap = get_or_404(ApprovalRequest, approval_id, "yêu cầu duyệt")
    result = svc.approve(actor(), ap, data["note"], data["condition"])
    commit()
    return {"result": result, "approval": _card(ap)}


@bp.post("/approvals/<approval_id>/return")
@bp.arguments(ReasonSchema)
@bp.response(200, ApprovalCardSchema)
@require_roles(*APPROVERS)
def return_approval(data, approval_id):
    """Từ chối / trả lại – bắt buộc lý do (DUY-R4)"""
    ap = get_or_404(ApprovalRequest, approval_id, "yêu cầu duyệt")
    svc.return_approval(actor(), ap, data["reason"])
    commit()
    return _card(ap)
