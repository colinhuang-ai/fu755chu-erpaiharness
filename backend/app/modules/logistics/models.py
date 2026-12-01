"""Xe bồn, lệnh xuất kho, chuyến xe, phiếu giao nhận, biên bản hao hụt."""

from datetime import datetime

from sqlalchemy import BigInteger, Boolean, ForeignKey, Numeric, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import HistoryMixin, JsonType, TZDateTime, id_column
from app.extensions import db


LIVE_RELEASE = ("Mới", "Tạm giữ – công nợ", "Đã gán xe", "Tài xế đã nhận", "Đang xuất", "Đã xuất kho", "Đang giao", "Đã giao")


RESERVING = ("Mới", "Tạm giữ – công nợ", "Đã gán xe", "Tài xế đã nhận", "Đang xuất")


class Vehicle(db.Model):
    __tablename__ = "vehicles"

    id: Mapped[str] = id_column()
    plate: Mapped[str] = mapped_column(String(20), unique=True)
    model: Mapped[str] = mapped_column(String(120))
    compartments: Mapped[list] = mapped_column(JsonType, default=list)  # [{no, capacity}]
    docs: Mapped[list] = mapped_column(JsonType, default=list)  # [{name, expires}]

    @property
    def issues(self) -> list[dict]:
        from app.modules.logistics import rules as logistics_rules

        return logistics_rules.vehicle_issues(self)


class ReleaseOrder(HistoryMixin, db.Model):
    __tablename__ = "release_orders"
    __doc_type__ = "release"

    id: Mapped[str] = id_column()
    no: Mapped[str] = mapped_column(String(40), unique=True)
    order_id: Mapped[str] = mapped_column(ForeignKey("orders.id"), index=True)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    location_id: Mapped[str | None] = mapped_column(String(40))
    warehouse_id: Mapped[str] = mapped_column(ForeignKey("warehouses.id"), index=True)
    planned_out: Mapped[datetime] = mapped_column(TZDateTime, index=True)
    trip_id: Mapped[str | None] = mapped_column(ForeignKey("trips.id"), index=True)
    # Nhận tại kho: {plate, driver, idNo, permit, letter}
    customer_vehicle: Mapped[dict | None] = mapped_column(JsonType)
    # Số liệu thực xuất theo ngăn: [{no, productId, meterStart, meterEnd, liters, tempC, density15, vcf, l15, seal}]
    readings: Mapped[list | None] = mapped_column(JsonType)
    valve_seal: Mapped[str | None] = mapped_column(String(40))
    exported_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    export_period_code: Mapped[str | None] = mapped_column(String(30))
    status: Mapped[str] = mapped_column(String(30), index=True)
    hold_reason: Mapped[str | None] = mapped_column(Text)
    reject_reason: Mapped[str | None] = mapped_column(Text)

    customer: Mapped["Customer"] = relationship(viewonly=True)  # noqa: F821
    lines: Mapped[list["ReleaseLine"]] = relationship(
        order_by="ReleaseLine.id", cascade="all, delete-orphan", back_populates="release"
    )
    order: Mapped["Order"] = relationship(back_populates="releases")  # noqa: F821
    trip: Mapped["Trip | None"] = relationship(back_populates="releases")
    delivery: Mapped["DeliveryNote | None"] = relationship(back_populates="release", uselist=False)

    @property
    def sla(self):
        from app.modules.logistics import rules as logistics_rules

        return logistics_rules.release_sla(self)

    @property
    def location(self):
        return self.customer.location(self.location_id) if self.customer else None

    @property
    def export_l15(self) -> int:
        return sum(x["l15"] for x in (self.readings or []))


class ReleaseLine(db.Model):
    __tablename__ = "release_lines"

    id: Mapped[str] = id_column()
    release_id: Mapped[str] = mapped_column(ForeignKey("release_orders.id", ondelete="CASCADE"), index=True)
    order_line_id: Mapped[str] = mapped_column(ForeignKey("order_lines.id"))
    product_id: Mapped[str] = mapped_column(ForeignKey("products.id"))
    qty: Mapped[int] = mapped_column(BigInteger)
    tank_id: Mapped[str | None] = mapped_column(String(40))
    compartments: Mapped[list] = mapped_column(JsonType, default=list)  # [{no, qty}]

    release: Mapped[ReleaseOrder] = relationship(back_populates="lines")


