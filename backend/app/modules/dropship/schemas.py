"""Schema kênh Sales thị trường (SPEC-BH-50)."""

from marshmallow import Schema, fields, validate

from app.core.schemas import CamelSchema, HistorySchema, VNDateTime


PARTNER_KINDS = ["Cá nhân", "Tổ chức"]
CUSTOMER_TYPES = ["Đại lý", "Cửa hàng xăng dầu", "Khách công nghiệp"]


# ---------------- Sales thị trường ----------------
class PolicyRefSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    name = fields.String()
    method = fields.String()


class PartnerSchema(CamelSchema):
    """Hồ sơ Sales thị trường (mục 4.1). Ảnh CCCD / chân dung không trả về API (BM-R4)."""

    id = fields.String()
    code = fields.String()
    user_id = fields.String()
    kind = fields.String(metadata={"enum": PARTNER_KINDS})
    name = fields.String()
    id_no = fields.String()
    tax_code = fields.String()
    phone = fields.String()
    email = fields.String()
    bank_account = fields.String()
    bank_name = fields.String()
    region = fields.String()
    tier = fields.String()
    policy_id = fields.String(allow_none=True)
    policy = fields.Nested(PolicyRefSchema, allow_none=True)
    manager_id = fields.String(allow_none=True)
    related_tax_codes = fields.List(fields.String())
    not_employee = fields.Boolean()
    data_consent = fields.Boolean()
    kyc_photos = fields.Boolean()
    status = fields.String()
    review_note = fields.String(allow_none=True)
    contract_version = fields.String(allow_none=True)
    contract_signed_at = fields.DateTime(allow_none=True)
    referral_code = fields.String()
    pending_bank = fields.Dict(allow_none=True)
    suspend_reason = fields.String(allow_none=True)
    terminated_at = fields.DateTime(allow_none=True)
    receivable = fields.Integer()
    created_at = fields.DateTime()


class PartnerDetailSchema(PartnerSchema):
    flags = fields.List(fields.Dict(), metadata={"description": "Cảnh báo trùng (ST-R1) – chỉ nội bộ"})
    history = fields.List(fields.Nested(HistorySchema))
    missing = fields.List(fields.String())


class PartnerMeSchema(PartnerDetailSchema):
    """Hồ sơ nhìn từ app Sales – không có cảnh báo trùng nội bộ."""

    class Meta:
        exclude = ("flags",)


class SignupSchema(CamelSchema):
    phone = fields.String(required=True, validate=validate.Length(min=9))
    name = fields.String(required=True, validate=validate.Length(min=2))
    kind = fields.String(load_default="Cá nhân", validate=validate.OneOf(PARTNER_KINDS))
    otp = fields.String(required=True, metadata={"description": "OTP giả lập: 6 chữ số bất kỳ"})


class ProfileInputSchema(CamelSchema):
    kind = fields.String(validate=validate.OneOf(PARTNER_KINDS))
    name = fields.String()
    id_no = fields.String()
    tax_code = fields.String()
    email = fields.String()
    bank_account = fields.String()
    bank_name = fields.String()
    region = fields.String()
    related_tax_codes = fields.List(fields.String())
    not_employee = fields.Boolean()
    data_consent = fields.Boolean()
    kyc_photos = fields.Boolean(metadata={"description": "Đã chụp CCCD hai mặt + chân dung trên app"})


class OtpSchema(CamelSchema):
    otp = fields.String(required=True)


class BankChangeSchema(CamelSchema):
    account = fields.String(required=True)
    bank_name = fields.String(required=True)
    otp = fields.String(required=True)


class ReviewSchema(CamelSchema):
    action = fields.String(required=True, validate=validate.OneOf(["approve", "request_more", "reject"]))
    note = fields.String(load_default=None)
    policy_id = fields.String(load_default=None)
    tier = fields.String(load_default=None)


class SuspendSchema(CamelSchema):
    reason = fields.String(required=True)
    fraud = fields.Boolean(load_default=False)


class DecideSchema(CamelSchema):
    approve = fields.Boolean(required=True)
    note = fields.String(load_default=None)


class AssignSchema(CamelSchema):
    policy_id = fields.String(load_default=None)
    tier = fields.String(load_default=None)


# ---------------- Đăng ký khách ----------------
class ContactSchema(Schema):
    name = fields.String(required=True)
    title = fields.String(load_default="")
    phone = fields.String(required=True)


class PlaceSchema(Schema):
    address = fields.String(required=True)
    region = fields.String(load_default="V1", validate=validate.OneOf(["V1", "V2"]))
    x = fields.Float(load_default=50)
    y = fields.Float(load_default=50)


