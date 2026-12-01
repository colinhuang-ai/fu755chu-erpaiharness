"""Dữ liệu mẫu kênh Sales thị trường (SPEC-BH-50) – nạp sau seed.json.

- Quản lý kênh Trương Minh Quân (QLK); 4 Sales thị trường ở các trạng thái khác nhau; 2 chính sách (cách A, cách B)
- Khách của kênh: Phước Thành (giai đoạn 2, có 2 đơn đã giao – nhân bản từ chuỗi o-105 / o-107 của seed),
  Kim Long (giai đoạn 1, sắp hết bảo vệ, đơn đầu Chờ xác minh), Sao Mai (giai đoạn 1, chưa có đơn)
- Đăng ký chờ duyệt (qua link giới thiệu), đăng ký bị chặn trùng
- Dòng hoa hồng: Đủ điều kiện (HĐ đã thu), Chờ khách trả (HĐ chưa đến hạn)
"""

import copy
import json
from datetime import datetime

from sqlalchemy import select

from app.core.clock import VN_TZ
from app.core.models import DocSequence, Notification, StatusHistory
from app.extensions import db
from app.modules.dropship import rules as R
from app.modules.dropship.models import (
    CommissionEntry,
    CommissionPolicy,
    CustomerRegistration,
    SalesPartner,
)
from app.modules.hrm.models import User
from app.modules.sales.models import Customer, DeliveryLocation, Order, OrderLine, PricePeriod
from app.seed import SEED_FILE, load_docs


def T(s: str) -> datetime:
    return datetime.fromisoformat(s).replace(tzinfo=VN_TZ)


EMPLOYEE_ID_NO = {"u-an": "079090001234", "u-bich": "079191002345", "u-khoa": "079085003456", "u-hung": "079078004567"}


def _hist(doc_type, doc_id, rows):
    return [StatusHistory(doc_type=doc_type, doc_id=doc_id, at=T(at), actor_id=by, from_status=f, to_status=to, note=note)
            for at, by, f, to, note in rows]


def _clone_chain(s: dict, order_id: str, suffix: str, customer_id: str, location_id: str, inv_no: str) -> dict:
    """Nhân bản đơn → LXK → PGN → HĐ của seed sang khách khác (id, số chứng từ mới; không gắn chuyến)."""
    o = copy.deepcopy(next(x for x in s["orders"] if x["id"] == order_id))
    rels = [copy.deepcopy(r) for r in s["releases"] if r["orderId"] == order_id]
    rel_ids = {r["id"] for r in rels}
    dls = [copy.deepcopy(g) for g in s["deliveries"] if g["releaseId"] in rel_ids]
    invs = [copy.deepcopy(i) for i in s["invoices"] if i["orderId"] == order_id]
    m = lambda x: f"{x}-{suffix}"  # noqa: E731
    o.update(id=m(o["id"]), no=o["no"].replace("DH-", "DH-STT-"), customerId=customer_id, locationId=location_id,
             quoteId=None, approvalId=None, contractId=None, salesRepId="u-quan", createdBy="u-stt-minh")
    for l in o["lines"]:
        l["id"] = m(l["id"])
    for r in rels:
        r.update(id=m(r["id"]), no=r["no"] + "S", orderId=o["id"], customerId=customer_id, locationId=location_id,
                 tripId=None)
        for l in r["lines"]:
            l.update(id=m(l["id"]), orderLineId=m(l["orderLineId"]))
    for g in dls:
        g.update(id=m(g["id"]), no=g["no"] + "S", releaseId=m(g["releaseId"]), customerId=customer_id,
                 locationId=location_id)
    for i in invs:
        i.update(id=m(i["id"]), number=inv_no, cqtCode=f"M1-26-{inv_no}-5A7B", customerId=customer_id,
                 orderId=o["id"], deliveryIds=[m(d) for d in i["deliveryIds"]])
    return {"orders": [o], "releases": rels, "deliveries": dls, "invoices": invs}


