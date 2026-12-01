"""Mặt hàng, kho, bể, tồn kho."""

from sqlalchemy import BigInteger, Float, ForeignKey, Integer, Numeric, String
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import id_column
from app.extensions import db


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
        from app.modules.inventory import rules as inventory_rules

        return {s.product_id: inventory_rules.available_stock(self.id, s.product_id) for s in self.stocks}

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
