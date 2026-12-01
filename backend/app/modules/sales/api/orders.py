"""SCR-01 (danh sách), SCR-03 (tạo đơn 3 bước), SCR-04 (chi tiết – dòng thời gian) – SPEC-BH-10 mục 6."""

from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.api import check_version, commit
from app.core.auth import SALES, actor, authenticated, current_user, require_roles
from app.core.schemas import ReasonSchema, envelope, wrap
from app.core.services import get_or_404
from app.extensions import db
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import Order
from app.modules.sales.schemas import (
    CheckResultSchema,
    OrderActionResultSchema,
    OrderCreateSchema,
    OrderDetailSchema,
    OrderSchema,
    OrderUpdateSchema,
    RepeatOrderSchema,
    SalesListQuerySchema,
)
from app.modules.sales.scope import ensure_customer_visible, scope_by_sales_rep
from app.modules.sales.services import orders as svc
from app.modules.sales.services.views import order_detail


bp = Blueprint("BO – Đơn hàng (SCR-01, SCR-03, SCR-04)", __name__,
               description="Bước 2: Nháp → Chờ duyệt → Đã duyệt → Đang thực hiện → Đã giao đủ → Hoàn tất (mục 6)")


def _get(order_id: str) -> Order:
    o = get_or_404(Order, order_id, "đơn hàng")
    ensure_customer_visible(o.customer)
    return o


@bp.get("/orders")
@bp.arguments(SalesListQuerySchema, location="query")
@bp.response(200, envelope(OrderSchema, "OrderList"))
@authenticated
def list_orders(args):
    """Danh sách đơn (SCR-01) – mỗi đơn có chỉ số giao, HĐ, thanh toán (3.3)"""
    q = scope_by_sales_rep(select(Order), Order, args["mine"])
    if args["status"]:
        q = q.where(Order.status.in_(args["status"]))
    if args["customer_id"]:
        q = q.where(Order.customer_id == args["customer_id"])
    if args["q"]:
        q = q.where(Order.no.ilike(f"%{args['q']}%"))
    return wrap(db.session.scalars(q.order_by(Order.date.desc()).limit(args["limit"])))


@bp.post("/orders")
@bp.arguments(OrderCreateSchema)
@bp.response(201, OrderDetailSchema)
@require_roles(*SALES)
def create_order(data):
    """Tạo đơn nháp – kế thừa kỳ hạn, cơ sở chốt giá, cơ sở tính tiền từ hồ sơ khách / hợp đồng"""
    o = svc.new_order(actor(), data)
    commit()
    return order_detail(o)


@bp.post("/orders/repeat-last")
@bp.arguments(RepeatOrderSchema)
@bp.response(201, OrderDetailSchema)
@require_roles(*SALES)
def repeat_last(data):
    """Lặp lại đơn gần nhất của khách với giá kỳ hiện hành (DH-R8)"""
    o = svc.repeat_last_order(actor(), data["customer_id"])
    commit()
    return order_detail(o)


@bp.get("/orders/<order_id>")
@bp.response(200, OrderDetailSchema)
@authenticated
def get_order(order_id):
    """Chi tiết đơn – dòng thời gian (SCR-04): LXK, chuyến, PGN, HĐ, người đang giữ, thời gian ở trạng thái"""
    return order_detail(_get(order_id))


@bp.patch("/orders/<order_id>")
@bp.arguments(OrderUpdateSchema)
@bp.response(200, OrderActionResultSchema)
@require_roles(*SALES)
def update_order(data, order_id):
    """Sửa đơn. Sau khi duyệt (DH-R3): giảm SL / đổi ngày / ghi chú không duyệt lại; tăng SL / đổi CK thì kiểm tra lại"""
    o = _get(order_id)
    check_version(o, data.pop("version", None))
    r = svc.update_order(actor(), o, data)
    commit()
    return {"order": order_detail(o), "check": r}


@bp.post("/orders/<order_id>/check")
@bp.response(200, CheckResultSchema)
@authenticated
def check_order(order_id):
    """Xem kết quả kiểm tra hạn mức / nợ quá hạn / chiết khấu / giá vốn trước khi gửi (DH-R1)"""
    return sales_rules.check_order(_get(order_id), current_user().role)


@bp.post("/orders/<order_id>/submit")
@bp.response(200, OrderActionResultSchema)
@require_roles(*SALES)
def submit_order(order_id):
    """Gửi đơn: không vi phạm → Đã duyệt tự động (DH-R2); có vi phạm → Chờ duyệt, một yêu cầu gom mọi lý do"""
    o = _get(order_id)
    r = svc.submit_order(actor(), o)
    commit()
    return {"order": order_detail(o), "check": r}


@bp.post("/orders/<order_id>/short-close")
@bp.arguments(ReasonSchema)
@bp.response(200, OrderDetailSchema)
@require_roles(*SALES)
def short_close(data, order_id):
    """Đóng thiếu phần chưa giao – bắt buộc lý do (DH-R5)"""
    o = _get(order_id)
    svc.short_close_order(actor(), o, data["reason"])
    commit()
    return order_detail(o)


@bp.post("/orders/<order_id>/cancel")
@bp.arguments(ReasonSchema)
@bp.response(200, OrderDetailSchema)
@require_roles(*SALES)
def cancel_order(data, order_id):
    """Hủy đơn – chỉ khi chưa có LXK từ Đang xuất trở đi; đơn đã duyệt cần TP KD (DH-R6)"""
    o = _get(order_id)
    svc.cancel_order(actor(), o, data["reason"])
    commit()
    return order_detail(o)
