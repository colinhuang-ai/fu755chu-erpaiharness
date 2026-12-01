"""Kênh Sales thị trường – tiêu chí nghiệm thu SPEC-BH-50 mục 16 (AC-01…AC-16)."""

from datetime import timedelta

import pytest
from sqlalchemy import select

from app.core import clock
from app.core.clock import add_days, now
from app.core.db import new_id
from app.core.models import Notification, StatusHistory
from app.extensions import db
from app.modules.dropship.models import CommissionEntry, CommissionStatement, CustomerRegistration
from app.modules.finance import rules as finance_rules
from app.modules.finance.models import Invoice, InvoiceLine, JournalEntry
from app.modules.inventory import rules as inventory_rules
from app.modules.sales.models import Order
from conftest import BO

DS = "/api/dropship"
MINH, TP, HOA, BINH, QLK = "u-stt-minh", "u-stt-tp", "u-stt-hoa", "u-stt-binh", "u-quan"


@pytest.fixture
def ch(app):
    from app.modules.dropship.seed import load_channel_seed

    load_channel_seed()
    clock.set_clock(clock.SIM_START)
    db.session.commit()
    return app


def _advance(call, days):
    assert call("post", f"{BO}/system/clock", "u-khoa", {"advanceMinutes": int(days * 1440)})[0] == 200
    return call("post", f"{BO}/system/tick", "u-khoa")[1]["messages"]


def _notes(user, title):
    return [n for n in db.session.scalars(select(Notification)) if user in n.to and n.title == title]


def _reg_payload(tax, name="Công ty TNHH Thử Nghiệm", phone="0900000001"):
    return {"taxCode": tax, "name": name, "customerType": "Đại lý",
            "contact": {"name": "Anh Thử", "phone": phone}, "location": {"address": "Q7, TP.HCM", "region": "V1"},
            "demand": {"productId": "p-do", "litersPerMonth": 20000}}


def _invoice(order_id, qty, due_days_ago=None, paid=0) -> str:
    """HĐ nháp cho đơn kênh (thay cho chuỗi xuất kho – giao nhận), qty theo cơ sở tính tiền."""
    o = db.session.get(Order, order_id)
    l0 = o.lines[0]
    line = finance_rules.invoice_line(inventory_rules.product(l0.product_id), qty, l0.price)
    date = now() - timedelta(days=(due_days_ago or 0) + 30) if due_days_ago is not None else now()
    inv = Invoice(id=new_id("i"), template="1", symbol="C26TXD", customer_id=o.customer_id, delivery_ids=[], date=date,
                  due_date=add_days(date, 30), total=finance_rules.invoice_total([line]), paid=paid, status="Nháp",
                  created_at=now())
    inv.lines = [InvoiceLine(**line)]
    inv.order = o
    db.session.add(inv)
    db.session.commit()
    return inv.id


def _issue(call, inv_id):
    s, b = call("post", f"{BO}/invoices/{inv_id}/issue", "u-ha")
    assert s == 200, b
    return b


def _pay_full(call, inv_id):
    inv = db.session.get(Invoice, inv_id)
    s, b = call("post", f"{BO}/cash-receipts", "u-nga", {
        "customerId": inv.customer_id, "amount": inv.total - inv.paid,
        "allocations": [{"invoiceId": inv.id, "amount": inv.total - inv.paid}]})
    assert s in (200, 201), b


def _entries(inv_id):
    db.session.expire_all()
    return db.session.scalars(select(CommissionEntry).where(CommissionEntry.invoice_id == inv_id)
                              .order_by(CommissionEntry.created_at)).all()


# ---------------- Cổng riêng, hồ sơ ----------------
def test_external_user_blocked_from_backoffice(ch, call):
    """BM-R1: Sales thị trường không vào được API nội bộ (kể cả snapshot)."""
    assert call("get", f"{BO}/snapshot", MINH)[0] == 403
    assert call("get", f"{DS}/me", MINH)[0] == 200
    assert call("get", f"{DS}/me", "u-an")[0] == 403  # nhân viên không dùng app Sales


