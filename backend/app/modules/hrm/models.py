"""Nhân sự: người dùng + vai trò (mục 14), tài xế."""

import enum

from sqlalchemy import Boolean, ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import JsonType, id_column
from app.extensions import db


class Role(str, enum.Enum):
    """Khớp với type Role trong prototype/shared/src/types.ts."""

    NVKD = "NVKD"
    TPKD = "TPKD"
    GD = "GD"
    DIEUDO = "DIEUDO"
    THUKHO = "THUKHO"
    TAIXE = "TAIXE"
    KTBH = "KTBH"
    KTCN = "KTCN"
    THUQUY = "THUQUY"
    KTT = "KTT"
    QLK = "QLK"  # Quản lý kênh Sales thị trường (SPEC-BH-50)
    STT = "STT"  # Sales thị trường – người ngoài công ty, chỉ dùng app dropship


ROLE_LABEL = {
    "NVKD": "NV kinh doanh", "TPKD": "TP kinh doanh", "GD": "Giám đốc", "DIEUDO": "Điều độ",
    "THUKHO": "Thủ kho", "TAIXE": "Tài xế", "KTBH": "KT bán hàng", "KTCN": "KT công nợ",
    "THUQUY": "Thủ quỹ", "KTT": "Kế toán trưởng",
    "QLK": "Quản lý kênh", "STT": "Sales thị trường",
}

# Vai trò nội bộ (nhân viên). STT là người ngoài công ty (SPEC-BH-50 NT-5, BM-R1).
EXTERNAL_ROLES = ("STT",)


class User(db.Model):
    __tablename__ = "users"

    id: Mapped[str] = id_column()
    name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(10), index=True)
    title: Mapped[str] = mapped_column(String(120), default="")
    phone: Mapped[str | None] = mapped_column(String(20))
    id_no: Mapped[str | None] = mapped_column(String(20), index=True)  # CCCD – chống trùng Sales thị trường (ST-R1)
    warehouse_id: Mapped[str | None] = mapped_column(ForeignKey("warehouses.id"))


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
        from app.modules.logistics import rules as logistics_rules

        return logistics_rules.driver_issues(self)
