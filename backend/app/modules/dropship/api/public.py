"""Form yêu cầu báo giá qua link / QR giới thiệu – khách mở, không đăng nhập (KB-R10, KB-R11)."""

from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.api import commit
from app.extensions import db
from app.modules.dropship.schemas import MessageSchema, ReferralInfoSchema, ReferralRequestSchema
from app.modules.dropship.services import selling
from app.modules.inventory.models import Product


bp = Blueprint("Sales thị trường – link giới thiệu", __name__,
               description="Công khai, không cần X-User-Id. Không lộ thông tin nội bộ ngoài tên Sales giới thiệu")


@bp.get("/r/<code>")
@bp.response(200, ReferralInfoSchema)
def referral_info(code):
    """Thông tin hiển thị trên form: người giới thiệu, danh mục mặt hàng"""
    p = selling.partner_by_ref(code)
    return {"partner_name": p.name, "partner_phone": p.phone,
            "products": [{"id": x.id, "name": x.short} for x in db.session.scalars(select(Product).order_by(Product.id))]}


@bp.post("/r/<code>")
@bp.arguments(ReferralRequestSchema)
@bp.response(201, MessageSchema)
def referral_request(data, code):
    """Gửi yêu cầu báo giá → đăng ký khách cho Sales, kiểm tra trùng (BV-R1)"""
    out = selling.referral_request(code, data)
    commit()
    return out


blueprints = [(bp, "/api/dropship/public")]
