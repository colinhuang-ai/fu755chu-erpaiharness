"""Bước 6 – Thu tiền, tự khớp sao kê, phân bổ, nhắc nợ, khóa bán (SPEC-BH-10 mục 10)."""

from sqlalchemy import select

from app.core.clock import fmt_num, now
from app.core.db import new_id
from app.core.params import PARAMS
from app.core.services import ActionError, Actor, get_or_404, next_no, notify, set_status
from app.extensions import db
from app.modules.finance import rules as finance_rules
from app.modules.finance.models import BankTxn, CashReceipt, DunningLog, ISSUED_INV, Invoice, PaymentAllocation
from app.modules.finance.services.invoices import channel_commissions, maybe_complete
from app.modules.finance.services.journal import journal
from app.modules.logistics.models import ReleaseOrder
from app.modules.logistics.services.releases import HOLD, recheck_holds
from app.modules.sales.models import Customer


def _alloc_dicts(rows) -> list[dict]:
    return [{"invoice_id": r.invoice_id, "amount": r.amount} for r in rows]


def _validate_allocations(customer_id: str, allocations: list[dict], amount: int) -> None:
    if sum(a["amount"] for a in allocations) > amount:
        raise ActionError("Tổng phân bổ vượt số tiền giao dịch")
    for al in allocations:
        inv = get_or_404(Invoice, al["invoice_id"], "hóa đơn")
        if inv.customer_id != customer_id:
            raise ActionError(f"HĐ {inv.number} không thuộc khách đã chọn")
        if inv.status not in ISSUED_INV:
            raise ActionError(f"HĐ {inv.number or inv.id} chưa cấp mã")
        if al["amount"] > finance_rules.inv_balance(inv):
            raise ActionError(f"Phân bổ vào HĐ {inv.number} vượt số dư còn lại")


def _post_allocations(allocations: list[dict], doc_no: str, account: str) -> set[str]:
    customers = set()
    for al in allocations:
        inv = db.session.get(Invoice, al["invoice_id"])
        inv.paid += al["amount"]
        customers.add(inv.customer_id)
        journal("Thu chuyển khoản" if account == "112" else "Thu tiền mặt", f"{doc_no} → HĐ {inv.number}",
                account, "131", al["amount"])
        channel_commissions().on_invoice_payment(inv)  # HH-R5: thu đủ → hoa hồng Đủ điều kiện ngay
        maybe_complete(inv.order)
    return customers


def _post_txn(t: BankTxn, by: str) -> list[str]:
    """Hạch toán giao dịch: phân bổ vào HĐ, tiền thừa thành trả trước (TT-R3), giải phóng hạn mức (TT-R6)."""
    customers = _post_allocations(_alloc_dicts(t.allocations), t.bank_ref, "112")
    c = db.session.get(Customer, t.customer_id) if t.customer_id else None
    if c and (t.overpay or 0) > 0:
        c.prepaid_balance += t.overpay
        journal("Khách trả trước / tiền thừa", t.bank_ref, "112", f"131 (dư Có {c.short})", t.overpay)
    t.status, t.confirmed_by = "Đã hạch toán", by
    if c:
        customers.add(c.id)
    released = [no for cid in customers for no in recheck_holds(cid)]
    if c:
        extra = f" · giải phóng {', '.join(released)}" if released else ""
        notify([c.sales_rep_id], "Tiền về đã khớp", f"{c.short} · {fmt_num(t.amount)} ₫{extra}", f"/debts/{c.id}", "success")
    return released


def import_bank_txns(items: list[dict]) -> list[BankTxn]:
    """Nhận sao kê (từ kết nối ngân hàng hoặc nhập tay). Bỏ qua giao dịch trùng bank_ref."""
    out = []
    for it in items:
        if db.session.scalars(select(BankTxn).where(BankTxn.bank_ref == it["bank_ref"])).first():
            continue
        t = BankTxn(id=new_id("bt"), status="Mới", **it)
        db.session.add(t)
        out.append(t)
    return out


def run_bank_sync() -> list[dict]:
    """Tự khớp sao kê (10.2). 'Tự khớp' hạch toán ngay; 'Gợi ý' chờ KT công nợ xác nhận."""
    out = []
    for t in db.session.scalars(select(BankTxn).where(BankTxn.status == "Mới").order_by(BankTxn.at)).all():
        m = finance_rules.match_txn(t)
        t.status, t.match_rule, t.customer_id = m["status"], m["rule"], m["customer_id"]
        t.overpay, t.note = m["overpay"], m["reason"]
        t.allocations = [PaymentAllocation(invoice_id=a["invoice_id"], amount=a["amount"]) for a in m["allocations"]]
        released = _post_txn(t, "system") if m["status"] == "Tự khớp" else []
        out.append({"txn": t, "released": released})
    return out


def confirm_txn(a: Actor, t: BankTxn, customer_id: str, allocations: list[dict], save_account: bool = False) -> list[str]:
    """TT-R2: KT công nợ xác nhận một chạm hoặc sửa phân bổ; hỏi lưu STK người chuyển cho khách."""
    if t.status not in ("Gợi ý", "Chưa xác định"):
        raise ActionError(f"Giao dịch đang {t.status}, không xác nhận được")
    c = get_or_404(Customer, customer_id, "khách hàng")
    allocations = [x for x in allocations if x["amount"] > 0]
    _validate_allocations(c.id, allocations, t.amount)
    t.customer_id = c.id
    t.allocations = [PaymentAllocation(invoice_id=x["invoice_id"], amount=x["amount"]) for x in allocations]
    t.overpay = t.amount - sum(x["amount"] for x in allocations)
    if save_account and t.from_account and t.from_account not in (c.bank_accounts or []):
        c.bank_accounts = [*(c.bank_accounts or []), t.from_account]
    return _post_txn(t, a.id)


