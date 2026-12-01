"""Khách hàng, hợp đồng, bảng giá kỳ điều hành, báo giá, đơn hàng, yêu cầu duyệt."""

from datetime import datetime

from sqlalchemy import BigInteger, Boolean, Float, ForeignKey, Integer, String, Text, select
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import HistoryMixin, JsonType, TZDateTime, id_column
from app.extensions import db


class PricePeriod(db.Model):
    __tablename__ = "price_periods"

    id: Mapped[str] = id_column()
    code: Mapped[str] = mapped_column(String(30), unique=True)
    effective_from: Mapped[datetime] = mapped_column(TZDateTime, index=True)
    # {productId: {"V1": giá, "V2": giá}} – giá cơ sở đ/lít đã gồm thuế
    base: Mapped[dict] = mapped_column(JsonType)


class Customer(db.Model):
    __tablename__ = "customers"

    id: Mapped[str] = id_column()
    code: Mapped[str] = mapped_column(String(30), unique=True)
    name: Mapped[str] = mapped_column(String(255))
    short: Mapped[str] = mapped_column(String(60))
    type: Mapped[str] = mapped_column(String(30))
    tax_code: Mapped[str] = mapped_column(String(20), default="")
    billing_address: Mapped[str] = mapped_column(String(255), default="")
    sales_rep_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    credit_limit: Mapped[int] = mapped_column(BigInteger, default=0)
    payment_term_days: Mapped[int] = mapped_column(Integer, default=0)
    prepaid: Mapped[bool] = mapped_column(Boolean, default=False)
    sales_lock_by: Mapped[str | None] = mapped_column(String(40))
    sales_lock_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    sales_lock_reason: Mapped[str | None] = mapped_column(Text)
    contract_id: Mapped[str | None] = mapped_column(String(40))
    discount_source: Mapped[str] = mapped_column(String(255), default="")
    discount_per_liter: Mapped[dict] = mapped_column(JsonType, default=dict)  # {productId: đ/lít}
    bank_accounts: Mapped[list] = mapped_column(JsonType, default=list)
    virtual_account: Mapped[str | None] = mapped_column(String(40))
    prepaid_balance: Mapped[int] = mapped_column(BigInteger, default=0)
    pricing_basis: Mapped[str] = mapped_column(String(20), default="Xuất kho")
    billing_basis: Mapped[str] = mapped_column(String(20), default="L15")
    auto_invoice: Mapped[bool] = mapped_column(Boolean, default=False)
    is_prospect: Mapped[bool] = mapped_column(Boolean, default=False)
    auto_dunning: Mapped[bool] = mapped_column(Boolean, default=True)

    locations: Mapped[list["DeliveryLocation"]] = relationship(order_by="DeliveryLocation.id")

    @property
    def sales_lock(self):
        if not self.sales_lock_reason:
            return None
        return {"by": self.sales_lock_by, "at": self.sales_lock_at, "reason": self.sales_lock_reason}

    @property
    def discount_policy(self):
        return {"source": self.discount_source, "perLiter": self.discount_per_liter or {}}

    def location(self, location_id: str | None) -> "DeliveryLocation | None":
        return next((l for l in self.locations if l.id == location_id), None)


class DeliveryLocation(db.Model):
    __tablename__ = "delivery_locations"

    id: Mapped[str] = id_column()
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    name: Mapped[str] = mapped_column(String(255))
    address: Mapped[str] = mapped_column(String(255))
    region: Mapped[str] = mapped_column(String(5))
    receiver: Mapped[str] = mapped_column(String(120), default="")
    phone: Mapped[str] = mapped_column(String(20), default="")
    x: Mapped[float] = mapped_column(Float, default=0)
    y: Mapped[float] = mapped_column(Float, default=0)
    tank_note: Mapped[str | None] = mapped_column(String(255))


class Contract(db.Model):
    __tablename__ = "contracts"

    id: Mapped[str] = id_column()
    code: Mapped[str] = mapped_column(String(30), unique=True)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    date_from: Mapped[datetime] = mapped_column(TZDateTime)
    date_to: Mapped[datetime] = mapped_column(TZDateTime)
    committed_liters: Mapped[int] = mapped_column(BigInteger, default=0)
    delivered_liters: Mapped[int] = mapped_column(BigInteger, default=0)
    formula: Mapped[str] = mapped_column(Text, default="")


