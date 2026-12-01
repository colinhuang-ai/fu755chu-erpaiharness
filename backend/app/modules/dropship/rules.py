"""Quy tắc thuần của kênh Sales thị trường: kiểm tra trùng, tính hoa hồng, hệ số trả muộn, phạm vi dữ liệu."""

import re
from datetime import timedelta

from sqlalchemy import or_, select

from app.core.clock import aware, now
from app.extensions import db
from app.modules.dropship.models import (
    P_ACTIVE,
    PROTECTED,
    CommissionPolicy,
    CustomerRegistration,
    SalesPartner,
)
from app.modules.hrm.models import EXTERNAL_ROLES, User
from app.modules.inventory import rules as inventory_rules
from app.modules.sales.models import Customer, Order, Quote


# Tham số đề xuất – xem SPEC-BH-50 mục 17 (câu hỏi mở)
CHANNEL_PARAMS = {
    "active_customer_days": 365,  # BV-R1: khách công ty có đơn trong 12 tháng → chặn (BV-R7)
    "internal_quote_days": 90,  # BV-R1: NV KD đã báo giá trong 90 ngày → chặn
    "stage1_days": 60,  # BV-R3
    "stage1_extend_days": 30,  # BV-R3 gia hạn một lần
    "stage2_days": 365,  # BV-R4
    "renew_min_liters": 50_000,  # BV-R4
    "renew_max_overdue_days": 60,  # BV-R4
    "idle_days": 180,  # BV-R5: ngừng mua 6 tháng
    "warn_days": 7,  # thông báo sắp hết bảo vệ
    "max_stage1": 50,  # BV-R9
    "void_overdue_days": 60,  # HH-R2: quá 60 ngày → Không đủ điều kiện
    "late_factors": [(15, 1.0), (30, 0.7), (60, 0.4)],  # HH-R2: (đến số ngày quá hạn, hệ số)
    "confirm_days": 3,  # HT-R2
    "pit_rate": 0.10,  # HT-R3: thuế TNCN cá nhân không ký HĐLĐ
    "pit_threshold": 2_000_000,  # HT-R3
    "gd_threshold": 200_000_000,  # HT-R4: tổng hoa hồng kênh trong kỳ cần GĐ duyệt
    "min_payout": 200_000,  # HT-R6
    "contract_version": "HDCTV-2026.1",
}


def camelize(v):
    """Khóa dict snake_case → camelCase cho các response không có schema (home, dashboard, pricing)."""
    from datetime import datetime as _dt

    from app.core.schemas import camelcase

    if isinstance(v, dict):
        return {camelcase(k) if isinstance(k, str) and "_" in k and not k.startswith("p-") else k: camelize(x)
                for k, x in v.items()}
    if isinstance(v, list):
        return [camelize(x) for x in v]
    if isinstance(v, _dt):
        return v.isoformat()
    return v


def norm_tax(s: str | None) -> str:
    return re.sub(r"\D", "", s or "")


def norm_phone(s: str | None) -> str:
    d = re.sub(r"\D", "", s or "")
    return "0" + d[2:] if d.startswith("84") else d


# ---------------- Hồ sơ Sales (ST-R1) ----------------
def partner_flags(p: SalesPartner) -> list[dict]:
    """ST-R1: trùng CCCD / SĐT / tài khoản với nhân viên đang làm việc (chặn) hoặc với Sales khác (cảnh báo)."""
    flags = []
    phone, id_no = norm_phone(p.phone), (p.id_no or "").strip()
    for u in db.session.scalars(select(User).where(User.role.not_in(EXTERNAL_ROLES))):
        if id_no and u.id_no and u.id_no == id_no:
            flags.append({"level": "block", "text": f"CCCD trùng nhân viên {u.name} – nhân viên không được làm Sales thị trường"})
        elif phone and u.phone and norm_phone(u.phone) == phone:
            flags.append({"level": "block", "text": f"SĐT trùng nhân viên {u.name}"})
    q = select(SalesPartner).where(SalesPartner.id != p.id)
    for o in db.session.scalars(q):
        same = [k for k, a, b in (("CCCD", id_no, o.id_no), ("SĐT", phone, norm_phone(o.phone)),
                                  ("tài khoản ngân hàng", p.bank_account, o.bank_account)) if a and a == b]
        if same:
            flags.append({"level": "block", "text": f"Trùng {', '.join(same)} với Sales {o.code}"})
    return flags


