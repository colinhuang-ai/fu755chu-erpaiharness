"""Quy tắc kế toán: hạn mức & nợ quá hạn (4.3), hóa đơn (mục 9), tự khớp sao kê (mục 10)."""

import re
import unicodedata

from sqlalchemy import select

from app.core.clock import add_days, aware, calendar_days, jround, now
from app.core.params import PARAMS
from app.extensions import db
from app.modules.finance.models import ISSUED_INV, Invoice
from app.modules.inventory.models import Product
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import Customer, Order


# ---------------- 4.3 Hạn mức, nợ quá hạn ----------------
def inv_balance(i: Invoice) -> int:
    return i.total - i.paid


def is_overdue(i: Invoice, at=None) -> bool:
    if i.status not in ISSUED_INV:
        return False
    at = aware(at) or now()
    return add_days(i.due_date, PARAMS["grace_days"]) < at and inv_balance(i) > PARAMS["overdue_ignore_amount"]


def overdue_days(i: Invoice, at=None) -> int:
    return max(0, calendar_days(i.due_date, aware(at) or now()))


def open_invoices(customer_id: str) -> list[Invoice]:
    return list(db.session.scalars(
        select(Invoice)
        .where(Invoice.customer_id == customer_id, Invoice.status.in_(ISSUED_INV), Invoice.total - Invoice.paid > 0)
        .order_by(Invoice.due_date)
    ))


def overdue_invoices(customer_id: str, at=None) -> list[Invoice]:
    return [i for i in open_invoices(customer_id) if is_overdue(i, at)]


def _undelivered_value(o: Order) -> int:
    return sum(max(0, l.qty - sales_rules.delivered_qty(o, l.product_id, o.billing_basis)) * l.price for l in o.lines)


def _delivered_not_invoiced_value(o: Order) -> int:
    return sum(
        max(0, sales_rules.delivered_qty(o, l.product_id, o.billing_basis) - sales_rules.invoiced_qty(o, l.product_id)) * l.price
        for l in o.lines
    )


def exposure(c: Customer, exclude_order_id: str | None = None, extra: int = 0) -> dict:
    """Dư nợ dự kiến (4.3). `extra` = giá trị đơn đang xét chưa có trong dữ liệu."""
    receivable = sum(inv_balance(i) for i in open_invoices(c.id))
    dni = au = pending = 0
    for o in db.session.scalars(select(Order).where(Order.customer_id == c.id)):
        if o.id == exclude_order_id:
            continue
        if o.status in ("Đã duyệt", "Đang thực hiện", "Tạm giữ", "Đã giao đủ", "Đóng thiếu"):
            dni += _delivered_not_invoiced_value(o)
            if o.status in ("Đã duyệt", "Đang thực hiện", "Tạm giữ"):
                au += _undelivered_value(o)
        elif o.status == "Chờ duyệt":
            pending += sales_rules.doc_amount(o.lines)
    pending += extra
    projected = receivable + dni + au + pending - c.prepaid_balance
    over = max(0, projected - c.credit_limit)
    return {
        "limit": c.credit_limit, "receivable": receivable, "delivered_not_invoiced": dni,
        "approved_undelivered": au, "pending": pending, "prepaid": c.prepaid_balance, "projected": projected,
        "available": c.credit_limit - projected, "over": over,
        "over_pct": (over / c.credit_limit * 100) if c.credit_limit else 0,
    }


# ---------------- 9. Hóa đơn ----------------
def invoice_line(p: Product, qty: int, price_incl_vat: int) -> dict:
    """HD-R2: đơn giá chưa GTGT; chênh lệch làm tròn dồn vào tiền thuế."""
    gross = jround(qty * price_incl_vat)
    unit_price = jround(price_incl_vat / (1 + p.vat_rate) * 100) / 100
    amount = jround(qty * unit_price)
    return {"product_id": p.id, "qty": qty, "price_incl_vat": price_incl_vat, "unit_price": unit_price,
            "amount": amount, "vat_rate": p.vat_rate, "vat": gross - amount}


def invoice_total(lines: list[dict]) -> int:
    return sum(l["amount"] + l["vat"] for l in lines)


# ---------------- 10. Tự khớp sao kê ----------------
def norm_text(t: str) -> str:
    t = unicodedata.normalize("NFD", (t or "").upper())
    return "".join(ch for ch in t if not unicodedata.combining(ch)).replace("Đ", "D")


