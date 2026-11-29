"""Danh mục và tra cứu dùng chung."""

from marshmallow import Schema, fields, validate

from ..models import ROLE_LABEL
from .base import CamelSchema, IssueSchema


class UserSchema(CamelSchema):
    id = fields.String()
    name = fields.String()
    role = fields.String(metadata={"enum": list(ROLE_LABEL)})
    role_label = fields.Function(lambda u: ROLE_LABEL.get(u.role, u.role))
    title = fields.String()
    phone = fields.String(allow_none=True)
    warehouse_id = fields.String(allow_none=True)


class ProductSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    name = fields.String()
    short = fields.String()
    unit = fields.String()
    group = fields.String(metadata={"enum": ["gasoline", "diesel"]})
    vat_rate = fields.Float()
    bvmt_per_liter = fields.Integer()
    density15 = fields.Float()
    loss_norm_pct = fields.Float()
    color = fields.String()


class TankSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    product_id = fields.String()


class WarehouseSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    name = fields.String()
    region = fields.String()
    address = fields.String()
    x = fields.Float()
    y = fields.Float()
    tanks = fields.List(fields.Nested(TankSchema))
    stock_l15 = fields.Dict(keys=fields.String(), values=fields.Integer(), metadata={"description": "Tồn sổ sách L15"})
    avg_cost = fields.Dict(keys=fields.String(), values=fields.Integer(), metadata={"description": "Giá vốn bình quân"})
    available_l15 = fields.Dict(keys=fields.String(), values=fields.Integer(),
                                metadata={"description": "Tồn khả dụng = tồn sổ sách − đã giữ cho LXK chưa xuất (LX-R1)"})


class WarehouseRefSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    name = fields.String()
    address = fields.String()


class PricePeriodSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    effective_from = fields.DateTime()
    base = fields.Dict(keys=fields.String(), values=fields.Dict(keys=fields.String(), values=fields.Integer()),
                       metadata={"description": "{productId: {V1: giá, V2: giá}} – đ/lít đã gồm thuế"})


class LocationSchema(CamelSchema):
    id = fields.String()
    name = fields.String()
    address = fields.String()
    region = fields.String()
    receiver = fields.String()
    phone = fields.String()
    x = fields.Float()
    y = fields.Float()
    tank_note = fields.String(allow_none=True)


class SalesLockSchema(Schema):
    by = fields.String()
    at = fields.DateTime()
    reason = fields.String()


class DiscountPolicySchema(Schema):
    source = fields.String()
    perLiter = fields.Dict(keys=fields.String(), values=fields.Integer())


class CustomerRefSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    short = fields.String()
    name = fields.String()


class CustomerSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    name = fields.String()
    short = fields.String()
    type = fields.String()
    tax_code = fields.String()
    billing_address = fields.String()
    sales_rep_id = fields.String()
    credit_limit = fields.Integer()
    payment_term_days = fields.Integer()
    prepaid = fields.Boolean()
    sales_lock = fields.Nested(SalesLockSchema, allow_none=True)
    contract_id = fields.String(allow_none=True)
    discount_policy = fields.Nested(DiscountPolicySchema)
    bank_accounts = fields.List(fields.String())
    virtual_account = fields.String(allow_none=True)
    locations = fields.List(fields.Nested(LocationSchema))
    prepaid_balance = fields.Integer()
    pricing_basis = fields.String()
    billing_basis = fields.String()
    auto_invoice = fields.Boolean()
    is_prospect = fields.Boolean()
    auto_dunning = fields.Boolean()


class ContractSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    customer_id = fields.String()
    date_from = fields.DateTime(data_key="from")
    date_to = fields.DateTime(data_key="to")
    committed_liters = fields.Integer()
    delivered_liters = fields.Integer()
    formula = fields.String()


class CompartmentSchema(Schema):
    no = fields.Integer()
    capacity = fields.Integer()


class ExpirySchema(Schema):
    name = fields.String()
    expires = fields.String(metadata={"format": "date-time"})