class DemandSchema(Schema):
    productId = fields.String(load_default=None)
    litersPerMonth = fields.Integer(load_default=0)
    currentSupplier = fields.String(load_default="")
    fromReferral = fields.Boolean()


class RegistrationInputSchema(CamelSchema):
    tax_code = fields.String(required=True)
    name = fields.String(required=True)
    customer_type = fields.String(load_default="Đại lý", validate=validate.OneOf(CUSTOMER_TYPES))
    contact = fields.Nested(ContactSchema, required=True)
    location = fields.Nested(PlaceSchema, required=True)
    demand = fields.Nested(DemandSchema, load_default=dict)
    evidence = fields.List(fields.String(), load_default=list)


class RegistrationSchema(CamelSchema):
    """Đăng ký khách – nhìn từ nội bộ (có lý do chặn, cảnh báo)."""

    id = fields.String()
    no = fields.String()
    partner_id = fields.String()
    partner_code = fields.Function(lambda r: r.partner.code if r.partner else None)
    partner_name = fields.Function(lambda r: r.partner.name if r.partner else None)
    customer_id = fields.String(allow_none=True)
    tax_code = fields.String()
    name = fields.String()
    customer_type = fields.String()
    contact = fields.Dict()
    location = fields.Dict()
    demand = fields.Dict()
    evidence = fields.List(fields.String())
    source = fields.String()
    status = fields.String()
    block_reason = fields.String(allow_none=True)
    warnings = fields.List(fields.String())
    reject_reason = fields.String(allow_none=True)
    registered_at = fields.DateTime()
    approved_at = fields.DateTime(allow_none=True)
    first_delivery_at = fields.DateTime(allow_none=True)
    protect_until = fields.DateTime(allow_none=True)
    extended = fields.Boolean()
    ended_at = fields.DateTime(allow_none=True)
    end_reason = fields.String(allow_none=True)
    verified_at = fields.DateTime(allow_none=True)
    verification = fields.Dict(allow_none=True)
    dispute = fields.Dict(allow_none=True)
    history = fields.List(fields.Nested(HistorySchema))


class RegistrationListSchema(RegistrationSchema):
    class Meta:
        exclude = ("history",)


class TaxCheckSchema(CamelSchema):
    tax_code = fields.String(required=True)


class LoginSchema(CamelSchema):
    phone = fields.String(required=True)
    otp = fields.String(required=True)


class MyRegistrationSchema(CamelSchema):
    """Đăng ký khách – nhìn từ app Sales (không lộ người phụ trách, BV-R1)."""

    id = fields.String()
    no = fields.String()
    name = fields.String()
    tax_code = fields.String()
    customer_type = fields.String()
    status = fields.String()
    source = fields.String()
    registered_at = fields.DateTime()
    protect_until = fields.DateTime(allow_none=True)
    days_left = fields.Integer(allow_none=True)
    customer_id = fields.String(allow_none=True)
    message = fields.String(allow_none=True)
    debt = fields.Dict(allow_none=True)
    locations = fields.List(fields.Dict())
    verified = fields.Boolean()
    contact = fields.Dict()
    demand = fields.Dict()


class RejectSchema(CamelSchema):
    reason = fields.String(required=True, validate=validate.Length(min=1))


class DisputeOpenSchema(CamelSchema):
    claim = fields.String(required=True)


class DisputeDecideSchema(CamelSchema):
    decision = fields.String(required=True, validate=validate.OneOf(["keep", "transfer", "end"]))
    note = fields.String(required=True)
    to_partner_id = fields.String(load_default=None)


class VerifySchema(CamelSchema):
    called = fields.Boolean(load_default=False, metadata={"description": "Đã gọi xác nhận qua số tra cứu độc lập"})
    profile = fields.Boolean(load_default=False, metadata={"description": "Đã hoàn thiện hồ sơ khách (BR-BH-30)"})
    license = fields.Boolean(load_default=False, metadata={"description": "Đã kiểm tra GCN đủ điều kiện (cửa hàng / thương nhân)"})
    passed = fields.Boolean(load_default=True)
    note = fields.String(load_default=None)


# ---------------- Báo giá / đơn qua kênh ----------------
class ChannelLineInputSchema(CamelSchema):
    product_id = fields.String(required=True)
    qty = fields.Integer(required=True, validate=validate.Range(min=1))
    giveaway = fields.Integer(load_default=0, validate=validate.Range(min=0),
                              metadata={"description": "Chiết khấu nhường từ hoa hồng, đ/lít (KB-R2)"})


