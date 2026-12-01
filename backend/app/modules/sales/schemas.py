"""Schema kinh doanh: khách hàng, giá, báo giá, đơn hàng, duyệt, pipeline (SCR-01..05, SCR-14)."""

from marshmallow import Schema, fields, validate

from app.core.schemas import CamelSchema, HistorySchema, ListQuerySchema, SlaSchema, VNDateTime
from app.modules.sales import rules as sales_rules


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


RECEIVE_MODES = ["Giao tận nơi", "Nhận tại kho"]


QUOTE_STATUSES = ["Nháp", "Chờ duyệt", "Đã duyệt", "Đã gửi", "Đã chốt", "Khách từ chối", "Hết hiệu lực", "Đã hủy"]


ORDER_STATUSES = ["Nháp", "Chờ duyệt", "Bị trả lại", "Đã duyệt", "Đang thực hiện", "Tạm giữ", "Đã giao đủ",
                  "Đóng thiếu", "Hoàn tất", "Đã hủy"]


# ---------------- Output ----------------
class PricedLineSchema(CamelSchema):
    id = fields.String()
    product_id = fields.String()
    qty = fields.Integer()
    period_code = fields.String()
    base_price = fields.Integer()
    discount = fields.Integer()
    price = fields.Integer(metadata={"description": "Giá bán đã gồm thuế, đ/lít"})


class OrderLineSchema(PricedLineSchema):
    released_qty = fields.Integer(metadata={"description": "Đã lên lệnh"})
    delivered_qty = fields.Integer(metadata={"description": "Đã giao (theo cơ sở tính tiền)"})
    invoiced_qty = fields.Integer(metadata={"description": "Đã xuất HĐ"})


class ProspectSchema(Schema):
    name = fields.String(required=True)
    taxCode = fields.String(load_default="")
    contact = fields.String(load_default="")


class QuoteSchema(CamelSchema):
    id = fields.String()
    no = fields.String()
    customer_id = fields.String()
    customer = fields.Nested(CustomerRefSchema)
    prospect = fields.Nested(ProspectSchema, allow_none=True)
    sales_rep_id = fields.String()
    created_by = fields.String()
    date = fields.DateTime()
    valid_until = fields.DateTime()
    receive_mode = fields.String(metadata={"enum": RECEIVE_MODES})
    location_id = fields.String(allow_none=True)
    warehouse_id = fields.String()
    payment_term = fields.String()
    lines = fields.List(fields.Nested(PricedLineSchema))
    amount = fields.Function(lambda q: sales_rules.doc_amount(q.lines), metadata={"type": "integer"})
    liters = fields.Function(lambda q: sales_rules.doc_liters(q.lines), metadata={"type": "integer"})
    status = fields.String(metadata={"enum": QUOTE_STATUSES})
    sent_via = fields.String(allow_none=True)
    sent_at = fields.DateTime(allow_none=True)
    reject_reason = fields.String(allow_none=True)
    note = fields.String(allow_none=True)
    order_ids = fields.List(fields.String())
    version = fields.Integer(metadata={"description": "Gửi kèm khi sửa để chống ghi đè (NK-R3)"})


class QuoteDetailSchema(QuoteSchema):
    history = fields.List(fields.Nested(HistorySchema))


class ProgressSchema(CamelSchema):
    """Ba chỉ số tiến độ tự tính từ chứng từ con (3.3)."""

    delivery = fields.String(metadata={"enum": ["Chưa giao", "Giao một phần", "Đã giao đủ"]})
    invoice = fields.String(metadata={"enum": ["Chưa xuất", "Xuất một phần", "Đã xuất đủ"]})
    payment = fields.String(metadata={"enum": ["Chưa thu", "Thu một phần", "Đã thu đủ", "Có quá hạn"]})
    ordered = fields.Integer()
    delivered = fields.Integer()
    invoiced = fields.Integer()
    total = fields.Integer()
    paid = fields.Integer()


class OrderSchema(CamelSchema):
    id = fields.String()
    no = fields.String()
    customer_id = fields.String()
    customer = fields.Nested(CustomerRefSchema)
    quote_id = fields.String(allow_none=True)
    contract_id = fields.String(allow_none=True)
    sales_rep_id = fields.String()
    created_by = fields.String()
    date = fields.DateTime()
    delivery_date = fields.DateTime()
    delivery_window = fields.String()
    receive_mode = fields.String(metadata={"enum": RECEIVE_MODES})
    location_id = fields.String(allow_none=True)
    suggested_warehouse_id = fields.String(allow_none=True)
    payment_term = fields.String()
    pricing_basis = fields.String()
    billing_basis = fields.String()
    lines = fields.List(fields.Nested(OrderLineSchema))
    amount = fields.Function(lambda o: sales_rules.doc_amount(o.lines), metadata={"type": "integer"})
    liters = fields.Function(lambda o: sales_rules.doc_liters(o.lines), metadata={"type": "integer"})
    note_for_dispatch = fields.String(allow_none=True)
    status = fields.String(metadata={"enum": ORDER_STATUSES})
    prev_status = fields.String(allow_none=True)
    approval_id = fields.String(allow_none=True)
    approval_condition = fields.String(allow_none=True)
    short_close_reason = fields.String(allow_none=True)
    progress = fields.Nested(ProgressSchema)
    sla = fields.Nested(SlaSchema, allow_none=True)
    version = fields.Integer()