def mark_non_sales(a: Actor, t: BankTxn, note: str | None) -> None:
    """TT-R4: lãi tiền gửi, hoàn tiền NCC… chuyển KT ngân hàng."""
    if t.status not in ("Mới", "Gợi ý", "Chưa xác định"):
        raise ActionError(f"Giao dịch đang {t.status}")
    t.status, t.note, t.confirmed_by = "Không thuộc bán hàng", note or "Chuyển KT ngân hàng xử lý", a.id
    t.allocations = []


def unallocate_txn(a: Actor, t: BankTxn, reason: str, actor_name: str) -> None:
    """TT-R7: hủy phân bổ – chỉ KT công nợ, bắt buộc lý do."""
    if not reason:
        raise ActionError("Bắt buộc ghi lý do hủy phân bổ (TT-R7)")
    if t.status != "Đã hạch toán":
        raise ActionError("Chỉ hủy phân bổ giao dịch đã hạch toán")
    for al in t.allocations:
        inv = db.session.get(Invoice, al.invoice_id)
        inv.paid -= al.amount
        journal("Hủy phân bổ", f"{t.bank_ref} → HĐ {inv.number}", "131", "112", al.amount)
        channel_commissions().on_invoice_payment(inv)  # HH-R6
    if t.customer_id and (t.overpay or 0) > 0:
        db.session.get(Customer, t.customer_id).prepaid_balance -= t.overpay
    t.allocations = []
    t.status, t.overpay, t.customer_id, t.match_rule = "Chưa xác định", 0, None, None
    t.note = f"Hủy phân bổ bởi {actor_name}: {reason}"


def create_cash_receipt(a: Actor, customer_id: str, amount: int, allocations: list[dict]) -> tuple[CashReceipt, list[str]]:
    """TT-R5: thủ quỹ lập phiếu thu, chọn khách và HĐ; vượt mức tiền mặt thì cảnh báo."""
    c = get_or_404(Customer, customer_id, "khách hàng")
    allocations = [x for x in allocations if x["amount"] > 0]
    _validate_allocations(c.id, allocations, amount)
    warnings = []
    if amount > PARAMS["cash_limit"]:
        warnings.append(f"Số tiền {fmt_num(amount)} ₫ vượt mức thanh toán tiền mặt {fmt_num(PARAMS['cash_limit'])} ₫ (TT-R5)")
    rc = CashReceipt(id=new_id("pt"), no=next_no("PT"), customer_id=c.id, amount=amount, at=now(),
                     status="Đã hạch toán", by_user=a.id)
    rc.allocations = [PaymentAllocation(invoice_id=x["invoice_id"], amount=x["amount"]) for x in allocations]
    db.session.add(rc)
    _post_allocations(allocations, rc.no, "111")
    left = amount - sum(x["amount"] for x in allocations)
    if left > 0:
        c.prepaid_balance += left
        journal("Khách trả trước / tiền thừa", rc.no, "111", f"131 (dư Có {c.short})", left)
    recheck_holds(c.id)
    return rc, warnings


def log_dunning(a: Actor, customer_id: str, data: dict) -> DunningLog:
    """TT-R8: ghi kết quả nhắc nợ (hẹn ngày trả)."""
    get_or_404(Customer, customer_id, "khách hàng")
    if not data.get("result"):
        raise ActionError("Ghi kết quả nhắc nợ")
    dn = DunningLog(id=new_id("dn"), customer_id=customer_id, at=now(), by_user=a.id, invoice_id=data.get("invoice_id"),
                    channel=data["channel"], result=data["result"], promise_date=data.get("promise_date"))
    db.session.add(dn)
    return dn


def set_sales_lock(a: Actor, c: Customer, lock: bool, reason: str | None) -> None:
    """Chỉ GĐ / KTT khóa, mở khóa bán (mục 14). Khóa → các LXK chưa xuất chuyển Tạm giữ."""
    if a.role not in ("GD", "KTT"):
        raise ActionError("Chỉ Giám đốc hoặc Kế toán trưởng được khóa / mở khóa bán")
    if lock:
        if not reason:
            raise ActionError("Ghi lý do khóa bán")
        c.sales_lock_by, c.sales_lock_at, c.sales_lock_reason = a.id, now(), reason
        for r in db.session.scalars(select(ReleaseOrder).where(
                ReleaseOrder.customer_id == c.id, ReleaseOrder.status.in_(("Mới", "Đã gán xe", "Tài xế đã nhận")))):
            r.hold_reason = f"Khách bị khóa bán: {reason}"
            set_status(r, HOLD, "system", r.hold_reason)
            o = r.order
            if o.status != "Tạm giữ":
                o.prev_status = o.status
                set_status(o, "Tạm giữ", "system", r.hold_reason)
    else:
        c.sales_lock_by = c.sales_lock_at = c.sales_lock_reason = None
        recheck_holds(c.id)