class ChannelQuoteInputSchema(CamelSchema):
    customer_id = fields.String(required=True)
    location_id = fields.String(load_default=None)
    note = fields.String(load_default=None)
    lines = fields.List(fields.Nested(ChannelLineInputSchema), required=True, validate=validate.Length(min=1))


class ChannelOrderInputSchema(ChannelQuoteInputSchema):
    delivery_date = VNDateTime(required=True)
    delivery_window = fields.String(load_default=None)


class SendSchema(CamelSchema):
    via = fields.String(load_default="Zalo", validate=validate.OneOf(["Zalo", "Email"]))


class ChannelLineSchema(CamelSchema):
    id = fields.String()
    product_id = fields.String()
    qty = fields.Integer()
    period_code = fields.String()
    base_price = fields.Integer()
    discount = fields.Integer()
    price = fields.Integer()
    commission_rate = fields.Integer(allow_none=True)
    giveaway = fields.Integer(allow_none=True)
    commission_unit = fields.Float(allow_none=True)
    policy_code = fields.String(allow_none=True)


class ChannelDocSchema(CamelSchema):
    """Báo giá / đơn nhìn từ app Sales: không có giá vốn, kho xuất, tài xế, biển số (KB-R8, NT-5)."""

    id = fields.String()
    no = fields.String()
    customer_id = fields.String()
    customer_name = fields.Function(lambda d: d.customer.short if d.customer else None)
    date = fields.DateTime()
    valid_until = fields.DateTime()
    delivery_date = fields.DateTime()
    delivery_window = fields.String()
    location_id = fields.String(allow_none=True)
    payment_term = fields.String()
    status = fields.String()
    sent_via = fields.String(allow_none=True)
    note = fields.String(allow_none=True)
    lines = fields.List(fields.Nested(ChannelLineSchema))
    amount = fields.Function(lambda d: sum(l.qty * l.price for l in d.lines))
    commission = fields.Function(lambda d: round(sum(l.qty * float(l.commission_unit or 0) for l in d.lines)),
                                 metadata={"description": "Hoa hồng dự kiến – không in lên chứng từ gửi khách"})
    history = fields.List(fields.Nested(HistorySchema))


class ChannelDocListSchema(ChannelDocSchema):
    class Meta:
        exclude = ("history",)


class ChannelActionResultSchema(CamelSchema):
    doc = fields.Nested(ChannelDocSchema)
    check = fields.Dict(allow_none=True)


class ChannelTrackingSchema(CamelSchema):
    order = fields.Nested(ChannelDocSchema)
    events = fields.List(fields.Dict())
    shipments = fields.List(fields.Dict())
    invoices = fields.List(fields.Dict())
    progress = fields.Dict()


class PricingQuerySchema(CamelSchema):
    customer_id = fields.String(required=True)
    location_id = fields.String(load_default=None)


# ---------------- Hoa hồng ----------------
class EntrySchema(CamelSchema):
    id = fields.String()
    partner_id = fields.String()
    kind = fields.String()
    customer_id = fields.String(allow_none=True)
    customer_name = fields.Method("_customer")
    order_id = fields.String(allow_none=True)
    order_no = fields.Method("_order")
    invoice_id = fields.String(allow_none=True)
    invoice_number = fields.Method("_invoice")
    invoice_due = fields.Method("_due")
    product_id = fields.String(allow_none=True)
    qty = fields.Integer()
    unit = fields.Float()
    base_amount = fields.Integer()
    late_factor = fields.Float(allow_none=True)
    late_days = fields.Integer(allow_none=True)
    amount = fields.Integer()
    status = fields.String()
    reason = fields.String(allow_none=True)
    statement_id = fields.String(allow_none=True)
    created_at = fields.DateTime()
    eligible_at = fields.DateTime(allow_none=True)
    paid_at = fields.DateTime(allow_none=True)

    def _customer(self, e):
        from app.extensions import db
        from app.modules.sales.models import Customer

        c = db.session.get(Customer, e.customer_id) if e.customer_id else None
        return c.short if c else None

    def _order(self, e):
        from app.extensions import db
        from app.modules.sales.models import Order

        o = db.session.get(Order, e.order_id) if e.order_id else None
        return o.no if o else None

    def _inv(self, e):
        from app.extensions import db
        from app.modules.finance.models import Invoice

        return db.session.get(Invoice, e.invoice_id) if e.invoice_id else None

    def _invoice(self, e):
        i = self._inv(e)
        return i.number if i else None

    def _due(self, e):
        i = self._inv(e)
        return i.due_date.isoformat() if i else None


class EntryQuerySchema(CamelSchema):
    status = fields.String(load_default=None)
    partner_id = fields.String(load_default=None)


