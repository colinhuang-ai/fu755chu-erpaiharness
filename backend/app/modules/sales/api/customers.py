"""Khách hàng, thẻ công nợ, bảng giá kỳ điều hành, tính giá trước khi lưu."""

from flask_smorest import Blueprint
from marshmallow import fields
from sqlalchemy import or_, select

from app.core.auth import authenticated, current_user
from app.core.schemas import CamelSchema, envelope, wrap
from app.core.services import get_or_404
from app.extensions import db
from app.modules.finance import rules as finance_rules
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import Contract, Customer, PricePeriod
from app.modules.sales.schemas import (
    ContractSchema,
    CustomerSchema,
    ExposureSchema,
    InvoiceBriefSchema,
    PricePeriodSchema,
    PricingPreviewInputSchema,
    PricingPreviewSchema,
)
from app.modules.sales.scope import ensure_customer_visible


bp = Blueprint("BO – Khách hàng & giá", __name__,
               description="Khách hàng, thẻ công nợ, bảng giá kỳ điều hành, tính giá (SCR-02/03)")


class CustomerQuerySchema(CamelSchema):
    q = fields.String(load_default=None, metadata={"description": "Tìm theo mã, tên, MST"})


class PricePeriodsSchema(CamelSchema):
    active = fields.Nested(PricePeriodSchema, allow_none=True)
    upcoming = fields.Nested(PricePeriodSchema, allow_none=True)
    items = fields.List(fields.Nested(PricePeriodSchema))


class CustomerCreditSchema(CamelSchema):
    """Thẻ công nợ khách ở đầu màn tạo đơn (SCR-03, mục 6.1)."""

    customer = fields.Nested(CustomerSchema)
    contract = fields.Nested(ContractSchema, allow_none=True)
    exposure = fields.Nested(ExposureSchema)
    overdue_invoices = fields.List(fields.Nested(InvoiceBriefSchema))


@bp.get("/price-periods")
@bp.response(200, PricePeriodsSchema)
@authenticated
def list_price_periods():
    """Bảng giá kỳ điều hành: kỳ đang hiệu lực, kỳ kế tiếp, lịch sử (GIA-R1)"""
    return {"active": sales_rules.active_period(), "upcoming": sales_rules.upcoming_period(),
            "items": db.session.scalars(select(PricePeriod).order_by(PricePeriod.effective_from.desc()))}


@bp.get("/customers")
@bp.arguments(CustomerQuerySchema, location="query")
@bp.response(200, envelope(CustomerSchema, "CustomerList"))
@authenticated
def list_customers(args):
    """Khách hàng (NV KD chỉ thấy khách mình phụ trách)"""
    q = select(Customer).order_by(Customer.code)
    if current_user().role == "NVKD":
        q = q.where(Customer.sales_rep_id == current_user().id)
    if args["q"]:
        like = f"%{args['q']}%"
        q = q.where(or_(Customer.code.ilike(like), Customer.name.ilike(like), Customer.short.ilike(like),
                        Customer.tax_code.ilike(like)))
    return wrap(db.session.scalars(q))


@bp.get("/customers/<customer_id>")
@bp.response(200, CustomerCreditSchema)
@authenticated
def get_customer(customer_id):
    """Hồ sơ khách + thẻ công nợ: hạn mức, dư nợ dự kiến, hạn mức còn lại, HĐ quá hạn"""
    c = get_or_404(Customer, customer_id, "khách hàng")
    ensure_customer_visible(c)
    return {"customer": c, "contract": db.session.get(Contract, c.contract_id) if c.contract_id else None,
            "exposure": finance_rules.exposure(c), "overdue_invoices": finance_rules.overdue_invoices(c.id)}


@bp.post("/pricing/preview")
@bp.arguments(PricingPreviewInputSchema)
@bp.response(200, PricingPreviewSchema)
@authenticated
def pricing_preview(data):
    """Tính giá trước khi lưu (SCR-02/03): giá cơ sở theo vùng, chiết khấu, cảnh báo dưới giá vốn"""
    c = get_or_404(Customer, data["customer_id"], "khách hàng")
    region = sales_rules.region_for(c, data["location_id"], data["warehouse_id"])
    out, period_code = [], None
    for it in data["lines"]:
        disc = sales_rules.discount_for(c, it["product_id"])
        discount = it["discount"] if it["discount"] is not None else disc["value"]
        pl = sales_rules.price_line(it["product_id"], region, discount, it["qty"])
        period_code = pl["period_code"]

        class _L:  # đối tượng tạm cho below_cost
            product_id, price = pl["product_id"], pl["price"]

        out.append({**pl, "discount_source": disc["source"] if it["discount"] is None else "Nhập tay",
                    "amount": pl["qty"] * pl["price"],
                    "below_cost": sales_rules.below_cost(_L, data["warehouse_id"]) if data["warehouse_id"] else False})
    return {"region": region, "period_code": period_code, "lines": out,
            "amount": sum(x["amount"] for x in out), "liters": sum(x["qty"] for x in out)}
