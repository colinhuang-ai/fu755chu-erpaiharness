"""Quy tắc kho: tồn khả dụng (LX-R1), VCF/L15 (4.2)."""

import math

from sqlalchemy import func, select

from app.core.clock import jround
from app.core.services import ActionError
from app.extensions import db
from app.modules.inventory.models import Product, WarehouseStock
from app.modules.logistics.models import RESERVING, ReleaseLine, ReleaseOrder


def product(pid: str) -> Product:
    return db.session.get(Product, pid)


# ---------------- 4.2 VCF / L15 (ASTM D1250 bảng 54B, xấp xỉ) ----------------
def vcf(group: str, temp_c: float, density15: float) -> float:
    k0, k1 = (346.4228, 0.4388) if group == "gasoline" else (186.9696, 0.4862)
    alpha = k0 / (density15 * density15) + k1 / density15
    dt = temp_c - 15
    return jround(math.exp(-alpha * dt * (1 + 0.8 * alpha * dt)) * 10000) / 10000


def to_l15(liters: float, v: float) -> int:
    return jround(liters * v)


def reading_with_l15(product_id: str, liters: float, temp_c: float, density15: float) -> dict:
    p = product(product_id)
    if p is None:
        raise ActionError(f"Không có mặt hàng {product_id}")
    v = vcf(p.group, temp_c, density15)
    return {"vcf": v, "l15": to_l15(liters, v)}


# ---------------- 7. Lệnh xuất kho, gán chuyến ----------------
def available_stock(warehouse_id: str, product_id: str, exclude_release_id: str | None = None) -> int:
    """LX-R1: tồn khả dụng = tồn sổ sách L15 − đã giữ cho LXK chưa xuất."""
    st = db.session.get(WarehouseStock, (warehouse_id, product_id))
    q = (select(func.coalesce(func.sum(ReleaseLine.qty), 0))
         .join(ReleaseOrder, ReleaseLine.release_id == ReleaseOrder.id)
         .where(ReleaseOrder.warehouse_id == warehouse_id, ReleaseOrder.status.in_(RESERVING),
                ReleaseLine.product_id == product_id))
    if exclude_release_id:
        q = q.where(ReleaseOrder.id != exclude_release_id)
    return (st.stock_l15 if st else 0) - int(db.session.scalar(q) or 0)