def missing_profile(p: SalesPartner) -> list[str]:
    """Trường bắt buộc mục 4.1."""
    need = [("name", "Họ tên / tên tổ chức"), ("id_no", "CCCD / giấy phép kinh doanh"), ("tax_code", "Mã số thuế"),
            ("phone", "SĐT"), ("email", "Email"), ("bank_account", "Tài khoản ngân hàng"), ("region", "Khu vực hoạt động")]
    out = [label for f, label in need if not getattr(p, f)]
    if not p.kyc_photos:
        out.append("Ảnh CCCD hai mặt và chân dung" if p.kind == "Cá nhân" else "Giấy chứng nhận ĐKKD")
    if not p.not_employee:
        out.append("Cam kết không phải nhân viên, khai báo người liên quan")
    if not p.data_consent:
        out.append("Đồng ý xử lý dữ liệu cá nhân")
    return out


def can_sell(p: SalesPartner) -> str | None:
    """ST-R3, ST-R4: chỉ Hoạt động mới đăng ký khách, báo giá, lên đơn. Trả lý do nếu không được."""
    if p.status == P_ACTIVE:
        return None
    if p.status == "Chờ ký hợp đồng":
        return "Bạn cần ký hợp đồng cộng tác trước khi đăng ký khách và báo giá (ST-R3)"
    return f"Tài khoản Sales đang {p.status} – không tạo được báo giá, đơn hay đăng ký khách"


# ---------------- Đăng ký khách (BV-R1) ----------------
def registration_check(partner: SalesPartner, tax_code: str, contact_phone: str = "", name: str = "",
                       region: str = "", exclude_id: str | None = None) -> dict:
    """BV-R1 + mục 11. Trả {block: lý do nội bộ | None, warnings: [...], customer: khách công ty cũ (BV-R7)}."""
    t = now()
    tax = norm_tax(tax_code)
    block = None
    customer = db.session.scalars(select(Customer).where(Customer.tax_code == tax)).first() if tax else None
    if tax and (tax in [norm_tax(x) for x in partner.related_tax_codes or []] or tax == norm_tax(partner.tax_code)):
        block = "MST thuộc Sales hoặc doanh nghiệp người liên quan đã khai báo (mục 11)"
    other = db.session.scalars(select(CustomerRegistration).where(
        CustomerRegistration.tax_code == tax, CustomerRegistration.status.in_((*PROTECTED, "Chờ duyệt", "Tranh chấp")),
        CustomerRegistration.id != (exclude_id or ""))).first() if tax else None
    if not block and other:
        block = ("Khách đang được bảo vệ cho Sales khác" if other.partner_id != partner.id
                 else "Bạn đã đăng ký khách này") + f" ({other.no})"
    if not block and customer:
        last = db.session.scalars(select(Order.date).where(Order.customer_id == customer.id, Order.status != "Đã hủy")
                                  .order_by(Order.date.desc()).limit(1)).first()
        if last and aware(last) >= t - timedelta(days=CHANNEL_PARAMS["active_customer_days"]):
            block = f"Khách công ty đang hoạt động ({customer.code}, đơn gần nhất {aware(last):%d/%m/%Y})"
        else:
            q = db.session.scalars(select(Quote.date).where(
                Quote.customer_id == customer.id, Quote.channel.is_(None),
                Quote.date >= t - timedelta(days=CHANNEL_PARAMS["internal_quote_days"])).limit(1)).first()
            if q:
                block = f"NV kinh doanh đã báo giá cho khách trong {CHANNEL_PARAMS['internal_quote_days']} ngày gần nhất"
    if not block and customer is None and tax:
        q = db.session.scalars(select(Quote).where(Quote.channel.is_(None), Quote.prospect.is_not(None),
                                                   Quote.date >= t - timedelta(days=CHANNEL_PARAMS["internal_quote_days"]))).all()
        if any(norm_tax((x.prospect or {}).get("taxCode")) == tax for x in q):
            block = "NV kinh doanh đã báo giá cho khách tiềm năng này trong 90 ngày gần nhất"
    warnings = []
    phone = norm_phone(contact_phone)
    if phone:
        for c in db.session.scalars(select(Customer)):
            if any(norm_phone(l.phone) == phone for l in c.locations):
                warnings.append(f"SĐT người liên hệ trùng khách {c.code} {c.short}")
        if phone == norm_phone(partner.phone):
            warnings.append("SĐT người liên hệ trùng SĐT của chính Sales")
    if name:
        key = re.sub(r"\b(công ty|cty|tnhh|cổ phần|cp|dntn|hộ kinh doanh)\b", "", name.lower()).strip()
        for c in db.session.scalars(select(Customer).where(Customer.tax_code != tax)):
            if key and key in c.name.lower():
                warnings.append(f"Tên gần giống khách {c.code} {c.short}")
    return {"block": block, "warnings": warnings, "customer": customer}