class Trip(HistoryMixin, db.Model):
    __tablename__ = "trips"
    __doc_type__ = "trip"

    id: Mapped[str] = id_column()
    no: Mapped[str] = mapped_column(String(30), unique=True)
    vehicle_id: Mapped[str] = mapped_column(ForeignKey("vehicles.id"), index=True)
    driver_id: Mapped[str] = mapped_column(ForeignKey("drivers.id"), index=True)
    assistant: Mapped[str | None] = mapped_column(String(120))
    warehouse_id: Mapped[str] = mapped_column(ForeignKey("warehouses.id"))
    planned_out: Mapped[datetime] = mapped_column(TZDateTime, index=True)
    status: Mapped[str] = mapped_column(String(20), index=True)
    assigned_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    accepted_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    departed_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    pos: Mapped[dict | None] = mapped_column(JsonType)  # {x, y, at, speed}

    releases: Mapped[list[ReleaseOrder]] = relationship(back_populates="trip", order_by="ReleaseOrder.no")
    vehicle: Mapped["Vehicle"] = relationship(viewonly=True)  # noqa: F821
    driver: Mapped["Driver"] = relationship(viewonly=True)  # noqa: F821
    warehouse: Mapped["Warehouse"] = relationship(viewonly=True)  # noqa: F821

    @property
    def release_ids(self) -> list[str]:
        return [r.id for r in self.releases]


class DeliveryNote(HistoryMixin, db.Model):
    __tablename__ = "delivery_notes"
    __doc_type__ = "delivery"

    id: Mapped[str] = id_column()
    no: Mapped[str] = mapped_column(String(30), unique=True)
    release_id: Mapped[str] = mapped_column(ForeignKey("release_orders.id"), unique=True)
    customer_id: Mapped[str] = mapped_column(ForeignKey("customers.id"), index=True)
    location_id: Mapped[str | None] = mapped_column(String(40))
    status: Mapped[str] = mapped_column(String(30), index=True)
    arrived_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    finished_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    gps: Mapped[dict | None] = mapped_column(JsonType)  # {distanceM, flagged}
    seals: Mapped[list | None] = mapped_column(JsonType)  # [{no, expected, actual, intact, photo}]
    # [{no, productId, liters, tempC, density15, vcf, l15, method, customerTank}]
    readings: Mapped[list | None] = mapped_column(JsonType)
    receiver: Mapped[dict | None] = mapped_column(JsonType)  # {name, title, phone, signed}
    opinion: Mapped[str | None] = mapped_column(String(20))
    complaint: Mapped[dict | None] = mapped_column(JsonType)  # {type, note, claimedL15}
    photos: Mapped[list | None] = mapped_column(JsonType)
    device_signed_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    server_received_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    clock_skew_flag: Mapped[bool | None] = mapped_column(Boolean)

    release: Mapped[ReleaseOrder] = relationship(back_populates="delivery")
    customer: Mapped["Customer"] = relationship(viewonly=True)  # noqa: F821

    @property
    def deliver_l15(self) -> int:
        return sum(x["l15"] for x in (self.readings or []))


class LossReport(HistoryMixin, db.Model):
    __tablename__ = "loss_reports"
    __doc_type__ = "loss"

    id: Mapped[str] = id_column()
    no: Mapped[str] = mapped_column(String(30), unique=True)
    kind: Mapped[str] = mapped_column(String(30))  # Hao hụt | Khiếu nại số lượng
    delivery_id: Mapped[str] = mapped_column(ForeignKey("delivery_notes.id"), index=True)
    release_id: Mapped[str] = mapped_column(ForeignKey("release_orders.id"))
    opened_at: Mapped[datetime] = mapped_column(TZDateTime)
    reason: Mapped[str] = mapped_column(Text)
    export_l15: Mapped[int] = mapped_column(BigInteger)
    deliver_l15: Mapped[int] = mapped_column(BigInteger)
    norm_pct: Mapped[float] = mapped_column(Numeric(6, 3, asdecimal=False))
    status: Mapped[str] = mapped_column(String(20), index=True)
    cause: Mapped[str | None] = mapped_column(String(20))
    fault_user_id: Mapped[str | None] = mapped_column(String(40))
    conclusion: Mapped[str | None] = mapped_column(Text)
    agreed_l15: Mapped[int | None] = mapped_column(BigInteger)
