"""Bước 5 – Hóa đơn điện tử (SPEC-BH-10 mục 9).

Chưa nối nhà cung cấp HĐĐT thật: `issue_invoice` giả lập cấp số và mã CQT ngay lập tức.
"""

import secrets

from app.core.clock import add_days, now
from app.core.db import new_id
from app.core.services import ActionError, Actor, log, log_created, next_value, set_status
from app.extensions import db
from app.modules.finance import rules as finance_rules
from app.modules.finance.models import Invoice, InvoiceLine
from app.modules.finance.services.journal import journal
from app.modules.inventory import rules as inventory_rules
from app.modules.logistics.models import DeliveryNote
from app.modules.sales.models import Customer, Order


def channel_commissions():
    """Kênh Sales thị trường (SPEC-BH-50 mục 8) – module dropship ở tầng trên, import lazy."""
    from app.modules.dropship.services import commissions

    return commissions


def draft_invoice(g: DeliveryNote) -> Invoice:
    """HD-R1: HĐ nháp tự sinh khi PGN Đã xác nhận; 1 PGN = 1 HĐ. SL-R5: số lượng theo cơ sở tính tiền."""
    r = g.release
    o = r.order
    c = db.session.get(Customer, o.customer_id)
    by_product: dict[str, int] = {}
    for x in g.readings or []:
        by_product[x["productId"]] = by_product.get(x["productId"], 0) + (x["l15"] if o.billing_basis == "L15" else x["liters"])
    lines = []
    for pid, q in by_product.items():
        ol = next(l for l in o.lines if l.product_id == pid)
        lines.append(finance_rules.invoice_line(inventory_rules.product(pid), q, ol.price))
    date = g.finished_at or now()
    inv = Invoice(id=new_id("i"), template="1", symbol=f"C{now():%y}TXD", customer_id=c.id, delivery_ids=[g.id],
                  date=date, due_date=add_days(date, c.payment_term_days), total=finance_rules.invoice_total(lines), paid=0,
                  status="Nháp", created_at=now())
    inv.lines = [InvoiceLine(**l) for l in lines]
    inv.order = o
    db.session.add(inv)
    log_created(inv, "system", f"Tự sinh từ {g.no}")
    return inv


def issue_invoice(a: Actor, inv: Invoice) -> None:
    """HD-R4..R6: phát hành → cấp mã → ghi công nợ, doanh thu → gửi khách PDF + XML."""
    if inv.status not in ("Nháp", "Lỗi phát hành"):
        raise ActionError("Chỉ phát hành được HĐ nháp hoặc lỗi")
    for did in inv.delivery_ids or []:
        g = db.session.get(DeliveryNote, did)
        if g and g.status == "Khách khiếu nại":
            raise ActionError("Không lập HĐ cho PGN đang khách khiếu nại (HD-R8)")
    if inv.status == "Lỗi phát hành" and inv.error:
        raise ActionError("Hóa đơn đang lỗi: sửa nguyên nhân rồi gửi lại", [inv.error])
    set_status(inv, "Đã gửi CQT", a.id)
    inv.number = str(next_value("HD", 1240)).zfill(7)
    inv.cqt_code = f"M1-{now():%y}-{inv.number}-{secrets.token_hex(2).upper()}"
    set_status(inv, "Đã cấp mã", "system", f"Mã CQT {inv.cqt_code}")
    if inv.adjusts_id:
        journal("Hóa đơn điều chỉnh giảm", inv.number, "511; 33311", "131", -inv.total)
    else:
        journal("Hóa đơn Đã cấp mã", inv.number, "131", "511; 33311", inv.total)
    set_status(inv, "Đã gửi khách", "system", "Gửi PDF + XML qua email/Zalo")
    channel_commissions().on_invoice_issued(inv)  # hoa hồng Chờ khách trả / điều chỉnh (HH-R4)
    maybe_complete(inv.order)


def issue_batch(a: Actor, ids: list[str]) -> list[dict]:
    """SCR-11: phát hành hàng loạt; HĐ lỗi không làm hỏng các HĐ khác."""
    out = []
    for iid in ids:
        inv = db.session.get(Invoice, iid)
        if inv is None:
            out.append({"id": iid, "ok": False, "error": "Không tìm thấy hóa đơn"})
            continue
        sp = db.session.begin_nested()
        try:
            issue_invoice(a, inv)
            sp.commit()
            out.append({"id": iid, "ok": True, "number": inv.number, "error": None})
        except ActionError as e:
            sp.rollback()
            out.append({"id": iid, "ok": False, "error": e.message})
    return out


def fix_invoice_error(a: Actor, inv: Invoice, note: str) -> None:
    if inv.status != "Lỗi phát hành":
        raise ActionError("Hóa đơn không ở trạng thái Lỗi phát hành")
    inv.error = None
    log(inv, inv.status, a.id, f"Đã sửa: {note}")


def adjust_invoice(a: Actor, inv: Invoice, qty_delta: int, reason: str) -> Invoice:
    """HD-R7, E06: HĐ điều chỉnh, luôn liên kết HĐ gốc, không xóa HĐ gốc."""
    if inv.status not in ("Đã cấp mã", "Đã gửi khách", "Đã điều chỉnh"):
        raise ActionError("Chỉ điều chỉnh HĐ đã cấp mã")
    if not reason:
        raise ActionError("Ghi lý do điều chỉnh")
    if qty_delta == 0:
        raise ActionError("Số lượng điều chỉnh phải khác 0")
    l0 = inv.lines[0]
    if qty_delta < 0 and -qty_delta > l0.qty:
        raise ActionError("Điều chỉnh giảm vượt số lượng trên hóa đơn")
    line = finance_rules.invoice_line(inventory_rules.product(l0.product_id), qty_delta, l0.price_incl_vat)
    total = finance_rules.invoice_total([line])
    if inv.total + total < inv.paid:
        raise ActionError("Sau điều chỉnh, giá trị HĐ nhỏ hơn số đã thu – hủy phân bổ trước")
    adj = Invoice(id=new_id("i"), template=inv.template, symbol=inv.symbol, customer_id=inv.customer_id,
                  delivery_ids=inv.delivery_ids, date=now(), due_date=inv.due_date, total=total, paid=0,
                  status="Nháp", adjusts_id=inv.id, created_at=now())
    adj.lines = [InvoiceLine(**line)]
    adj.order = inv.order
    db.session.add(adj)
    log_created(adj, a.id, f"Điều chỉnh {'giảm' if qty_delta < 0 else 'tăng'} cho HĐ {inv.number}: {reason}")
    issue_invoice(a, adj)
    inv.total += adj.total  # công nợ HĐ gốc thay đổi theo
    set_status(inv, "Đã điều chỉnh", a.id, f"HĐ điều chỉnh {adj.number}")
    adj.total = 0  # số tiền điều chỉnh đã trừ thẳng vào công nợ HĐ gốc
    return adj


def maybe_complete(o: Order | None) -> None:
    """Đơn chuyển Hoàn tất khi đã giao đủ (hoặc đóng thiếu), xuất HĐ đủ và thu đủ."""
    if not o or o.status not in ("Đã giao đủ", "Đóng thiếu"):
        return
    p = o.progress
    if p["invoice"] == "Đã xuất đủ" and p["payment"] == "Đã thu đủ":
        set_status(o, "Hoàn tất", "system", "Đã giao, xuất HĐ và thu đủ")