def test_ac01_employee_id_blocked(ch, call):
    s, p = call("post", f"{DS}/signup", None, {"phone": "0901112233", "name": "Người Thử", "otp": "123456"})
    assert s == 201 and p["status"] == "Đã đăng ký"
    uid = p["userId"]
    s, b = call("patch", f"{DS}/me", uid, {
        "idNo": "079090001234", "taxCode": "8400000001", "email": "x@y.vn", "bankAccount": "123456789",
        "bankName": "ACB", "region": "TP.HCM", "notEmployee": True, "dataConsent": True, "kycPhotos": True})
    assert s == 200, b
    s, b = call("post", f"{DS}/me/submit", uid)
    assert s == 409 and "trùng" in b["error"]["message"]
    assert _notes("QLK", "Hồ sơ Sales thị trường bị chặn trùng")
    _, me = call("get", f"{DS}/me", uid)
    assert me["status"] == "Đã đăng ký"


def test_partner_onboarding_review_and_sign(ch, call):
    s, b = call("post", f"{BO}/channel/partners/sp-hoa/review", QLK, {"action": "request_more"})
    assert s == 409  # bắt buộc ghi thiếu gì (ST-R2)
    s, b = call("post", f"{BO}/channel/partners/sp-hoa/review", QLK, {"action": "approve", "policyId": "cp-a"})
    assert s == 200 and b["status"] == "Chờ ký hợp đồng"
    s, b = call("post", f"{DS}/me/sign-contract", HOA, {"otp": "654321"})
    assert s == 200 and b["status"] == "Hoạt động" and b["contractVersion"]


# ---------------- AC-02 … AC-05: đăng ký và bảo vệ khách ----------------
def test_ac02_not_signed_cannot_quote(ch, call):
    s, b = call("post", f"{DS}/registrations", BINH, _reg_payload("0311112222"))
    assert s == 409 and "ký hợp đồng" in b["error"]["message"]
    s, b = call("post", f"{DS}/quotes", BINH, {"customerId": "c-stt1", "lines": [{"productId": "p-do", "qty": 1000}]})
    assert s == 409 and "ký hợp đồng" in b["error"]["message"]


def test_ac03_company_customer_blocked_without_leak(ch, call):
    s, b = call("post", f"{DS}/registrations", MINH, _reg_payload("0301234567", "Hòa Bình Đông"))  # c3 có đơn tháng 11
    assert s == 201 and b["status"] == "Bị chặn trùng"
    assert b["message"] == "Khách đã có người phụ trách"
    text = str(b)
    assert "u-an" not in text and "Nguyễn Văn An" not in text and "KH-" not in text


def test_ac04_first_registration_wins(ch, call):
    s, b = call("post", f"{DS}/registrations", MINH, _reg_payload("0399990001", "Công ty Mới Y"))
    assert s == 201 and b["status"] == "Chờ duyệt"
    s, r = call("post", f"{BO}/channel/registrations/{b['id']}/approve", QLK, {})
    assert s == 200 and r["status"] == "Bảo vệ – chờ đơn đầu" and r["customerId"]
    s, b2 = call("post", f"{DS}/registrations", TP, _reg_payload("0399990001", "Công ty Mới Y"))
    assert b2["status"] == "Bị chặn trùng" and b2["message"] == "Khách đã có người phụ trách"


def test_ac05_stage1_expires_after_60_days(ch, call):
    _, b = call("post", f"{DS}/registrations", MINH, _reg_payload("0399990002", "Công ty Z"))
    call("post", f"{BO}/channel/registrations/{b['id']}/approve", QLK, {})
    _advance(call, 54)
    assert any("Công ty Z" in n.body for n in _notes(MINH, "Khách sắp hết bảo vệ"))
    _advance(call, 7)
    r = db.session.get(CustomerRegistration, b["id"])
    db.session.refresh(r)
    assert r.status == "Hết bảo vệ"
    s, b2 = call("post", f"{DS}/registrations", TP, _reg_payload("0399990002", "Công ty Z"))
    assert b2["status"] == "Chờ duyệt"  # Sales khác đăng ký được