class ViolationSchema(Schema):
    code = fields.String(metadata={"enum": ["DISCOUNT", "CREDIT", "OVERDUE", "LOCKED", "BELOW_COST",
                                            "OVER_TOLERANCE", "PREPAID"]})
    label = fields.String()
    detail = fields.String()
    level = fields.String(metadata={"enum": ["TPKD", "GD"]})


class CheckResultSchema(CamelSchema):
    """Kết quả kiểm tra trước khi gửi (DH-R1 / BG-R2)."""

    auto = fields.Boolean(metadata={"description": "true = không vi phạm, duyệt tự động"})
    violations = fields.List(fields.Nested(ViolationSchema))
    final_level = fields.String(allow_none=True, metadata={"enum": ["TPKD", "GD"]})
    escalated_self = fields.Boolean(metadata={"description": "TP KD tự lập → chuyển thẳng GĐ (DUY-R3)"})
    exposure = fields.Nested(ExposureSchema, allow_none=True)
    overdue = fields.List(fields.Nested(InvoiceBriefSchema))
    verification = fields.Boolean(metadata={"description": "true = đơn đầu của khách mới kênh Sales thị trường, "
                                                           "chờ quản lý kênh xác minh (SPEC-BH-50 KB-R4)"})


class QuoteActionResultSchema(CamelSchema):
    quote = fields.Nested(QuoteDetailSchema)
    check = fields.Nested(CheckResultSchema, allow_none=True)


class OrderActionResultSchema(CamelSchema):
    order = fields.Nested(lambda: OrderDetailSchema())
    check = fields.Nested(CheckResultSchema, allow_none=True)


class DecisionSchema(Schema):
    by = fields.String()
    at = fields.String(metadata={"format": "date-time"})
    action = fields.String(metadata={"enum": ["Duyệt", "Trả lại", "Chuyển cấp"]})
    note = fields.String(allow_none=True)
    condition = fields.String(allow_none=True)


class ApprovalSchema(CamelSchema):
    id = fields.String()
    doc_type = fields.String(metadata={"enum": ["Báo giá", "Đơn hàng", "Lệnh xuất kho"]})
    doc_id = fields.String()
    doc_no = fields.String()
    customer_id = fields.String()
    customer = fields.Nested(CustomerRefSchema)
    requested_by = fields.String()
    requested_at = fields.DateTime()
    violations = fields.List(fields.Nested(ViolationSchema))
    final_level = fields.String()
    current_level = fields.String()
    status = fields.String(metadata={"enum": ["Chờ duyệt", "Đã duyệt", "Trả lại"]})
    decisions = fields.List(fields.Nested(DecisionSchema))
    can_approve = fields.Boolean(metadata={"description": "Người đang đăng nhập có nút Duyệt không (DUY-R2, R3)"})


class PaymentHistorySchema(CamelSchema):
    at = fields.DateTime()
    amount = fields.Integer()
    ref = fields.String()
    channel = fields.String()


class ApprovalDocumentSchema(CamelSchema):
    no = fields.String()
    status = fields.String()
    amount = fields.Integer()
    liters = fields.Integer()
    lines = fields.List(fields.Nested(PricedLineSchema))


class ApprovalContextSchema(CamelSchema):
    """HM-R4: số liệu người duyệt luôn thấy."""

    customer = fields.Nested(CustomerSchema)
    exposure = fields.Nested(ExposureSchema)
    overdue_invoices = fields.List(fields.Nested(InvoiceBriefSchema))
    payments_3m = fields.List(fields.Nested(PaymentHistorySchema), data_key="payments3m")
    document = fields.Nested(ApprovalDocumentSchema, allow_none=True)


class ApprovalCardSchema(ApprovalSchema):
    context = fields.Nested(ApprovalContextSchema)


# ---------------- Input ----------------
class QuoteCreateSchema(CamelSchema):
    customer_id = fields.String(required=True)
    prospect = fields.Nested(ProspectSchema, load_default=None)
    sales_rep_id = fields.String(load_default=None)
    valid_until = VNDateTime(load_default=None, metadata={"description": "Bỏ trống = trước kỳ giá kế tiếp / +2 ngày"})
    receive_mode = fields.String(required=True, validate=validate.OneOf(RECEIVE_MODES))
    location_id = fields.String(load_default=None)
    warehouse_id = fields.String(required=True)
    payment_term = fields.String(load_default=None)
    note = fields.String(load_default=None)
    lines = fields.List(fields.Nested(PricingLineInputSchema), required=True, validate=validate.Length(min=1))


