"""Báo giá, đơn hàng, yêu cầu duyệt (SPEC-BH-10 mục 4.4, 5, 6)."""

from datetime import datetime

from sqlalchemy import BigInteger, ForeignKey, Integer, String, Text, select
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..extensions import db
from .base import HistoryMixin, JsonType, TZDateTime, id_column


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
        from ..services import rules

        return rules.order_progress(self)

    @property
    def sla(self):
        from ..services import rules

        return rules.order_sla(self)

    def line(self, line_id: str) -> "OrderLine | None":
        return next((l for l in self.lines if l.id == line_id), None)


class OrderLine(PricedLineMixin, db.Model):
    __tablename__ = "order_lines"

    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id", ondelete="CASCADE"), index=True)
    order: Mapped[Order] = relationship(back_populates="lines")

    @property
    def released_qty(self) -> int:
        from ..services import rules

        return rules.released_qty(self.order, self.product_id)

    @property
    def delivered_qty(self) -> int:
        from ..services import rules

        return rules.delivered_qty(self.order, self.product_id, self.order.billing_basis)

    @property
    def invoiced_qty(self) -> int:
        from ..services import rules

        return rules.invoiced_qty(self.order, self.product_id)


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
