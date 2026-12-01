"""Hóa đơn, giao dịch thu tiền, phân bổ, nhắc nợ, bút toán (SPEC-BH-10 mục 9, 10, 12)."""

from datetime import datetime

from sqlalchemy import BigInteger, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import HistoryMixin, JsonType, TZDateTime, id_column
from app.extensions import db


ISSUED_INV = ("Đã cấp mã", "Đã gửi khách", "Đã điều chỉnh")


class Invoice(HistoryMixin, db.Model):
    __tablename__ = "invoices"
    __doc_type__ = "invoice"

    id: Mapped[str] = id_column()
    template: Mapped[str] = mapped_column(String(10))  # mẫu số
    symbol: Mapped[str] = mapped_column(String(20))  # ký hiệu
    number: Mapped[str | None] = mapped_column(String(20), index=True)
    cqt_code: Mapped[str | None] = mapped_column(String(60))
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id"), index=True)
    delivery_ids: Mapped[list] = mapped_column(JsonType, default=list)
    date: Mapped[datetime] = mapped_column(TZDateTime)
    due_date: Mapped[datetime] = mapped_column(TZDateTime, index=True)
    total: Mapped[int] = mapped_column(BigInteger, default=0)  # tổng thanh toán
    paid: Mapped[int] = mapped_column(BigInteger, default=0)
    status: Mapped[str] = mapped_column(String(30), index=True)
    error: Mapped[str | None] = mapped_column(Text)
    retries: Mapped[int | None] = mapped_column(Integer)
    adjusts_id: Mapped[str | None] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(TZDateTime)

    lines: Mapped[list["InvoiceLine"]] = relationship(order_by="InvoiceLine.id", cascade="all, delete-orphan")
    order: Mapped["Order"] = relationship(back_populates="invoices")  # noqa: F821
    customer: Mapped["Customer"] = relationship(viewonly=True)  # noqa: F821

    @property
    def balance(self) -> int:
        return self.total - self.paid

    @property
    def overdue(self) -> bool:
        from app.modules.finance import rules as finance_rules

        return finance_rules.is_overdue(self)

    @property
    def overdue_days(self) -> int:
        from app.modules.finance import rules as finance_rules

        return finance_rules.overdue_days(self) if finance_rules.is_overdue(self) else 0


class InvoiceLine(db.Model):
    __tablename__ = "invoice_lines"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    invoice_id: Mapped[str] = mapped_column(ForeignKey("invoices.id", ondelete="CASCADE"), index=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id"))
    qty: Mapped[int] = mapped_column(BigInteger)
    price_incl_vat: Mapped[int] = mapped_column(BigInteger)
    unit_price: Mapped[float] = mapped_column(Numeric(16, 2, asdecimal=False))  # chưa GTGT
    amount: Mapped[int] = mapped_column(BigInteger)  # chưa GTGT
    vat_rate: Mapped[float] = mapped_column(Numeric(5, 4, asdecimal=False))
    vat: Mapped[int] = mapped_column(BigInteger)


class PaymentAllocation(db.Model):
    """Phân bổ tiền vào hóa đơn – nhiều ↔ nhiều (mục 3.2)."""

    __tablename__ = "payment_allocations"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    bank_txn_id: Mapped[str | None] = mapped_column(ForeignKey("bank_txns.id", ondelete="CASCADE"), index=True)
    cash_receipt_id: Mapped[str | None] = mapped_column(
        ForeignKey("cash_receipts.id", ondelete="CASCADE"), index=True
    )
    invoice_id: Mapped[str] = mapped_column(ForeignKey("invoices.id"), index=True)
    amount: Mapped[int] = mapped_column(BigInteger)

    invoice: Mapped["Invoice"] = relationship(viewonly=True)

    @property
    def invoice_number(self) -> str | None:
        return self.invoice.number if self.invoice else None


class BankTxn(db.Model):
    __tablename__ = "bank_txns"

    id: Mapped[str] = id_column()
    bank_ref: Mapped[str] = mapped_column(String(40), unique=True)
    at: Mapped[datetime] = mapped_column(TZDateTime, index=True)
    amount: Mapped[int] = mapped_column(BigInteger)
    from_account: Mapped[str] = mapped_column(String(40), default="")
    from_name: Mapped[str] = mapped_column(String(255), default="")
    content: Mapped[str] = mapped_column(Text, default="")
    to_account: Mapped[str] = mapped_column(String(40), default="")
    status: Mapped[str] = mapped_column(String(30), index=True)
    match_rule: Mapped[int | None] = mapped_column(Integer)
    customer_id: Mapped[str | None] = mapped_column(ForeignKey("customers.id"), index=True)
    overpay: Mapped[int | None] = mapped_column(BigInteger)
    confirmed_by: Mapped[str | None] = mapped_column(String(40))
    note: Mapped[str | None] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    allocations: Mapped[list[PaymentAllocation]] = relationship(
        foreign_keys=[PaymentAllocation.bank_txn_id], cascade="all, delete-orphan"
    )
    customer: Mapped["Customer | None"] = relationship(viewonly=True)  # noqa: F821

    __mapper_args__ = {"version_id_col": version}


class CashReceipt(db.Model):
    __tablename__ = "cash_receipts"

    id: Mapped[str] = id_column()
    no: Mapped[str] = mapped_column(String(30), unique=True)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    amount: Mapped[int] = mapped_column(BigInteger)
    at: Mapped[datetime] = mapped_column(TZDateTime)
    status: Mapped[str] = mapped_column(String(20))
    by_user: Mapped[str] = mapped_column(String(40))

    allocations: Mapped[list[PaymentAllocation]] = relationship(
        foreign_keys=[PaymentAllocation.cash_receipt_id], cascade="all, delete-orphan"
    )


class DunningLog(db.Model):
    __tablename__ = "dunning_logs"

    id: Mapped[str] = id_column()
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    invoice_id: Mapped[str | None] = mapped_column(String(40))
    at: Mapped[datetime] = mapped_column(TZDateTime)
    by_user: Mapped[str] = mapped_column(String(40))
    channel: Mapped[str] = mapped_column(String(20))
    result: Mapped[str] = mapped_column(Text)
    promise_date: Mapped[datetime | None] = mapped_column(TZDateTime)


class JournalEntry(db.Model):
    """Bút toán tự động (mục 12) – chỉ ghi thêm, không sửa."""

    __tablename__ = "journal_entries"

    id: Mapped[str] = id_column()
    at: Mapped[datetime] = mapped_column(TZDateTime, index=True)
    event: Mapped[str] = mapped_column(String(120))
    doc_no: Mapped[str] = mapped_column(String(80))
    debit: Mapped[str] = mapped_column(String(80))
    credit: Mapped[str] = mapped_column(String(80))
    amount: Mapped[int] = mapped_column(BigInteger)
