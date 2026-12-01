"""Phạm vi dữ liệu theo NV kinh doanh (mục 14)."""

from sqlalchemy import or_

from app.core.auth import current_user
from app.core.errors import Forbidden
from app.modules.sales.models import Customer


def scope_by_sales_rep(query, model, mine: bool = False):
    """Mục 14: NV KD chỉ thấy khách mình phụ trách; TP KD thấy cả phòng."""
    u = current_user()
    if u.role == "NVKD" or mine:
        query = query.where(or_(model.sales_rep_id == u.id, model.created_by == u.id)) if hasattr(model, "created_by") \
            else query.where(model.sales_rep_id == u.id)
    return query


def ensure_customer_visible(c: Customer) -> None:
    u = current_user()
    if u.role == "NVKD" and c.sales_rep_id != u.id:
        raise Forbidden("NV kinh doanh chỉ xem được khách mình phụ trách")