def test_partner_sees_only_protected_customers(ch, call):
    _, cs = call("get", f"{DS}/customers", MINH)
    assert {c["name"] for c in cs} >= {"Công ty TNHH TM Xăng dầu Phước Thành", "Thép Việt Long"}
    assert next(c for c in cs if c["name"] == "Thép Việt Long")["customerId"] is None
    _, orders = call("get", f"{DS}/orders", MINH)
    assert orders and all(o["customerId"] == "c-stt1" for o in orders)


# ---------------- AC-06 … AC-08: báo giá, đơn ----------------
def test_ac06_giveaway_within_commission_auto(ch, call):
    s, b = call("post", f"{DS}/quotes", MINH, {"customerId": "c-stt1", "lines": [{"productId": "p-do", "qty": 20000,
                                                                                     "giveaway": 40}]})
    assert s == 201, b
    assert b["doc"]["status"] == "Đã duyệt" and b["check"]["auto"] is True
    line = b["doc"]["lines"][0]
    assert line["commissionRate"] == 120 and line["giveaway"] == 40 and line["commissionUnit"] == 80
    assert line["price"] == line["basePrice"] - 40


def test_ac07_giveaway_over_commission_needs_approval(ch, call):
    s, b = call("post", f"{DS}/quotes", MINH, {"customerId": "c-stt1", "lines": [{"productId": "p-do", "qty": 20000,
                                                                                     "giveaway": 150}]})
    assert s == 201
    assert b["doc"]["status"] == "Chờ duyệt"
    assert [v["code"] for v in b["check"]["violations"]] == ["CHANNEL_DISCOUNT"]
    assert "vượt 30 đ/lít" in b["check"]["violations"][0]["detail"]
    assert b["doc"]["lines"][0]["commissionUnit"] == 0


def test_ac08_first_order_waits_verification_then_prepaid(ch, call):
    s, b = call("post", f"{DS}/orders", MINH, {"customerId": "c-stt3", "deliveryDate": "2026-11-27T08:00:00+07:00",
                                               "lines": [{"productId": "p-do", "qty": 10000, "giveaway": 20}]})
    assert s == 201, b
    o = b["doc"]
    assert o["status"] == "Chờ xác minh" and b["check"]["verification"] is True
    assert o["paymentTerm"] == "Trả trước"
    assert _notes(QLK, "Đơn đầu cần xác minh khách")
    s, b = call("post", f"{BO}/channel/orders/{o['id']}/verify", QLK, {"called": True})
    assert s == 409  # danh mục chưa đủ
    s, b = call("post", f"{BO}/channel/orders/{o['id']}/verify", QLK, {"called": True, "profile": True})
    assert s == 200 and b["order"]["status"] == "Đã duyệt"
    # đơn thứ hai không còn chờ xác minh (KB-R6)
    s, b = call("post", f"{DS}/orders", MINH, {"customerId": "c-stt3", "deliveryDate": "2026-11-28T08:00:00+07:00",
                                               "lines": [{"productId": "p-do", "qty": 5000}]})
    assert b["doc"]["status"] == "Đã duyệt"


# ---------------- AC-09 … AC-12: ghi nhận hoa hồng ----------------
def test_ac09_ac10_issue_then_paid_late_20_days(ch, call):
    inv = _invoice("o-105-stt", 20000, due_days_ago=20)  # dòng đơn: DO, nhường 40 → 80 đ/lít
    _issue(call, inv)
    [e] = _entries(inv)
    assert e.status == "Chờ khách trả" and e.amount == 1_600_000
    _, mine = call("get", f"{DS}/commissions", MINH, query={"status": "Chờ khách trả"})
    assert any(x["id"] == e.id for x in mine)
    _pay_full(call, inv)
    [e] = _entries(inv)
    assert e.status == "Đủ điều kiện" and e.late_factor == 0.7 and e.amount == 1_120_000
    assert db.session.scalars(select(JournalEntry).where(JournalEntry.debit == "641", JournalEntry.credit == "3388",
                                                         JournalEntry.amount == 1_120_000)).first()