def stage1_count(partner_id: str) -> int:
    return len(db.session.scalars(select(CustomerRegistration.id).where(
        CustomerRegistration.partner_id == partner_id,
        CustomerRegistration.status.in_(("Bảo vệ – chờ đơn đầu", "Chờ duyệt")))).all())


def protection_of(customer_id: str) -> CustomerRegistration | None:
    """Đăng ký đang bảo vệ khách (giai đoạn 1 hoặc 2)."""
    return db.session.scalars(select(CustomerRegistration).where(
        CustomerRegistration.customer_id == customer_id, CustomerRegistration.status.in_(PROTECTED))).first()


def visible_customer_ids(partner_id: str) -> set[str]:
    """BM-R2: dữ liệu Sales xem được lọc theo danh sách khách đang bảo vệ."""
    return set(db.session.scalars(select(CustomerRegistration.customer_id).where(
        CustomerRegistration.partner_id == partner_id, CustomerRegistration.status.in_(PROTECTED),
        CustomerRegistration.customer_id.is_not(None))))


# ---------------- Chính sách & hoa hồng (mục 7, 8) ----------------
def policy_of(p: SalesPartner) -> CommissionPolicy | None:
    if p.policy_id:
        pol = db.session.get(CommissionPolicy, p.policy_id)
        if pol and pol.status == "Hiệu lực":
            return pol
    return db.session.scalars(select(CommissionPolicy).where(CommissionPolicy.status == "Hiệu lực")
                              .order_by(CommissionPolicy.effective_from).limit(1)).first()


def line_commission(policy: CommissionPolicy | None, product_id: str, giveaway: int) -> dict:
    """Cách A: rate − nhường. Cách B: (biên kênh − nhường) ÷ (1 + VAT) × tỷ lệ chia. Nhường vượt → hoa hồng 0 (KB-R2)."""
    rate = int((policy.rates or {}).get(product_id, 0)) if policy else 0
    giveaway = max(0, int(giveaway or 0))
    if giveaway > rate or rate == 0:
        unit = 0.0
    elif policy.method == "B":
        vat = inventory_rules.product(product_id).vat_rate
        unit = round((rate - giveaway) / (1 + vat) * policy.share_pct / 100, 2)
    else:
        unit = float(rate - giveaway)
    return {"commission_rate": rate, "giveaway": giveaway, "commission_unit": unit,
            "policy_code": policy.code if policy else None}


def late_factor(days_late: int) -> float:
    """HH-R2: hệ số theo số ngày từ hạn đến ngày thu đủ."""
    for upto, f in CHANNEL_PARAMS["late_factors"]:
        if days_late <= upto:
            return f
    return 0.0


def partner_of_user(user_id: str) -> SalesPartner | None:
    return db.session.scalars(select(SalesPartner).where(SalesPartner.user_id == user_id)).first()


def find_partner_by_phone_or_id(phone: str, id_no: str = "") -> SalesPartner | None:
    conds = [SalesPartner.phone == phone]
    if id_no:
        conds.append(SalesPartner.id_no == id_no)
    return db.session.scalars(select(SalesPartner).where(or_(*conds))).first()