class QuoteUpdateSchema(CamelSchema):
    version = fields.Integer(load_default=None)
    prospect = fields.Nested(ProspectSchema, allow_none=True)
    sales_rep_id = fields.String()
    valid_until = VNDateTime()
    receive_mode = fields.String(validate=validate.OneOf(RECEIVE_MODES))
    location_id = fields.String(allow_none=True)
    warehouse_id = fields.String()
    payment_term = fields.String()
    note = fields.String(allow_none=True)
    lines = fields.List(fields.Nested(PricingLineInputSchema), validate=validate.Length(min=1))


class SendQuoteSchema(CamelSchema):
    via = fields.String(required=True, validate=validate.OneOf(["Zalo", "Email"]))


class RejectQuoteSchema(CamelSchema):
    reason = fields.String(required=True, validate=validate.OneOf(["Giá cao", "Đã mua nơi khác", "Chưa có nhu cầu", "Khác"]))
    note = fields.String(load_default=None)


class OrderCreateSchema(CamelSchema):
    customer_id = fields.String(required=True)
    sales_rep_id = fields.String(load_default=None)
    delivery_date = VNDateTime(required=True, metadata={"description": "Ngày giờ giao yêu cầu (đầu khung giờ)"})
    delivery_window = fields.String(load_default="", metadata={"example": "07:00–11:00"})
    receive_mode = fields.String(required=True, validate=validate.OneOf(RECEIVE_MODES))
    location_id = fields.String(load_default=None)
    suggested_warehouse_id = fields.String(load_default=None)
    note_for_dispatch = fields.String(load_default=None)
    lines = fields.List(fields.Nested(PricingLineInputSchema), required=True, validate=validate.Length(min=1))


class OrderLineEditSchema(CamelSchema):
    id = fields.String(load_default=None, metadata={"description": "Bắt buộc khi sửa đơn đã duyệt"})
    product_id = fields.String(load_default=None)
    qty = fields.Integer(validate=validate.Range(min=0))
    discount = fields.Integer(load_default=None, allow_none=True, validate=validate.Range(min=0))


class OrderUpdateSchema(CamelSchema):
    version = fields.Integer(load_default=None)
    delivery_date = VNDateTime()
    delivery_window = fields.String()
    receive_mode = fields.String(validate=validate.OneOf(RECEIVE_MODES))
    location_id = fields.String(allow_none=True)
    suggested_warehouse_id = fields.String(allow_none=True)
    note_for_dispatch = fields.String(allow_none=True)
    sales_rep_id = fields.String()
    lines = fields.List(fields.Nested(OrderLineEditSchema), validate=validate.Length(min=1))


class RepeatOrderSchema(CamelSchema):
    customer_id = fields.String(required=True)


class ApproveSchema(CamelSchema):
    note = fields.String(load_default=None)
    condition = fields.String(load_default=None, metadata={"example": "Chỉ giao tối đa 20.000 lít"})


class ApproveResultSchema(CamelSchema):
    result = fields.String(metadata={"enum": ["approved", "escalated"]})
    approval = fields.Nested(ApprovalSchema)


class SalesListQuerySchema(ListQuerySchema):
    status = fields.List(fields.String(), load_default=None, metadata={"description": "Lọc nhiều trạng thái"})
    customer_id = fields.String(load_default=None)
    q = fields.String(load_default=None, metadata={"description": "Tìm theo số chứng từ"})
    mine = fields.Boolean(load_default=False, metadata={"description": "Chỉ chứng từ tôi phụ trách"})


class ApprovalQuerySchema(ListQuerySchema):
    status = fields.String(load_default="Chờ duyệt")
    actionable = fields.Boolean(load_default=False, metadata={"description": "Chỉ yêu cầu tôi duyệt được"})


class TimelineItemSchema(CamelSchema):
    doc_type = fields.String()
    doc_id = fields.String()
    doc_no = fields.String()
    status = fields.String()
    holder = fields.String(allow_none=True)
    since = fields.DateTime(allow_none=True)
    minutes_in_status = fields.Integer(allow_none=True)


class OrderDetailSchema(OrderSchema):
    history = fields.List(fields.Nested(HistorySchema))
    releases = fields.List(fields.Nested("ReleaseWithDeliverySchema"))
    trips = fields.List(fields.Nested("TripSchema"))
    invoices = fields.List(fields.Nested("InvoiceSchema"))
    approval = fields.Nested(ApprovalSchema, allow_none=True)
    timeline = fields.List(fields.Nested(TimelineItemSchema))


class PipelineStatusSchema(CamelSchema):
    status = fields.String()
    count = fields.Integer()
    liters = fields.Integer()
    amount = fields.Integer()


class PipelineStepSchema(CamelSchema):
    step = fields.String()
    from_status = fields.String(data_key="from")
    to_status = fields.String(data_key="to")
    samples = fields.Integer()
    avg_minutes = fields.Float(allow_none=True)


class PipelineSchema(CamelSchema):
    """SCR-14: số đơn và lít theo trạng thái; đơn quá thời hạn; thời gian trung bình mỗi bước."""

    by_status = fields.List(fields.Nested(PipelineStatusSchema))
    overdue = fields.List(fields.Nested("OrderSchema"))
    steps = fields.List(fields.Nested(PipelineStepSchema))
