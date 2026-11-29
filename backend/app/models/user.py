import enum

from sqlalchemy import ForeignKey, String
from sqlalchemy.orm import Mapped, mapped_column

from ..extensions import db
from .base import id_column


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


ROLE_LABEL = {
    "NVKD": "NV kinh doanh", "TPKD": "TP kinh doanh", "GD": "Giám đốc", "DIEUDO": "Điều độ",
    "THUKHO": "Thủ kho", "TAIXE": "Tài xế", "KTBH": "KT bán hàng", "KTCN": "KT công nợ",
    "THUQUY": "Thủ quỹ", "KTT": "Kế toán trưởng",
}


class User(db.Model):
    __tablename__ = "users"

    id: Mapped[str] = id_column()
    name: Mapped[str] = mapped_column(String(120))
    role: Mapped[str] = mapped_column(String(10), index=True)
    title: Mapped[str] = mapped_column(String(120), default="")
    phone: Mapped[str | None] = mapped_column(String(20))
    warehouse_id: Mapped[str | None] = mapped_column(ForeignKey("warehouses.id"))
