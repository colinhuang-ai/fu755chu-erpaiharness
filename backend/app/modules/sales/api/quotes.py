"""SCR-01 (danh sách), SCR-02 (tạo báo giá nhanh) – SPEC-BH-10 mục 5."""

from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.api import check_version, commit
from app.core.auth import SALES, actor, authenticated, current_user, require_roles
from app.core.schemas import envelope, wrap
from app.core.services import get_or_404
from app.extensions import db
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import Quote
from app.modules.sales.schemas import (
    CheckResultSchema,
    OrderDetailSchema,
    QuoteActionResultSchema,
    QuoteCreateSchema,
    QuoteDetailSchema,
    QuoteSchema,
    QuoteUpdateSchema,
    RejectQuoteSchema,
    SalesListQuerySchema,
    SendQuoteSchema,
)
from app.modules.sales.scope import ensure_customer_visible, scope_by_sales_rep
from app.modules.sales.services import quotes as svc
from app.modules.sales.services.views import order_detail


bp = Blueprint("BO – Báo giá (SCR-01, SCR-02)", __name__,
               description="Bước 1: Nháp → Chờ duyệt → Đã duyệt → Đã gửi → Đã chốt (mục 5)")


def _get(quote_id: str) -> Quote:
    q = get_or_404(Quote, quote_id, "báo giá")
    ensure_customer_visible(q.customer)
    return q


@bp.get("/quotes")
@bp.arguments(SalesListQuerySchema, location="query")
@bp.response(200, envelope(QuoteSchema, "QuoteList"))
@authenticated
def list_quotes(args):
    """Danh sách báo giá (SCR-01) – lọc trạng thái, khách, tìm theo số"""
    q = scope_by_sales_rep(select(Quote), Quote, args["mine"])
    if args["status"]:
        q = q.where(Quote.status.in_(args["status"]))
    if args["customer_id"]:
        q = q.where(Quote.customer_id == args["customer_id"])
    if args["q"]:
        q = q.where(Quote.no.ilike(f"%{args['q']}%"))
    return wrap(db.session.scalars(q.order_by(Quote.date.desc()).limit(args["limit"])))


@bp.post("/quotes")
@bp.arguments(QuoteCreateSchema)
@bp.response(201, QuoteDetailSchema)
@require_roles(*SALES)
def create_quote(data):
    """Tạo báo giá nháp – giá cơ sở tự điền theo kỳ điều hành và vùng (BG-R1)"""
    q = svc.new_quote(actor(), data)
    commit()
    return q


@bp.get("/quotes/<quote_id>")
@bp.response(200, QuoteDetailSchema)
@authenticated
def get_quote(quote_id):
    """Chi tiết báo giá kèm nhật ký"""
    return _get(quote_id)


@bp.patch("/quotes/<quote_id>")
@bp.arguments(QuoteUpdateSchema)
@bp.response(200, QuoteDetailSchema)
@require_roles(*SALES)
def update_quote(data, quote_id):
    """Sửa báo giá Nháp (gửi kèm `version` để chống ghi đè – NK-R3)"""
    q = _get(quote_id)
    check_version(q, data.pop("version", None))
    svc.update_quote(actor(), q, data)
    commit()
    return q


@bp.post("/quotes/<quote_id>/check")
@bp.response(200, CheckResultSchema)
@authenticated
def check_quote(quote_id):
    """Xem trước lý do cần duyệt (chiết khấu vượt mức, giá dưới vốn – BG-R2)"""
    return sales_rules.check_quote(_get(quote_id), current_user().role)


@bp.post("/quotes/<quote_id>/submit")
@bp.response(200, QuoteActionResultSchema)
@require_roles(*SALES)
def submit_quote(quote_id):
    """Gửi duyệt / Hoàn tất: Nháp → Chờ duyệt (có vi phạm) hoặc Đã duyệt"""
    q = _get(quote_id)
    r = svc.submit_quote(actor(), q)
    commit()
    return {"quote": q, "check": r}


@bp.post("/quotes/<quote_id>/send")
@bp.arguments(SendQuoteSchema)
@bp.response(200, QuoteDetailSchema)
@require_roles(*SALES)
def send_quote(data, quote_id):
    """Gửi khách qua Zalo / Email (BG-R4). Chưa duyệt thì không gửi được"""
    q = _get(quote_id)
    svc.send_quote(actor(), q, data["via"])
    commit()
    return q


@bp.post("/quotes/<quote_id>/won")
@bp.response(201, OrderDetailSchema)
@require_roles(*SALES)
def quote_won(quote_id):
    """Khách chốt → tạo đơn nháp kế thừa dòng và giá (BG-R5). Trả về đơn mới"""
    q = _get(quote_id)
    o = svc.quote_won(actor(), q)
    commit()
    return order_detail(o)


@bp.post("/quotes/<quote_id>/reject")
@bp.arguments(RejectQuoteSchema)
@bp.response(200, QuoteDetailSchema)
@require_roles(*SALES)
def reject_quote(data, quote_id):
    """Khách từ chối – bắt buộc lý do (BG-R6)"""
    q = _get(quote_id)
    reason = data["reason"] + (f": {data['note']}" if data.get("note") else "")
    svc.quote_rejected(actor(), q, reason)
    commit()
    return q


@bp.post("/quotes/<quote_id>/cancel")
@bp.response(200, QuoteDetailSchema)
@require_roles(*SALES)
def cancel_quote(quote_id):
    """Hủy báo giá chưa gửi khách"""
    q = _get(quote_id)
    svc.cancel_quote(actor(), q)
    commit()
    return q


@bp.post("/quotes/<quote_id>/copy")
@bp.response(201, QuoteDetailSchema)
@require_roles(*SALES)
def copy_quote(quote_id):
    """Sao chép thành báo giá mới với giá kỳ hiện hành (BG-R3)"""
    q = svc.copy_quote(actor(), _get(quote_id))
    commit()
    return q
