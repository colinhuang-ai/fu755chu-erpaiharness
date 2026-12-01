"""SCR-12 Khớp sao kê, phiếu thu tiền mặt – SPEC-BH-10 mục 10."""

from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.api import commit
from app.core.auth import CASH_ROLES, actor, authenticated, current_user, require_roles
from app.core.schemas import NoteSchema, ReasonSchema, envelope, wrap
from app.core.clock import fmt_date, fmt_num, fmt_time
from app.core.services import get_or_404, notify
from app.extensions import db
from app.modules.finance import rules as finance_rules
from app.modules.finance.models import BankTxn, CashReceipt
from app.modules.finance.schemas import (
    BankImportSchema,
    BankQuerySchema,
    BankSyncItemSchema,
    BankTxnSchema,
    CashReceiptInputSchema,
    CashReceiptResultSchema,
    CashReceiptSchema,
    ConfirmTxnSchema,
    SuggestAllocationSchema,
    SuggestQuerySchema,
)
from app.modules.finance.services import payments as svc


bp = Blueprint("BO – Thu tiền (SCR-12)", __name__,
               description="Ba tab Gợi ý / Chưa xác định / Đã khớp; xác nhận một chạm; phân bổ tay; phiếu thu tiền mặt")


@bp.get("/bank-txns")
@bp.arguments(BankQuerySchema, location="query")
@bp.response(200, envelope(BankTxnSchema, "BankTxnList"))
@require_roles(*CASH_ROLES, "GD")
def list_txns(args):
    """Giao dịch ngân hàng theo tab trạng thái"""
    q = select(BankTxn).order_by(BankTxn.at.desc())
    if args["status"]:
        q = q.where(BankTxn.status.in_(args["status"]))
    return wrap(db.session.scalars(q.limit(args["limit"])))


@bp.post("/bank-txns/import")
@bp.arguments(BankImportSchema)
@bp.response(201, envelope(BankSyncItemSchema, "BankImportResult"))
@require_roles(*CASH_ROLES)
def import_txns(data):
    """Nhận sao kê (từ kết nối ngân hàng hoặc nhập tay); bỏ qua bankRef trùng; tự khớp ngay nếu autoMatch"""
    created = svc.import_bank_txns(data["txns"])
    if data["auto_match"]:
        out = svc.run_bank_sync()
    else:
        out = [{"txn": t, "released": []} for t in created]
    commit()
    return wrap(out)


@bp.post("/bank-txns/sync")
@bp.response(200, envelope(BankSyncItemSchema, "BankSyncResult"))
@require_roles(*CASH_ROLES)
def sync():
    """Chạy tự khớp các giao dịch Mới (bảng 10.2): Tự khớp hạch toán ngay, Gợi ý chờ xác nhận"""
    out = svc.run_bank_sync()
    commit()
    return wrap(out)


@bp.get("/bank-txns/<txn_id>/suggest")
@bp.arguments(SuggestQuerySchema, location="query")
@bp.response(200, SuggestAllocationSchema)
@require_roles(*CASH_ROLES)
def suggest(args, txn_id):
    """Gợi ý phân bổ cho khách đã chọn: HĐ có số dư bằng đúng số tiền, sau đó FIFO theo hạn (TT-R1)"""
    t = get_or_404(BankTxn, txn_id, "giao dịch")
    return finance_rules.allocate(args["customer_id"], t.amount)


@bp.post("/bank-txns/<txn_id>/confirm")
@bp.arguments(ConfirmTxnSchema)
@bp.response(200, BankSyncItemSchema)
@require_roles(*CASH_ROLES)
def confirm(data, txn_id):
    """Xác nhận / sửa phân bổ (TT-R2); tiền thừa thành trả trước; giải phóng hạn mức, kiểm tra lại LXK tạm giữ"""
    t = get_or_404(BankTxn, txn_id, "giao dịch")
    released = svc.confirm_txn(actor(), t, data["customer_id"], data["allocations"], data["save_account"])
    commit()
    return {"txn": t, "released": released}


@bp.post("/bank-txns/<txn_id>/non-sales")
@bp.arguments(NoteSchema)
@bp.response(200, BankTxnSchema)
@require_roles(*CASH_ROLES)
def non_sales(data, txn_id):
    """Đánh dấu 'Không thuộc bán hàng' – chuyển KT ngân hàng (TT-R4)"""
    t = get_or_404(BankTxn, txn_id, "giao dịch")
    svc.mark_non_sales(actor(), t, data["note"])
    commit()
    return t


@bp.post("/bank-txns/<txn_id>/ask-sales")
@bp.response(200, BankTxnSchema)
@require_roles(*CASH_ROLES)
def ask_sales(txn_id):
    """Hỏi NV kinh doanh xác định khách của giao dịch chưa rõ người nộp"""
    t = get_or_404(BankTxn, txn_id, "giao dịch")
    t.note = "Đã hỏi NV KD xác định khách"
    notify(["NVKD", "TPKD"], "KT công nợ cần xác định giao dịch",
           f"{t.from_name} · {fmt_num(t.amount)} ₫ · \"{t.content}\" ({fmt_time(t.at)} {fmt_date(t.at)})", kind="warn")
    commit()
    return t


@bp.post("/bank-txns/<txn_id>/unallocate")
@bp.arguments(ReasonSchema)
@bp.response(200, BankTxnSchema)
@require_roles(*CASH_ROLES)
def unallocate(data, txn_id):
    """Hủy phân bổ – bắt buộc lý do (TT-R7)"""
    t = get_or_404(BankTxn, txn_id, "giao dịch")
    svc.unallocate_txn(actor(), t, data["reason"], current_user().name)
    commit()
    return t


@bp.get("/cash-receipts")
@bp.response(200, envelope(CashReceiptSchema, "CashReceiptList"))
@authenticated
def list_receipts():
    """Phiếu thu tiền mặt"""
    return wrap(db.session.scalars(select(CashReceipt).order_by(CashReceipt.at.desc()).limit(500)))


@bp.post("/cash-receipts")
@bp.arguments(CashReceiptInputSchema)
@bp.response(201, CashReceiptResultSchema)
@require_roles("THUQUY")
def create_receipt(data):
    """Lập phiếu thu tiền mặt, phân bổ vào HĐ; vượt mức tiền mặt thì cảnh báo (TT-R5)"""
    rc, warnings = svc.create_cash_receipt(actor(), data["customer_id"], data["amount"], data["allocations"])
    commit()
    return {"receipt": rc, "warnings": warnings}