def allocate(customer_id: str, amount: int, prefer_invoice_ids: list[str] | None = None) -> dict:
    """TT-R1: HĐ chỉ định → HĐ có số dư bằng đúng số tiền → FIFO theo ngày đến hạn."""
    prefer_invoice_ids = prefer_invoice_ids or []
    open_ = open_invoices(customer_id)
    allocations: list[dict] = []
    left = amount

    def take(i: Invoice):
        nonlocal left
        if left <= 0:
            return
        already = next((a["amount"] for a in allocations if a["invoice_id"] == i.id), 0)
        q = min(left, inv_balance(i) - already)
        if q <= 0:
            return
        allocations.append({"invoice_id": i.id, "amount": q})
        left -= q

    for iid in prefer_invoice_ids:
        inv = next((i for i in open_ if i.id == iid), None)
        if inv:
            take(inv)
    if not prefer_invoice_ids:
        exact = next((i for i in open_ if inv_balance(i) == amount), None)
        if exact:
            take(exact)
    for i in open_:
        take(i)
    # gộp các phần của cùng một HĐ
    merged: dict[str, int] = {}
    for a in allocations:
        merged[a["invoice_id"]] = merged.get(a["invoice_id"], 0) + a["amount"]
    return {"allocations": [{"invoice_id": k, "amount": v} for k, v in merged.items()], "overpay": max(0, left)}


def match_txn(t) -> dict:
    """Bảng 10.2: dừng ở quy tắc đầu tiên khớp."""
    content = norm_text(t.content)
    # Quy tắc 1: số HĐ (7 chữ số) hoặc số đơn hàng trong nội dung
    numbers = set(re.findall(r"\d{7}", content))
    if numbers:
        inv = db.session.scalars(select(Invoice).where(
            Invoice.number.in_(numbers), Invoice.status.in_(ISSUED_INV)).order_by(Invoice.created_at.desc())).first()
        if inv:
            r = allocate(inv.customer_id, t.amount, [inv.id])
            return {"rule": 1, "customer_id": inv.customer_id, "status": "Tự khớp", **r,
                    "reason": f"Nội dung chứa số HĐ {inv.number}"}
    order_nos = set(re.findall(r"DH-\d{4}-\d{5}", content))
    if order_nos:
        o = db.session.scalars(select(Order).where(Order.no.in_(order_nos))).first()
        if o:
            inv_ids = [i.id for i in sorted(o.invoices, key=lambda i: i.due_date)]
            r = allocate(o.customer_id, t.amount, inv_ids)
            return {"rule": 1, "customer_id": o.customer_id, "status": "Tự khớp",
                    "allocations": r["allocations"] if inv_ids else [],
                    "overpay": r["overpay"] if inv_ids else t.amount, "reason": f"Nội dung chứa số đơn {o.no}"}
    # Quy tắc 2: tài khoản định danh riêng của khách
    if t.to_account:
        va = db.session.scalars(select(Customer).where(Customer.virtual_account == t.to_account)).first()
        if va:
            return {"rule": 2, "customer_id": va.id, "status": "Tự khớp", **allocate(va.id, t.amount),
                    "reason": "Tiền về tài khoản định danh của khách"}
    customers = list(db.session.scalars(select(Customer).order_by(Customer.code)))
    # Quy tắc 3: STK người chuyển đã ghi nhận cho khách
    acc = next((c for c in customers if t.from_account and t.from_account in (c.bank_accounts or [])), None)
    if acc:
        return {"rule": 3, "customer_id": acc.id, "status": "Gợi ý", **allocate(acc.id, t.amount),
                "reason": "STK người chuyển đã ghi nhận cho khách"}
    # Quy tắc 4: MST hoặc mã khách trong nội dung
    tax = next((c for c in customers if (c.tax_code and c.tax_code in content) or (c.code and c.code in content)), None)
    if tax:
        return {"rule": 4, "customer_id": tax.id, "status": "Gợi ý", **allocate(tax.id, t.amount),
                "reason": "Nội dung chứa MST / mã khách"}
    return {"rule": None, "customer_id": None, "status": "Chưa xác định", "allocations": [], "overpay": 0,
            "reason": "Không quy tắc nào khớp"}