def load_channel_seed() -> None:
    if db.session.get(User, "u-quan"):
        return  # đã nạp
    s = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    add = db.session.add_all

    for uid, no in EMPLOYEE_ID_NO.items():
        u = db.session.get(User, uid)
        if u:
            u.id_no = no
    add([
        User(id="u-quan", name="Trương Minh Quân", role="QLK", title="Quản lý kênh Sales thị trường", phone="0903 456 111",
             id_no="079088005678"),
        User(id="u-stt-minh", name="Phạm Văn Minh", role="STT", title="Sales thị trường", phone="0912345678"),
        User(id="u-stt-tp", name="Công ty TNHH Môi giới Tuấn Phát", role="STT", title="Sales thị trường",
             phone="0988111222"),
        User(id="u-stt-hoa", name="Lê Thị Hoa", role="STT", title="Sales thị trường", phone="0977333444"),
        User(id="u-stt-binh", name="Đặng Văn Bình", role="STT", title="Sales thị trường", phone="0966555666"),
    ])
    add([
        CommissionPolicy(id="cp-a", code="CS-A-2610", name="Hoa hồng đ/lít cố định – mặc định", method="A",
                         rates={"p-ron95": 80, "p-e5": 80, "p-do": 120}, share_pct=100, tier_threshold=100_000,
                         tier_bonus=20, new_customer_bonus=1_000_000, new_customer_min_liters=10_000,
                         effective_from=T("2026-10-01T00:00"), status="Hiệu lực", version_no=1, created_by="u-quan",
                         approved_by="u-hung", approved_at=T("2026-09-22T10:00"), note="Cách A (Q1) – mức đề xuất mục 7.1"),
        CommissionPolicy(id="cp-b", code="CS-B-2610", name="Chia chênh lệch giá sàn – hạng Vàng", method="B",
                         rates={"p-ron95": 300, "p-e5": 300, "p-do": 400}, share_pct=80, tier_threshold=100_000,
                         tier_bonus=20, new_customer_bonus=1_000_000, new_customer_min_liters=10_000,
                         effective_from=T("2026-10-01T00:00"), status="Hiệu lực", version_no=1, created_by="u-quan",
                         approved_by="u-hung", approved_at=T("2026-09-22T10:05"),
                         note="Cách B – biên kênh đ/lít, tỷ lệ chia 80% (mục 7.2)"),
    ])
    db.session.flush()
    common = dict(not_employee=True, data_consent=True, kyc_photos=True, manager_id="u-quan", flags=[],
                  related_tax_codes=[])
    add([
        SalesPartner(id="sp-minh", code="STT-0001", user_id="u-stt-minh", kind="Cá nhân", name="Phạm Văn Minh",
                     id_no="079095111222", tax_code="8456123789", phone="0912345678", email="minh.pv@gmail.com",
                     bank_account="0071000123456", bank_name="Vietcombank CN Nam Sài Gòn", region="TP.HCM – Nhà Bè",
                     tier="Bạc", policy_id="cp-a", status="Hoạt động", contract_version="HDCTV-2026.1",
                     contract_signed_at=T("2026-09-25T16:10"), contract_ip="113.161.22.10", referral_code="MINH26",
                     created_at=T("2026-09-20T09:00"), **common),
        SalesPartner(id="sp-tp", code="STT-0002", user_id="u-stt-tp", kind="Tổ chức",
                     name="Công ty TNHH Môi giới Tuấn Phát", id_no="0316554433", tax_code="0316554433",
                     phone="0988111222", email="lienhe@tuanphat.vn", bank_account="1903345566778",
                     bank_name="Techcombank CN Bình Dương", region="Bình Dương – Đồng Nai", tier="Vàng", policy_id="cp-b",
                     status="Hoạt động", contract_version="HDCTV-2026.1", contract_signed_at=T("2026-09-28T10:30"),
                     contract_ip="14.241.100.5", referral_code="TPHAT1", created_at=T("2026-09-26T08:00"), **common),
        SalesPartner(id="sp-hoa", code="STT-0003", user_id="u-stt-hoa", kind="Cá nhân", name="Lê Thị Hoa",
                     id_no="079197333444", tax_code="8456999111", phone="0977333444", email="hoa.le@gmail.com",
                     bank_account="0441000777888", bank_name="Vietcombank CN Tân Bình", region="TP.HCM – Thủ Đức",
                     tier="Đồng", status="Chờ xét duyệt", referral_code="HOA777", created_at=T("2026-11-24T20:15"),
                     **common),
        SalesPartner(id="sp-binh", code="STT-0004", user_id="u-stt-binh", kind="Cá nhân", name="Đặng Văn Bình",
                     id_no="079093555666", tax_code="8456222333", phone="0966555666", email="binh.dv@gmail.com",
                     bank_account="102870555666", bank_name="VietinBank CN 7", region="TP.HCM – Quận 7", tier="Đồng",
                     policy_id="cp-a", status="Chờ ký hợp đồng", referral_code="BINH09", created_at=T("2026-11-20T09:00"),
                     **common),
    ])
    add([*_hist("partner", "sp-minh", [("2026-09-20T09:00", "u-stt-minh", None, "Đã đăng ký", "Tự đăng ký trên app"),
                                       ("2026-09-20T21:00", "u-stt-minh", "Đã đăng ký", "Chờ xét duyệt", None),
                                       ("2026-09-22T10:00", "u-quan", "Chờ xét duyệt", "Chờ ký hợp đồng", None),
                                       ("2026-09-25T16:10", "u-stt-minh", "Chờ ký hợp đồng", "Hoạt động",
                                        "Ký hợp đồng HDCTV-2026.1 bằng OTP")]),
         *_hist("partner", "sp-tp", [("2026-09-26T08:00", "u-stt-tp", None, "Đã đăng ký", "Qua lời mời của quản lý kênh"),
                                     ("2026-09-27T09:00", "u-quan", "Chờ xét duyệt", "Chờ ký hợp đồng", None),
                                     ("2026-09-28T10:30", "u-stt-tp", "Chờ ký hợp đồng", "Hoạt động",
                                      "Ký hợp đồng HDCTV-2026.1 bằng OTP")]),
         *_hist("partner", "sp-hoa", [("2026-11-24T20:15", "u-stt-hoa", None, "Đã đăng ký", "Tự đăng ký trên app"),
                                      ("2026-11-25T07:40", "u-stt-hoa", "Đã đăng ký", "Chờ xét duyệt", None)]),
         *_hist("partner", "sp-binh", [("2026-11-20T09:00", "u-stt-binh", None, "Đã đăng ký", "Tự đăng ký trên app"),
                                       ("2026-11-24T14:00", "u-quan", "Chờ xét duyệt", "Chờ ký hợp đồng", None)])])

    # ---- Khách của kênh ----
    def customer(cid, code, name, short, ctype, tax, loc):
        db.session.add(Customer(
            id=cid, code=code, name=name, short=short, type=ctype, tax_code=tax, billing_address=loc["address"],
            sales_rep_id="u-quan", credit_limit=0, payment_term_days=30 if cid == "c-stt1" else 0,
            prepaid=cid != "c-stt1", discount_source="Không có chiết khấu hợp đồng", discount_per_liter={},
            bank_accounts=[], prepaid_balance=0, pricing_basis="Xuất kho", billing_basis="L15", auto_invoice=False,
            is_prospect=False, auto_dunning=True))
        db.session.flush()
        db.session.add(DeliveryLocation(customer_id=cid, **loc))

    customer("c-stt1", "KH-STT-0001", "Công ty TNHH TM Xăng dầu Phước Thành", "Phước Thành", "Đại lý", "0318889991",
             {"id": "c-stt1-l1", "name": "Kho Phước Thành – Nhà Bè", "address": "Nguyễn Bình, Phú Xuân, Nhà Bè",
              "region": "V1", "receiver": "Võ Thành Phước", "phone": "0909 771 223", "x": 470, "y": 455})
    customer("c-stt2", "KH-STT-0002", "Công ty CP Xây dựng Kim Long", "Kim Long", "Khách công nghiệp", "3702223344",
             {"id": "c-stt2-l1", "name": "Công trường KCN Mỹ Phước 3", "address": "KCN Mỹ Phước 3, Bến Cát, Bình Dương",
              "region": "V2", "receiver": "Nguyễn Hữu Long", "phone": "0918 222 456", "x": 300, "y": 120})
    customer("c-stt3", "KH-STT-0003", "Công ty CP Vận tải Sao Mai", "Sao Mai", "Khách công nghiệp", "0317770022",
             {"id": "c-stt3-l1", "name": "Bãi xe Sao Mai – Quận 7", "address": "Đào Trí, Phú Thuận, Quận 7",
              "region": "V1", "receiver": "Trần Văn Mai", "phone": "0935 668 001", "x": 430, "y": 400})

    # ---- Hai đơn đã giao của Phước Thành (nhân bản chuỗi seed) ----
    paid = _clone_chain(s, "o-105", "stt", "c-stt1", "c-stt1-l1", "0001301")
    open_ = _clone_chain(s, "o-107", "stt", "c-stt1", "c-stt1-l1", "0001302")
    load_docs({k: paid[k] + open_[k] for k in paid})
    pol_a = db.session.get(CommissionPolicy, "cp-a")
    for oid, giveaway in (("o-105-stt", 40), ("o-107-stt", 0)):
        o = db.session.get(Order, oid)
        o.channel, o.partner_id, o.internal_owner_id = "Sales thị trường", "sp-minh", "u-quan"
        for l in o.lines:
            for k, v in R.line_commission(pol_a, l.product_id, giveaway).items():
                setattr(l, k, v)
    inv_paid = paid["invoices"][0]
    inv_open = open_["invoices"][0]
    from app.modules.finance.models import Invoice

    db.session.get(Invoice, inv_paid["id"]).paid = inv_paid["total"]
    db.session.get(Invoice, inv_open["id"]).paid = 0

    # ---- Đơn đầu của Kim Long chờ xác minh (KB-R4) ----
    period = db.session.scalars(select(PricePeriod).where(PricePeriod.code == "KG-2611-03")).first()
    base = period.base["p-do"]["V2"]
    pol_b = db.session.get(CommissionPolicy, "cp-b")
    comm = R.line_commission(pol_b, "p-do", 40)
    o = Order(id="o-stt-kl1", no="DH-2611-00124", customer_id="c-stt2", sales_rep_id="u-quan", created_by="u-stt-tp",
              date=T("2026-11-26T08:40"), delivery_date=T("2026-11-27T08:00"), delivery_window="08:00–11:00",
              receive_mode="Giao tận nơi", location_id="c-stt2-l1", suggested_warehouse_id="w2",
              payment_term="Trả trước", pricing_basis="Xuất kho", billing_basis="L15", status="Chờ xác minh",
              channel="Sales thị trường", partner_id="sp-tp", internal_owner_id="u-quan",
              note_for_dispatch="Khách mới qua kênh Sales thị trường – liên hệ trước khi giao")
    o.lines = [OrderLine(id="o-stt-kl1-1", position=0, product_id="p-do", qty=12_000, period_code=period.code,
                         base_price=base, discount=40, price=base - 40, **comm)]
    add([o, *_hist("order", o.id, [("2026-11-26T08:40", "u-stt-tp", None, "Nháp", None),
                                   ("2026-11-26T08:41", "u-stt-tp", "Nháp", "Chờ xác minh",
                                    "Đơn đầu của khách mới kênh Sales thị trường – quản lý kênh xác minh (KB-R4)")])])

    # ---- Đăng ký khách ----
    regs = [
        CustomerRegistration(
            id="rg-1", no="DK-2610-00001", partner_id="sp-minh", customer_id="c-stt1", tax_code="0318889991",
            name="Công ty TNHH TM Xăng dầu Phước Thành", customer_type="Đại lý",
            contact={"name": "Võ Thành Phước", "title": "Giám đốc", "phone": "0909771223"},
            location={"address": "Nguyễn Bình, Phú Xuân, Nhà Bè", "region": "V1"},
            demand={"productId": "p-do", "litersPerMonth": 25_000, "currentSupplier": "Petimex"},
            evidence=["Ảnh gặp mặt 03/10", "Danh thiếp"], source="App", status="Bảo vệ – đã có đơn", warnings=[],
            registered_at=T("2026-10-03T10:00"), approved_at=T("2026-10-03T15:00"),
            first_delivery_at=T("2026-11-06T09:30"), protect_until=T("2027-11-06T09:30"),
            verified_at=T("2026-11-05T15:00"),
            verification={"called": True, "profile": True, "license": True, "by": "u-quan", "result": "Đạt",
                          "note": "Gọi số tổng đài tra trên MST, xác nhận GĐ Phước"}),
        CustomerRegistration(
            id="rg-2", no="DK-2610-00002", partner_id="sp-tp", customer_id="c-stt2", tax_code="3702223344",
            name="Công ty CP Xây dựng Kim Long", customer_type="Khách công nghiệp",
            contact={"name": "Nguyễn Hữu Long", "title": "Trưởng ban vật tư", "phone": "0918222456"},
            location={"address": "KCN Mỹ Phước 3, Bến Cát, Bình Dương", "region": "V2"},
            demand={"productId": "p-do", "litersPerMonth": 40_000, "currentSupplier": "Comeco"}, evidence=[],
            source="App", status="Bảo vệ – chờ đơn đầu", warnings=[], registered_at=T("2026-10-02T09:00"),
            approved_at=T("2026-10-03T11:00"), protect_until=T("2026-12-02T11:00")),
        CustomerRegistration(
            id="rg-3", no="DK-2611-00003", partner_id="sp-minh", customer_id="c-stt3", tax_code="0317770022",
            name="Công ty CP Vận tải Sao Mai", customer_type="Khách công nghiệp",
            contact={"name": "Trần Văn Mai", "title": "Phó GĐ", "phone": "0935668001"},
            location={"address": "Đào Trí, Phú Thuận, Quận 7", "region": "V1"},
            demand={"productId": "p-do", "litersPerMonth": 18_000}, evidence=["Tin nhắn Zalo"], source="App",
            status="Bảo vệ – chờ đơn đầu", warnings=[], registered_at=T("2026-11-09T10:00"),
            approved_at=T("2026-11-10T09:00"), protect_until=T("2027-01-09T09:00")),
        CustomerRegistration(
            id="rg-4", no="DK-2611-00004", partner_id="sp-minh", tax_code="0319990011",
            name="Cửa hàng xăng dầu Long Phước", customer_type="Cửa hàng xăng dầu",
            contact={"name": "Lâm Văn Phước", "title": "", "phone": "0909123999"},
            location={"address": "QL50, Phong Phú, Bình Chánh", "region": "V1"},
            demand={"productId": "p-ron95", "litersPerMonth": 30_000, "currentSupplier": "", "fromReferral": True},
            evidence=[], source="Link giới thiệu", status="Chờ duyệt",
            warnings=[],
            registered_at=T("2026-11-26T07:55")),
        CustomerRegistration(
            id="rg-5", no="DK-2611-00005", partner_id="sp-minh", tax_code="0312345678", name="Thép Việt Long",
            customer_type="Khách công nghiệp", contact={"name": "Ngô Quốc Việt", "phone": "0903000111"},
            location={"address": "KCN Hiệp Phước, Nhà Bè", "region": "V1"}, demand={}, evidence=[], source="App",
            status="Bị chặn trùng", block_reason="Khách công ty đang hoạt động (KH-0006, đơn gần nhất 13/11/2026)",
            warnings=[], registered_at=T("2026-11-25T16:20")),
    ]
    add(regs)
    add([*_hist("registration", "rg-1", [("2026-10-03T10:00", "u-stt-minh", None, "Chờ duyệt", None),
                                         ("2026-10-03T15:00", "u-quan", "Chờ duyệt", "Bảo vệ – chờ đơn đầu", None),
                                         ("2026-11-06T09:30", "system", "Bảo vệ – chờ đơn đầu", "Bảo vệ – đã có đơn",
                                          "Đơn đầu đã giao; bảo vệ đến 06/11/2027")]),
         *_hist("registration", "rg-2", [("2026-10-02T09:00", "u-stt-tp", None, "Chờ duyệt", None),
                                         ("2026-10-03T11:00", "u-quan", "Chờ duyệt", "Bảo vệ – chờ đơn đầu", None)]),
         *_hist("registration", "rg-3", [("2026-11-09T10:00", "u-stt-minh", None, "Chờ duyệt", None),
                                         ("2026-11-10T09:00", "u-quan", "Chờ duyệt", "Bảo vệ – chờ đơn đầu", None)]),
         *_hist("registration", "rg-4", [("2026-11-26T07:55", "public", None, "Chờ duyệt", "Qua link giới thiệu")]),
         *_hist("registration", "rg-5", [("2026-11-25T16:20", "u-stt-minh", None, "Bị chặn trùng",
                                          "Khách công ty đang hoạt động")])])

    # ---- Dòng hoa hồng của Phước Thành ----
    for inv, st, elig in ((inv_paid, "Đủ điều kiện", T("2026-11-20T10:15")), (inv_open, "Chờ khách trả", None)):
        o = db.session.get(Order, inv["orderId"])
        for l in inv["lines"]:
            unit = float(o.lines[0].commission_unit or 0)
            amt = round(l["qty"] * unit)
            db.session.add(CommissionEntry(
                id=f"ce-{inv['id']}", partner_id="sp-minh", kind="Hoa hồng", customer_id="c-stt1", order_id=o.id,
                invoice_id=inv["id"], product_id=l["productId"], qty=l["qty"], unit=unit, base_amount=amt,
                amount=amt, late_factor=1 if elig else None, late_days=0 if elig else None, status=st,
                created_at=T(inv["date"][:16]), eligible_at=elig))

    add([
        Notification(id="n-stt-1", at=T("2026-11-26T07:55"), to=["u-quan"], title="Đăng ký khách chờ duyệt",
                     body="DK-2611-00004 · Cửa hàng xăng dầu Long Phước · Sales STT-0001 (qua link giới thiệu)",
                     link="/channel/registrations", kind="warn", read_by=[]),
        Notification(id="n-stt-2", at=T("2026-11-26T08:41"), to=["u-quan"], title="Đơn đầu cần xác minh khách",
                     body="DH-2611-00124 · Công ty CP Xây dựng Kim Long", link="/channel/verifications", kind="warn",
                     read_by=[]),
        Notification(id="n-stt-3", at=T("2026-11-25T07:40"), to=["u-quan"], title="Hồ sơ Sales thị trường chờ xét duyệt",
                     body="STT-0003 Lê Thị Hoa · TP.HCM – Thủ Đức", link="/channel/partners", kind="warn", read_by=[]),
        Notification(id="n-stt-4", at=T("2026-11-20T10:15"), to=["u-stt-minh"], title="Hoa hồng đủ điều kiện",
                     body="HĐ 0001301 đã thu đủ · chờ kỳ chi", link="/commissions", kind="success", read_by=[]),
    ])
    for k, v in {"STT": 4, "KHSTT": 3, "DK": 5, "DH": 124}.items():
        seq = db.session.get(DocSequence, k)
        if seq is None:
            db.session.add(DocSequence(key=k, value=v))
        else:
            seq.value = max(seq.value, v)
    db.session.flush()