def test_ac11_overdue_61_days_void(ch, call):
    inv = _invoice("o-105-stt", 20000, due_days_ago=58)
    _issue(call, inv)
    _advance(call, 2)
    assert _entries(inv)[0].status == "Chờ khách trả"
    _advance(call, 1.1)
    e = _entries(inv)[0]
    assert e.status == "Không đủ điều kiện" and e.amount == 0


def test_unallocate_returns_to_waiting(ch, call):
    """HH-R6: đảo phân bổ khi chưa vào bảng kỳ → quay về Chờ khách trả."""
    from app.modules.dropship.services.commissions import on_invoice_payment

    inv = _invoice("o-105-stt", 10000)
    _issue(call, inv)
    _pay_full(call, inv)
    assert _entries(inv)[0].status == "Đủ điều kiện"
    i = db.session.get(Invoice, inv)
    i.paid = 0  # tương đương hủy phân bổ phiếu thu (TT-R7)
    on_invoice_payment(i)
    db.session.commit()
    assert _entries(inv)[0].status == "Chờ khách trả"


def _statement_flow(call, period="2026-11"):
    s, sts = call("post", f"{BO}/channel/statements/generate", QLK, {"period": period})
    assert s == 200, sts
    return {x["partnerId"]: x for x in sts}


def _approve_and_pay(call, sid):
    assert call("post", f"{DS}/statements/{sid}/confirm", MINH, {"otp": "111111"})[0] == 200
    for u in (QLK, "u-mai"):
        s, r = call("post", f"{BO}/channel/statements/approve", u, {"ids": [sid]})
        assert r[0]["ok"], r
    s, r = call("post", f"{BO}/channel/statements/pay", "u-lan", {"ids": [sid]})
    assert r[0]["ok"] and r[0]["status"] == "Đã chi", r


def test_ac12_adjustment_after_paid_clawback(ch, call):
    from app.modules.finance.services.invoices import issue_invoice
    from app.core.services import Actor

    inv = _invoice("o-105-stt", 20000)
    _issue(call, inv)
    _pay_full(call, inv)
    st = _statement_flow(call)["sp-minh"]
    _approve_and_pay(call, st["id"])
    assert _entries(inv)[0].status == "Đã chi"
    # HĐ điều chỉnh giảm 2.000 lít tháng 12 (gọi thẳng nghiệp vụ phát hành HĐ điều chỉnh – HH-R4)
    _advance(call, 6)
    orig = db.session.get(Invoice, inv)
    l0 = orig.lines[0]
    line = finance_rules.invoice_line(inventory_rules.product(l0.product_id), -2000, l0.price_incl_vat)
    adj = Invoice(id=new_id("i"), template="1", symbol=orig.symbol, customer_id=orig.customer_id, delivery_ids=[],
                  date=now(), due_date=orig.due_date, total=finance_rules.invoice_total([line]), paid=0, status="Nháp",
                  adjusts_id=orig.id, created_at=now())
    adj.lines = [InvoiceLine(**line)]
    adj.order = orig.order
    db.session.add(adj)
    issue_invoice(Actor("u-ha", "KTBH"), adj)
    db.session.commit()
    claw = [e for e in _entries(inv) if e.kind == "Thu hồi"]
    assert len(claw) == 1 and claw[0].amount == -160_000 and claw[0].status == "Đủ điều kiện"
    dec = _statement_flow(call, "2026-12")
    s = db.session.get(CommissionStatement, dec["sp-minh"]["id"])
    assert any(e.kind == "Thu hồi" and e.amount == -160_000 for e in s.entries)


# ---------------- AC-13, AC-14: bảng kỳ ----------------
def test_ac13_auto_confirm_after_3_days(ch, call):
    st = _statement_flow(call)["sp-minh"]
    assert st["status"] == "Chờ Sales xác nhận"
    _advance(call, 3.01)
    s = db.session.get(CommissionStatement, st["id"])
    db.session.refresh(s)
    assert s.status == "Chờ duyệt" and "Coi như đồng ý" in s.confirm_note