class PricedLineMixin:
    """GIA-R3: mỗi dòng lưu đủ mã kỳ giá, giá cơ sở, chiết khấu, giá bán."""

    id: Mapped[str] = id_column()
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id"))
    qty: Mapped[int] = mapped_column(BigInteger)
    period_code: Mapped[str] = mapped_column(String(30))
    base_price: Mapped[int] = mapped_column(BigInteger)
    discount: Mapped[int] = mapped_column(BigInteger, default=0)
    price: Mapped[int] = mapped_column(BigInteger)  # giá bán đã gồm thuế
    position: Mapped[int] = mapped_column(Integer, default=0)
    # Kênh Sales thị trường (SPEC-BH-50 mục 6.1). Null với dòng của đơn nội bộ.
    commission_rate: Mapped[int | None] = mapped_column(BigInteger)  # hoa hồng gốc đ/lít (cách B: biên kênh)
    giveaway: Mapped[int | None] = mapped_column(BigInteger)  # chiết khấu nhường từ hoa hồng, đ/lít (đã gồm trong discount)
    commission_unit: Mapped[float | None] = mapped_column(Float)  # hoa hồng còn lại đ/lít sau nhường
    policy_code: Mapped[str | None] = mapped_column(String(30))


class Quote(HistoryMixin, db.Model):
    __tablename__ = "quotes"
    __doc_type__ = "quote"

    id: Mapped[str] = id_column()
    no: Mapped[str] = mapped_column(String(30), unique=True)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    prospect: Mapped[dict | None] = mapped_column(JsonType)  # {name, taxCode, contact}
    sales_rep_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    created_by: Mapped[str] = mapped_column(String(40))
    date: Mapped[datetime] = mapped_column(TZDateTime)
    valid_until: Mapped[datetime] = mapped_column(TZDateTime)
    receive_mode: Mapped[str] = mapped_column(String(20))
    location_id: Mapped[str | None] = mapped_column(String(40))
    warehouse_id: Mapped[str] = mapped_column(ForeignKey("warehouses.id"))
    payment_term: Mapped[str] = mapped_column(String(60))
    status: Mapped[str] = mapped_column(String(30), index=True)
    sent_via: Mapped[str | None] = mapped_column(String(10))
    sent_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    reject_reason: Mapped[str | None] = mapped_column(Text)
    note: Mapped[str | None] = mapped_column(Text)
    # Kênh bán (SPEC-BH-50 mục 6.1): null = Nội bộ
    channel: Mapped[str | None] = mapped_column(String(20), index=True)
    partner_id: Mapped[str | None] = mapped_column(String(40), index=True)
    internal_owner_id: Mapped[str | None] = mapped_column(String(40))

    customer: Mapped["Customer"] = relationship(viewonly=True)  # noqa: F821
    lines: Mapped[list["QuoteLine"]] = relationship(
        order_by="QuoteLine.position", cascade="all, delete-orphan"
    )

    @property
    def order_ids(self) -> list[str]:
        return list(db.session.scalars(select(Order.id).where(Order.quote_id == self.id).order_by(Order.date)))


class QuoteLine(PricedLineMixin, db.Model):
    __tablename__ = "quote_lines"

    quote_id: Mapped[str] = mapped_column(ForeignKey("quotes.id", ondelete="CASCADE"), index=True)


