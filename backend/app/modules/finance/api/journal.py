"""Bút toán tự động."""

from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.auth import require_roles
from app.core.schemas import envelope, wrap
from app.extensions import db
from app.modules.finance.models import JournalEntry
from app.modules.finance.schemas import JournalQuerySchema, JournalSchema


bp = Blueprint("BO – Bút toán", __name__,
               description="Bút toán tự động sinh từ xuất kho, giao hàng, hóa đơn, thu tiền (mục 12)")


@bp.get("/journal")
@bp.arguments(JournalQuerySchema, location="query")
@bp.response(200, envelope(JournalSchema, "JournalList"))
@require_roles("KTBH", "KTCN", "KTT", "GD")
def journal(args):
    """Bút toán tự động sinh từ xuất kho, giao hàng, hóa đơn, thu tiền"""
    q = select(JournalEntry).order_by(JournalEntry.at.desc(), JournalEntry.id)
    if args["doc_no"]:
        q = q.where(JournalEntry.doc_no.ilike(f"%{args['doc_no']}%"))
    return wrap(db.session.scalars(q.limit(args["limit"])))
