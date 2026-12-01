"""Hóa đơn, thu tiền, công nợ, bút toán (SCR-11..13)."""

from marshmallow import fields, validate

from app.core.schemas import CamelSchema, HistorySchema, ListQuerySchema, VNDateTime
from app.modules.sales.schemas import CustomerRefSchema, CustomerSchema, ExposureSchema, InvoiceBriefSchema


INVOICE_STATUSES = ["Nháp", "Đã gửi CQT", "Lỗi phát hành", "Đã cấp mã", "Đã gửi khách", "Đã điều chỉnh",
                    "Bị thay thế", "Đã hủy nháp"]


TXN_STATUSES = ["Mới", "Tự khớp", "Gợi ý", "Chưa xác định", "Đã hạch toán", "Không thuộc bán hàng"]


class InvoiceLineSchema(CamelSchema):
    product_id = fields.String()
    qty = fields.Integer()
    price_incl_vat = fields.Integer()
    unit_price = fields.Float(metadata={"description": "Đơn giá chưa GTGT"})
    amount = fields.Integer(metadata={"description": "Thành tiền chưa GTGT"})
    vat_rate = fields.Float()
    vat = fields.Integer()


class InvoiceSchema(CamelSchema):
    id = fields.String()
    template = fields.String()
    symbol = fields.String()
    number = fields.String(allow_none=True)
    cqt_code = fields.String(allow_none=True)
    customer_id = fields.String()
    customer = fields.Nested(CustomerRefSchema)
    order_id = fields.String()
    order_no = fields.Function(lambda i: i.order.no if i.order else None)
    delivery_ids = fields.List(fields.String())
    date = fields.DateTime()
    due_date = fields.DateTime()
    lines = fields.List(fields.Nested(InvoiceLineSchema))
    total = fields.Integer()
    paid = fields.Integer()
    balance = fields.Integer()
    overdue = fields.Boolean()
    overdue_days = fields.Integer()
    status = fields.String(metadata={"enum": INVOICE_STATUSES})
    error = fields.String(allow_none=True)
    retries = fields.Integer(allow_none=True)
    adjusts_id = fields.String(allow_none=True)
    created_at = fields.DateTime()
    version = fields.Integer()


class InvoiceDetailSchema(InvoiceSchema):
    history = fields.List(fields.Nested(HistorySchema))


class AllocationSchema(CamelSchema):
    invoice_id = fields.String(required=True)
    invoice_number = fields.String(dump_only=True, allow_none=True)
    amount = fields.Integer(required=True, validate=validate.Range(min=0))


class BankTxnSchema(CamelSchema):
    id = fields.String()
    bank_ref = fields.String()
    at = fields.DateTime()
    amount = fields.Integer()
    from_account = fields.String()
    from_name = fields.String()
    content = fields.String()
    to_account = fields.String()
    status = fields.String(metadata={"enum": TXN_STATUSES})
    match_rule = fields.Integer(allow_none=True, metadata={"description": "Quy tắc khớp 1–4 (bảng 10.2)"})
    customer_id = fields.String(allow_none=True)
    customer = fields.Nested(CustomerRefSchema, allow_none=True)
    allocations = fields.List(fields.Nested(AllocationSchema))
    overpay = fields.Integer(allow_none=True, metadata={"description": "Tiền thừa → trả trước (TT-R3)"})
    confirmed_by = fields.String(allow_none=True)
    note = fields.String(allow_none=True)
    version = fields.Integer()


class CashReceiptSchema(CamelSchema):
    id = fields.String()
    no = fields.String()
    customer_id = fields.String()
    amount = fields.Integer()
    at = fields.DateTime()
    status = fields.String()
    allocations = fields.List(fields.Nested(AllocationSchema))
    by = fields.String(attribute="by_user")


class CashReceiptResultSchema(CamelSchema):
    receipt = fields.Nested(CashReceiptSchema)
    warnings = fields.List(fields.String())


class DunningSchema(CamelSchema):
    id = fields.String()
    customer_id = fields.String()
    invoice_id = fields.String(allow_none=True)
    at = fields.DateTime()
    by = fields.String(attribute="by_user")
    channel = fields.String()
    result = fields.String()
    promise_date = fields.DateTime(allow_none=True)


class JournalSchema(CamelSchema):
    id = fields.String()
    at = fields.DateTime()
    event = fields.String()
    doc_no = fields.String()
    debit = fields.String()
    credit = fields.String()
    amount = fields.Integer()


