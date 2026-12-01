"""SCR-13 Công nợ khách – SPEC-BH-10 mục 4.3, TT-R8; khóa bán (mục 14)."""

from datetime import timedelta

from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.api import commit
from app.core.auth import DEBT_VIEWERS, actor, current_user, require_roles
from app.core.clock import aware, now
from app.core.schemas import envelope, wrap
from app.core.services import get_or_404
from app.extensions import db
from app.modules.finance import rules as finance_rules
from app.modules.finance.models import DunningLog
from app.modules.finance.schemas import (
    AutoDunningInputSchema,
    DebtDetailSchema,
    DebtSummarySchema,
    DunningInputSchema,
    DunningSchema,
    SalesLockInputSchema,
)
from app.modules.finance.services import payments
from app.modules.sales.models import Customer
from app.modules.sales.schemas import CustomerSchema
from app.modules.sales.scope import ensure_customer_visible


bp = Blueprint("BO – Công nợ (SCR-13)", __name__,
               description="Hạn mức, dư nợ, HĐ sắp đến hạn và quá hạn, ghi kết quả nhắc nợ")


def _summary(c: Customer) -> dict:
    open_ = finance_rules.open_invoices(c.id)
    od = [i for i in open_ if finance_rules.is_overdue(i)]
    soon = now() + timedelta(days=7)
    return {"customer": c, "sales_rep_id": c.sales_rep_id, "credit_limit": c.credit_limit,
            "exposure": finance_rules.exposure(c), "overdue_count": len(od),
            "overdue_amount": sum(finance_rules.inv_balance(i) for i in od),
            "due_soon_count": sum(1 for i in open_ if not finance_rules.is_overdue(i) and aware(i.due_date) <= soon),
            "sales_lock": bool(c.sales_lock_reason)}


@bp.get("/debts")
@bp.response(200, envelope(DebtSummarySchema, "DebtList"))
@require_roles(*DEBT_VIEWERS)
def list_debts():
    """Công nợ theo khách (NV KD: khách mình phụ trách)"""
    q = select(Customer).where(Customer.is_prospect.is_(False)).order_by(Customer.code)
    if current_user().role == "NVKD":
        q = q.where(Customer.sales_rep_id == current_user().id)
    return wrap(_summary(c) for c in db.session.scalars(q))


@bp.get("/debts/<customer_id>")
@bp.response(200, DebtDetailSchema)
@require_roles(*DEBT_VIEWERS)
def get_debt(customer_id):
    """Chi tiết công nợ một khách: HĐ mở (cờ quá hạn, số ngày), lịch sử nhắc nợ"""
    c = get_or_404(Customer, customer_id, "khách hàng")
    ensure_customer_visible(c)
    dunning = db.session.scalars(select(DunningLog).where(DunningLog.customer_id == c.id)
                                 .order_by(DunningLog.at.desc()).limit(50)).all()
    return {"customer": c, "exposure": finance_rules.exposure(c), "open_invoices": finance_rules.open_invoices(c.id), "dunning": dunning}


@bp.post("/debts/<customer_id>/dunning")
@bp.arguments(DunningInputSchema)
@bp.response(201, DunningSchema)
@require_roles("NVKD", "TPKD", "KTCN")
def log_dunning(data, customer_id):
    """Ghi kết quả nhắc nợ, hẹn ngày trả (TT-R8)"""
    c = get_or_404(Customer, customer_id, "khách hàng")
    ensure_customer_visible(c)
    dn = payments.log_dunning(actor(), c.id, data)
    commit()
    return dn


@bp.post("/customers/<customer_id>/auto-dunning")
@bp.arguments(AutoDunningInputSchema)
@bp.response(200, CustomerSchema)
@require_roles("TPKD", "KTT", "GD")
def auto_dunning(data, customer_id):
    """Bật / tắt nhắc nợ tự động qua Zalo / SMS / email cho khách (TT-R8)"""
    c = get_or_404(Customer, customer_id, "khách hàng")
    c.auto_dunning = data["enabled"]
    commit()
    return c


@bp.post("/customers/<customer_id>/sales-lock")
@bp.arguments(SalesLockInputSchema)
@bp.response(200, CustomerSchema)
@require_roles("GD", "KTT")
def sales_lock(data, customer_id):
    """Khóa / mở khóa bán cho khách (có lý do). Khóa → LXK chưa xuất chuyển Tạm giữ; mở → tự kiểm tra lại"""
    c = get_or_404(Customer, customer_id, "khách hàng")
    payments.set_sales_lock(actor(), c, data["lock"], data["reason"])
    commit()
    return c