class VehicleSchema(CamelSchema):
    id = fields.String()
    plate = fields.String()
    model = fields.String()
    compartments = fields.List(fields.Nested(CompartmentSchema))
    docs = fields.List(fields.Nested(ExpirySchema))
    issues = fields.List(fields.Nested(IssueSchema), metadata={"description": "LX-R3: giấy tờ hết hạn, xe đang bận"})


class DriverSchema(CamelSchema):
    id = fields.String()
    user_id = fields.String()
    code = fields.String()
    name = fields.String()
    phone = fields.String()
    on_shift = fields.Boolean()
    certs = fields.List(fields.Nested(ExpirySchema))
    issues = fields.List(fields.Nested(IssueSchema), metadata={"description": "LX-R4: chứng chỉ hết hạn, ngoài ca"})


class VehicleRefSchema(CamelSchema):
    id = fields.String()
    plate = fields.String()
    model = fields.String()
    compartments = fields.List(fields.Nested(CompartmentSchema))


class DriverRefSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    name = fields.String()
    phone = fields.String()


class ExposureSchema(CamelSchema):
    """Dư nợ dự kiến (4.3)."""

    limit = fields.Integer(metadata={"description": "Hạn mức"})
    receivable = fields.Integer(metadata={"description": "Số dư phải thu (HĐ chưa thu)"})
    delivered_not_invoiced = fields.Integer(metadata={"description": "Đã giao, chưa xuất HĐ"})
    approved_undelivered = fields.Integer(metadata={"description": "Đơn đã duyệt, chưa giao"})
    pending = fields.Integer(metadata={"description": "Đơn đang xét"})
    prepaid = fields.Integer(metadata={"description": "Tiền trả trước chưa phân bổ"})
    projected = fields.Integer(metadata={"description": "Dư nợ dự kiến"})
    available = fields.Integer(metadata={"description": "Hạn mức còn lại"})
    over = fields.Integer(metadata={"description": "Số tiền vượt hạn mức"})
    over_pct = fields.Float()


class InvoiceBriefSchema(CamelSchema):
    id = fields.String()
    number = fields.String(allow_none=True)
    date = fields.DateTime()
    due_date = fields.DateTime()
    total = fields.Integer()
    paid = fields.Integer()
    balance = fields.Integer()
    overdue = fields.Boolean()
    overdue_days = fields.Integer()
    status = fields.String()


class PricingLineInputSchema(CamelSchema):
    product_id = fields.String(required=True)
    qty = fields.Integer(required=True, validate=validate.Range(min=1))
    discount = fields.Integer(load_default=None, allow_none=True, validate=validate.Range(min=0),
                              metadata={"description": "đ/lít; bỏ trống = theo chính sách chiết khấu của khách (GIA-R2)"})


class PricingPreviewInputSchema(CamelSchema):
    customer_id = fields.String(required=True)
    location_id = fields.String(load_default=None)
    warehouse_id = fields.String(load_default=None)
    lines = fields.List(fields.Nested(PricingLineInputSchema), required=True, validate=validate.Length(min=1))


class PricedLinePreviewSchema(CamelSchema):
    product_id = fields.String()
    qty = fields.Integer()
    period_code = fields.String()
    base_price = fields.Integer()
    discount = fields.Integer()
    discount_source = fields.String()
    price = fields.Integer()
    amount = fields.Integer()
    below_cost = fields.Boolean()


class PricingPreviewSchema(CamelSchema):
    region = fields.String()
    period_code = fields.String()
    lines = fields.List(fields.Nested(PricedLinePreviewSchema))
    amount = fields.Integer()
    liters = fields.Integer()


class L15QuerySchema(CamelSchema):
    product_id = fields.String(required=True)
    liters = fields.Float(required=True)
    temp_c = fields.Float(required=True)
    density15 = fields.Float(required=True)


class L15Schema(CamelSchema):
    product_id = fields.String()
    liters = fields.Float()
    temp_c = fields.Float()
    density15 = fields.Float()
    vcf = fields.Float()
    l15 = fields.Integer()