def test_ac14_individual_pit_and_journal(ch, call):
    inv = _invoice("o-105-stt", 40000)  # 40.000 × 80 = 3.200.000 ≥ ngưỡng 2.000.000
    _issue(call, inv)
    _pay_full(call, inv)
    st = _statement_flow(call)["sp-minh"]
    assert st["tax"] == round(st["gross"] * 0.1) and st["net"] == st["gross"] - st["tax"]
    _approve_and_pay(call, st["id"])
    j = db.session.scalars(select(JournalEntry).where(JournalEntry.event.like("%hoa hồng%"))).all()
    assert any(x.debit == "3388" and x.credit == "112" and x.amount == st["net"] for x in j)
    assert any(x.debit == "3388" and x.credit == "3335" and x.amount == st["tax"] for x in j)
    assert call("get", f"{DS}/statements/{st['id']}", MINH)[1]["status"] == "Đã chi"


def test_statement_dispute_splits_line(ch, call):
    st = _statement_flow(call)["sp-minh"]
    _, d = call("get", f"{DS}/statements/{st['id']}", MINH)
    eid = d["entries"][0]["id"]
    s, d2 = call("post", f"{DS}/statements/{st['id']}/dispute", MINH, {"entryId": eid, "note": "Sai số lít"})
    assert s == 200 and all(e["id"] != eid for e in d2["entries"]) and d2["disputes"]
    assert db.session.get(CommissionEntry, eid).status == "Tạm giữ"
    s, _ = call("post", f"{BO}/channel/statements/{st['id']}/answer", QLK,
                {"entryId": eid, "result": "keep", "answer": "Đúng theo HĐ"})
    assert s == 200
    db.session.expire_all()
    assert db.session.get(CommissionEntry, eid).status == "Đủ điều kiện"


def test_approval_order_enforced(ch, call):
    st = _statement_flow(call)["sp-minh"]
    call("post", f"{DS}/statements/{st['id']}/confirm", MINH, {"otp": "111111"})
    _, r = call("post", f"{BO}/channel/statements/approve", "u-mai", {"ids": [st["id"]]})
    assert not r[0]["ok"] and "Quản lý kênh" in r[0]["error"]


# ---------------- AC-15, AC-16 ----------------
def test_ac15_other_customer_order_forbidden_and_logged(ch, call):
    s, b = call("get", f"{DS}/orders/o-stt-kl1", MINH)  # đơn của khách Tuấn Phát
    assert s == 403
    logs = db.session.scalars(select(StatusHistory).where(StatusHistory.doc_type == "partner",
                                                          StatusHistory.doc_id == "sp-minh")).all()
    assert any("ngoài phạm vi" in (h.note or "") for h in logs)
    assert call("get", f"{DS}/orders/o-107-stt", MINH)[0] == 200


def test_ac16_referral_link_creates_registration_and_draft_quote(ch, call):
    s, info = call("get", f"{DS}/public/r/MINH26")
    assert s == 200 and info["partnerName"] == "Phạm Văn Minh"
    s, b = call("post", f"{DS}/public/r/MINH26", None, {
        "name": "Công ty TNHH Gas Bình An", "taxCode": "0388887777", "phone": "0909555444", "productId": "p-e5",
        "liters": 15000, "address": "Bình Chánh"})
    assert s == 201 and b["ok"]
    r = db.session.scalars(select(CustomerRegistration).where(CustomerRegistration.tax_code == "0388887777")).one()
    assert r.partner_id == "sp-minh" and r.source == "Link giới thiệu" and r.status == "Chờ duyệt"
    assert _notes(MINH, "Có yêu cầu báo giá qua link giới thiệu")
    call("post", f"{BO}/channel/registrations/{r.id}/approve", QLK, {})
    _, qs = call("get", f"{DS}/quotes", MINH)
    q = next(x for x in qs if x["customerName"].startswith("Công ty TNHH Gas"))
    assert q["status"] == "Nháp" and q["lines"][0]["qty"] == 15000


def test_dashboard_and_home(ch, call):
    s, d = call("get", f"{BO}/channel/dashboard", "u-hung")
    assert s == 200 and d["totals"]["partnersActive"] == 2 and d["partners"][0]["code"] == "STT-0001"
    s, h = call("get", f"{DS}/home", MINH)
    assert s == 200 and h["tiles"]["eligible"] > 0 and h["tiles"]["waiting"] > 0
