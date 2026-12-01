"""SCR-11 Hóa đơn chờ phát hành – SPEC-BH-10 mục 9."""

from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.api import commit
from app.core.auth import INVOICE_ROLES, actor, authenticated, require_roles
from app.core.schemas import envelope, wrap
from app.core.services import get_or_404
from app.extensions import db
from app.modules.finance.models import Invoice
from app.modules.finance.schemas import (
    AdjustInvoiceSchema,
    BatchResultItemSchema,
    FixErrorSchema,
    InvoiceDetailSchema,
    InvoiceQuerySchema,
    InvoiceSchema,
    IssueBatchSchema,
)
from app.modules.finance.services import invoices as svc


bp = Blueprint("BO – Hóa đơn (SCR-11)", __name__,
               description="Nháp → Đã gửi CQT → Đã cấp mã → Đã gửi khách. Nhà cung cấp HĐĐT hiện được giả lập")


@bp.get("/invoices")
@bp.arguments(InvoiceQuerySchema, location="query")
@bp.response(200, envelope(InvoiceSchema, "InvoiceList"))
@authenticated
def list_invoices(args):
    """Danh sách hóa đơn (mặc định mọi trạng thái; SCR-11 dùng status=Nháp&status=Lỗi phát hành)"""
    q = select(Invoice).order_by(Invoice.created_at.desc())
    if args["status"]:
        q = q.where(Invoice.status.in_(args["status"]))
    if args["customer_id"]:
        q = q.where(Invoice.customer_id == args["customer_id"])
    return wrap(db.session.scalars(q.limit(args["limit"])))


@bp.get("/invoices/<invoice_id>")
@bp.response(200, InvoiceDetailSchema)
@authenticated
def get_invoice(invoice_id):
    """Chi tiết / xem trước hóa đơn"""
    return get_or_404(Invoice, invoice_id, "hóa đơn")


@bp.post("/invoices/<invoice_id>/issue")
@bp.response(200, InvoiceDetailSchema)
@require_roles(*INVOICE_ROLES)
def issue(invoice_id):
    """Phát hành: cấp số, mã CQT, ghi Nợ 131 / Có 511, 33311, gửi khách (HD-R4..R6). Chặn PGN đang khiếu nại (HD-R8)"""
    inv = get_or_404(Invoice, invoice_id, "hóa đơn")
    svc.issue_invoice(actor(), inv)
    commit()
    return inv


@bp.post("/invoices/issue-batch")
@bp.arguments(IssueBatchSchema)
@bp.response(200, envelope(BatchResultItemSchema, "IssueBatchResult"))
@require_roles(*INVOICE_ROLES)
def issue_batch(data):
    """Phát hành hàng loạt – HĐ lỗi không ảnh hưởng HĐ khác"""
    out = svc.issue_batch(actor(), data["ids"])
    commit()
    return wrap(out)


@bp.post("/invoices/<invoice_id>/fix-error")
@bp.arguments(FixErrorSchema)
@bp.response(200, InvoiceDetailSchema)
@require_roles(*INVOICE_ROLES)
def fix_error(data, invoice_id):
    """Đánh dấu đã sửa lỗi phát hành để gửi lại (HD-R5)"""
    inv = get_or_404(Invoice, invoice_id, "hóa đơn")
    svc.fix_invoice_error(actor(), inv, data["note"])
    commit()
    return inv


@bp.post("/invoices/<invoice_id>/adjust")
@bp.arguments(AdjustInvoiceSchema)
@bp.response(201, InvoiceDetailSchema)
@require_roles(*INVOICE_ROLES)
def adjust(data, invoice_id):
    """Lập HĐ điều chỉnh tăng / giảm liên kết HĐ gốc (HD-R7, E06). Trả về HĐ điều chỉnh"""
    inv = get_or_404(Invoice, invoice_id, "hóa đơn")
    adj = svc.adjust_invoice(actor(), inv, data["qty_delta"], data["reason"])
    commit()
    return adj
