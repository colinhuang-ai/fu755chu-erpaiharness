"""Danh mục: mặt hàng, kho, bảng giá kỳ điều hành, khách hàng, hợp đồng, xe, tài xế."""

from datetime import datetime

from sqlalchemy import BigInteger, Boolean, Float, ForeignKey, Integer, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from ..extensions import db
from .base import JsonType, TZDateTime, id_column


class Product(db.Model):
    __tablename__ = "products"

    id: Mapped[str] = id_column()
    code: Mapped[str] = mapped_column(String(30), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    short: Mapped[str] = mapped_column(String(40))
    unit: Mapped[str] = mapped_column(String(10))
    group: Mapped[str] = mapped_column(String(20))  # gasoline | diesel
    vat_rate: Mapped[float] = mapped_column(Numeric(5, 4, asdecimal=False))
    bvmt_per_liter: Mapped[int] = mapped_column(Integer)
    density15: Mapped[float] = mapped_column(Float)
    loss_norm_pct: Mapped[float] = mapped_column(Numeric(6, 3, asdecimal=False))
    color: Mapped[str] = mapped_column(String(10), default="#888888")


class Warehouse(db.Model):
    __tablename__ = "warehouses"

    id: Mapped[str] = id_column()
    code: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    region: Mapped[str] = mapped_column(String(5))
    address: Mapped[str] = mapped_column(String(255))
    x: Mapped[float] = mapped_column(Float, default=0)
    y: Mapped[float] = mapped_column(Float, default=0)

    tanks: Mapped[list["WarehouseTank"]] = relationship(order_by="WarehouseTank.code")
    stocks: Mapped[list["WarehouseStock"]] = relationship()

    @property
    def stock_l15(self) -> dict[str, int]:
        return {s.product_id: s.stock_l15 for s in self.stocks}

    @property
    def avg_cost(self) -> dict[str, int]:
        return {s.product_id: s.avg_cost for s in self.stocks}

    @property
    def available_l15(self) -> dict[str, int]:
        from ..services import rules

        return {s.product_id: rules.available_stock(self.id, s.product_id) for s in self.stocks}

    def stock_of(self, product_id: str) -> "WarehouseStock | None":
        return next((s for s in self.stocks if s.product_id == product_id), None)


class WarehouseTank(db.Model):
    __tablename__ = "warehouse_tanks"

    id: Mapped[str] = id_column()
    warehouse_id: Mapped[str] = mapped_column(ForeignKey("warehouses.id"), index=True)
    code: Mapped[str] = mapped_column(String(20))
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id"))


class WarehouseStock(db.Model):
    """Tồn sổ sách L15 và giá vốn bình quân theo kho × mặt hàng."""

    __tablename__ = "warehouse_stocks"

    warehouse_id: Mapped[str] = mapped_column(ForeignKey("warehouses.id"), primary_key=True)
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id"), primary_key=True)
    stock_l15: Mapped[int] = mapped_column(BigInteger, default=0)
    avg_cost: Mapped[int] = mapped_column(BigInteger, default=0)  # đ/lít chưa thuế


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


class Vehicle(db.Model):
    __tablename__ = "vehicles"

    id: Mapped[str] = id_column()
    plate: Mapped[str] = mapped_column(String(20), unique=True)
    model: Mapped[str] = mapped_column(String(120))
    compartments: Mapped[list] = mapped_column(JsonType, default=list)  # [{no, capacity}]
    docs: Mapped[list] = mapped_column(JsonType, default=list)  # [{name, expires}]

    @property
    def issues(self) -> list[dict]:
        from ..services import rules

        return rules.vehicle_issues(self)


class Driver(db.Model):
    __tablename__ = "drivers"

    id: Mapped[str] = id_column()
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), unique=True)
    code: Mapped[str] = mapped_column(String(20), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    phone: Mapped[str] = mapped_column(String(20), default="")
    on_shift: Mapped[bool] = mapped_column(Boolean, default=True)
    certs: Mapped[list] = mapped_column(JsonType, default=list)  # [{name, expires}]

    @property
    def issues(self) -> list[dict]:
        from ..services import rules

        return rules.driver_issues(self)