class StatementSchema(CamelSchema):
    id = fields.String()
    no = fields.String()
    partner_id = fields.String()
    partner_code = fields.Function(lambda s: s.partner.code if s.partner else None)
    partner_name = fields.Function(lambda s: s.partner.name if s.partner else None)
    partner_kind = fields.Function(lambda s: s.partner.kind if s.partner else None)
    period = fields.String()
    status = fields.String()
    commission = fields.Integer()
    clawback = fields.Integer()
    carry_in = fields.Integer()
    gross = fields.Integer()
    tax = fields.Integer()
    net = fields.Integer()
    created_at = fields.DateTime()
    confirm_due = fields.DateTime(allow_none=True)
    confirmed_at = fields.DateTime(allow_none=True)
    confirm_note = fields.String(allow_none=True)
    disputes = fields.List(fields.Dict())
    approval_step = fields.String(allow_none=True)
    approvals = fields.List(fields.Dict())
    paid_at = fields.DateTime(allow_none=True)
    payout_ref = fields.String(allow_none=True)


class StatementDetailSchema(StatementSchema):
    entries = fields.List(fields.Nested(EntrySchema))
    history = fields.List(fields.Nested(HistorySchema))


class StatementDisputeSchema(CamelSchema):
    entry_id = fields.String(required=True)
    note = fields.String(required=True)


class StatementConfirmSchema(CamelSchema):
    otp = fields.String(required=True, metadata={"description": "Xác thực hai lớp khi xác nhận bảng (BM-R1)"})
    note = fields.String(load_default=None)


class DisputeAnswerSchema(CamelSchema):
    entry_id = fields.String(required=True)
    result = fields.String(required=True, validate=validate.OneOf(["keep", "adjust", "void"]))
    answer = fields.String(required=True)
    amount = fields.Integer(load_default=None)


class GenerateSchema(CamelSchema):
    period = fields.String(required=True, validate=validate.Regexp(r"^\d{4}-\d{2}$"), metadata={"example": "2026-11"})


class IdsSchema(CamelSchema):
    ids = fields.List(fields.String(), required=True, validate=validate.Length(min=1))


class BatchResultSchema(CamelSchema):
    id = fields.String()
    ok = fields.Boolean()
    status = fields.String(allow_none=True)
    result = fields.String(allow_none=True)
    error = fields.String(allow_none=True)


# ---------------- Chính sách ----------------
class PolicySchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    name = fields.String()
    method = fields.String(metadata={"enum": ["A", "B"]})
    rates = fields.Dict()
    share_pct = fields.Float()
    tier_threshold = fields.Integer()
    tier_bonus = fields.Integer()
    new_customer_bonus = fields.Integer()
    new_customer_min_liters = fields.Integer()
    effective_from = fields.DateTime()
    status = fields.String()
    version_no = fields.Integer()
    created_by = fields.String()
    approved_by = fields.String(allow_none=True)
    approved_at = fields.DateTime(allow_none=True)
    note = fields.String(allow_none=True)


class PolicyInputSchema(CamelSchema):
    code = fields.String()
    name = fields.String(required=True)
    method = fields.String(load_default="A", validate=validate.OneOf(["A", "B"]))
    rates = fields.Dict(keys=fields.String(), values=fields.Integer(), required=True)
    share_pct = fields.Float(load_default=80)
    tier_threshold = fields.Integer(load_default=0)
    tier_bonus = fields.Integer(load_default=0)
    new_customer_bonus = fields.Integer(load_default=0)
    new_customer_min_liters = fields.Integer(load_default=0)
    effective_from = VNDateTime(load_default=None)
    note = fields.String(load_default=None)


class PolicyUpdateSchema(PolicyInputSchema):
    name = fields.String()
    rates = fields.Dict(keys=fields.String(), values=fields.Integer())


# ---------------- Link giới thiệu (công khai) ----------------
class ReferralInfoSchema(CamelSchema):
    partner_name = fields.String()
    partner_phone = fields.String()
    products = fields.List(fields.Dict())


class ReferralRequestSchema(CamelSchema):
    name = fields.String(required=True)
    tax_code = fields.String(required=True)
    customer_type = fields.String(load_default="Đại lý", validate=validate.OneOf(CUSTOMER_TYPES))
    contact_name = fields.String(load_default="")
    phone = fields.String(required=True)
    product_id = fields.String(required=True)
    liters = fields.Integer(load_default=0)
    address = fields.String(required=True)
    region = fields.String(load_default="V1", validate=validate.OneOf(["V1", "V2"]))


class MessageSchema(CamelSchema):
    ok = fields.Boolean()
    message = fields.String()