class DebtSummarySchema(CamelSchema):
    """Một dòng trong danh sách công nợ khách (SCR-13)."""

    customer = fields.Nested(CustomerRefSchema)
    sales_rep_id = fields.String()
    credit_limit = fields.Integer()
    exposure = fields.Nested(ExposureSchema)
    overdue_count = fields.Integer()
    overdue_amount = fields.Integer()
    due_soon_count = fields.Integer(metadata={"description": "HĐ đến hạn trong 7 ngày"})
    sales_lock = fields.Boolean()


class DebtDetailSchema(CamelSchema):
    customer = fields.Nested(CustomerSchema)
    exposure = fields.Nested(ExposureSchema)
    open_invoices = fields.List(fields.Nested(InvoiceBriefSchema))
    dunning = fields.List(fields.Nested(DunningSchema))


class BankSyncItemSchema(CamelSchema):
    txn = fields.Nested(BankTxnSchema)
    released = fields.List(fields.String(), metadata={"description": "LXK được giải phóng hạn mức (HM-R5)"})


class BatchResultItemSchema(CamelSchema):
    id = fields.String()
    ok = fields.Boolean()
    number = fields.String(allow_none=True)
    error = fields.String(allow_none=True)


class SuggestAllocationSchema(CamelSchema):
    allocations = fields.List(fields.Nested(AllocationSchema))
    overpay = fields.Integer()


# ---------------- Input ----------------
class IssueBatchSchema(CamelSchema):
    ids = fields.List(fields.String(), required=True, validate=validate.Length(min=1))


class FixErrorSchema(CamelSchema):
    note = fields.String(required=True, validate=validate.Length(min=1))


class AdjustInvoiceSchema(CamelSchema):
    qty_delta = fields.Integer(required=True, metadata={"description": "Âm = điều chỉnh giảm (E06)"})
    reason = fields.String(required=True, validate=validate.Length(min=1))


class BankTxnInputSchema(CamelSchema):
    bank_ref = fields.String(required=True)
    at = VNDateTime(required=True)
    amount = fields.Integer(required=True, validate=validate.Range(min=1))
    from_account = fields.String(load_default="")
    from_name = fields.String(load_default="")
    content = fields.String(load_default="")
    to_account = fields.String(load_default="")


class BankImportSchema(CamelSchema):
    txns = fields.List(fields.Nested(BankTxnInputSchema), required=True, validate=validate.Length(min=1))
    auto_match = fields.Boolean(load_default=True, metadata={"description": "Chạy tự khớp ngay sau khi nhận"})


class ConfirmTxnSchema(CamelSchema):
    customer_id = fields.String(required=True)
    allocations = fields.List(fields.Nested(AllocationSchema), load_default=list)
    save_account = fields.Boolean(load_default=False, metadata={"description": "Lưu STK người chuyển cho khách"})


class SuggestQuerySchema(CamelSchema):
    customer_id = fields.String(required=True)


class CashReceiptInputSchema(CamelSchema):
    customer_id = fields.String(required=True)
    amount = fields.Integer(required=True, validate=validate.Range(min=1))
    allocations = fields.List(fields.Nested(AllocationSchema), load_default=list)


class DunningInputSchema(CamelSchema):
    invoice_id = fields.String(load_default=None)
    channel = fields.String(required=True, validate=validate.OneOf(["Gọi điện", "Zalo", "Gặp trực tiếp"]))
    result = fields.String(required=True, validate=validate.Length(min=1))
    promise_date = VNDateTime(load_default=None, metadata={"description": "Khách hẹn ngày trả"})


class SalesLockInputSchema(CamelSchema):
    lock = fields.Boolean(required=True)
    reason = fields.String(load_default=None)


class AutoDunningInputSchema(CamelSchema):
    enabled = fields.Boolean(required=True)


class InvoiceQuerySchema(ListQuerySchema):
    status = fields.List(fields.String(), load_default=None)
    customer_id = fields.String(load_default=None)


class BankQuerySchema(ListQuerySchema):
    status = fields.List(fields.String(), load_default=None,
                         metadata={"description": "Tab Gợi ý / Chưa xác định / Đã hạch toán"})


class JournalQuerySchema(ListQuerySchema):
    doc_no = fields.String(load_default=None)