class Order(HistoryMixin, db.Model):
    __tablename__ = "orders"
    __doc_type__ = "order"

    id: Mapped[str] = id_column()
    no: Mapped[str] = mapped_column(String(30), unique=True)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    quote_id: Mapped[str | None] = mapped_column(ForeignKey("quotes.id"), index=True)
    contract_id: Mapped[str | None] = mapped_column(String(40))
    sales_rep_id: Mapped[str] = mapped_column(ForeignKey("users.id"), index=True)
    created_by: Mapped[str] = mapped_column(String(40))
    date: Mapped[datetime] = mapped_column(TZDateTime)
    delivery_date: Mapped[datetime] = mapped_column(TZDateTime, index=True)
    delivery_window: Mapped[str] = mapped_column(String(30), default="")
    receive_mode: Mapped[str] = mapped_column(String(20))
    location_id: Mapped[str | None] = mapped_column(String(40))
    suggested_warehouse_id: Mapped[str | None] = mapped_column(ForeignKey("warehouses.id"))
    payment_term: Mapped[str] = mapped_column(String(60))
    pricing_basis: Mapped[str] = mapped_column(String(20))
    billing_basis: Mapped[str] = mapped_column(String(20))
    note_for_dispatch: Mapped[str | None] = mapped_column(Text)
    status: Mapped[str] = mapped_column(String(30), index=True)
    prev_status: Mapped[str | None] = mapped_column(String(30))
    approval_id: Mapped[str | None] = mapped_column(String(40))
    approval_condition: Mapped[str | None] = mapped_column(Text)
    short_close_reason: Mapped[str | None] = mapped_column(Text)
    # Kênh bán (SPEC-BH-50 mục 6.1): null = Nội bộ
    channel: Mapped[str | None] = mapped_column(String(20), index=True)
    partner_id: Mapped[str | None] = mapped_column(String(40), index=True)
    internal_owner_id: Mapped[str | None] = mapped_column(String(40))

    customer: Mapped["Customer"] = relationship(viewonly=True)  # noqa: F821
    lines: Mapped[list["OrderLine"]] = relationship(
        order_by="OrderLine.position", cascade="all, delete-orphan", back_populates="order"
    )
    releases: Mapped[list["ReleaseOrder"]] = relationship(  # noqa: F821
        order_by="ReleaseOrder.planned_out", back_populates="order"
    )
    invoices: Mapped[list["Invoice"]] = relationship(  # noqa: F821
        order_by="Invoice.created_at", back_populates="order"
    )

    @property
    def progress(self) -> dict:
        from app.modules.sales import rules as sales_rules

        return sales_rules.order_progress(self)

    @property
    def sla(self):
        from app.modules.sales import rules as sales_rules

        return sales_rules.order_sla(self)

    def line(self, line_id: str) -> "OrderLine | None":
        return next((l for l in self.lines if l.id == line_id), None)


class OrderLine(PricedLineMixin, db.Model):
    __tablename__ = "order_lines"

    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), index=True)
    order: Mapped[Order] = relationship(back_populates="lines")

    @property
    def released_qty(self) -> int:
        from app.modules.sales import rules as sales_rules

        return sales_rules.released_qty(self.order, self.product_id)

    @property
    def delivered_qty(self) -> int:
        from app.modules.sales import rules as sales_rules

        return sales_rules.delivered_qty(self.order, self.product_id, self.order.billing_basis)

    @property
    def invoiced_qty(self) -> int:
        from app.modules.sales import rules as sales_rules

        return sales_rules.invoiced_qty(self.order, self.product_id)


class ApprovalRequest(db.Model):
    """DUY-R1: một chứng từ một yêu cầu duyệt, gom mọi lý do vi phạm."""

    __tablename__ = "approval_requests"

    id: Mapped[str] = id_column()
    doc_type: Mapped[str] = mapped_column(String(20))  # Báo giá | Đơn hàng | Lệnh xuất kho
    doc_id: Mapped[str] = mapped_column(String(40), index=True)
    doc_no: Mapped[str] = mapped_column(String(30))
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"))
    requested_by: Mapped[str] = mapped_column(String(40))
    requested_at: Mapped[datetime] = mapped_column(TZDateTime)
    violations: Mapped[list] = mapped_column(JsonType, default=list)  # [{code,label,detail,level}]
    final_level: Mapped[str] = mapped_column(String(10))
    current_level: Mapped[str] = mapped_column(String(10))
    status: Mapped[str] = mapped_column(String(20), index=True)
    decisions: Mapped[list] = mapped_column(JsonType, default=list)  # [{by,at,action,note,condition}]

    customer: Mapped["Customer"] = relationship(viewonly=True)  # noqa: F821
