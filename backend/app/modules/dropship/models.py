"""Sales thị trường, chính sách hoa hồng, đăng ký bảo vệ khách, dòng hoa hồng, bảng hoa hồng kỳ (SPEC-BH-50 mục 12.3)."""

from datetime import datetime

from sqlalchemy import BigInteger, Boolean, Float, ForeignKey, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.core.db import HistoryMixin, JsonType, TZDateTime, id_column
from app.extensions import db


# ---- Trạng thái (mục 4.3, 5.3, 8, 9.2) ----
P_ACTIVE = "Hoạt động"
PARTNER_STATUSES = ("Đã đăng ký", "Chờ xét duyệt", "Bổ sung hồ sơ", "Chờ ký hợp đồng", P_ACTIVE, "Tạm ngưng",
                    "Chấm dứt", "Từ chối")

R_PENDING, R_STAGE1, R_STAGE2, R_ENDED = "Chờ duyệt", "Bảo vệ – chờ đơn đầu", "Bảo vệ – đã có đơn", "Hết bảo vệ"
R_BLOCKED, R_REJECTED, R_DISPUTE = "Bị chặn trùng", "Từ chối", "Tranh chấp"
PROTECTED = (R_STAGE1, R_STAGE2)

E_WAIT, E_OK, E_IN, E_PAID = "Chờ khách trả", "Đủ điều kiện", "Trong bảng kỳ", "Đã chi"
E_VOID, E_HOLD = "Không đủ điều kiện", "Tạm giữ"

S_WAIT_PARTNER, S_DISPUTE, S_WAIT_APPROVAL = "Chờ Sales xác nhận", "Có khiếu nại", "Chờ duyệt"
S_APPROVED, S_PAID, S_CARRY = "Đã duyệt", "Đã chi", "Chuyển kỳ sau"

CHANNEL = "Sales thị trường"


class SalesPartner(HistoryMixin, db.Model):
    """sales_partner: hồ sơ, trạng thái, hạng, tài khoản nhận hoa hồng, người liên quan (mục 4.1)."""

    __tablename__ = "sales_partners"
    __doc_type__ = "partner"

    id: Mapped[str] = id_column()
    code: Mapped[str] = mapped_column(String(20), unique=True)
    user_id: Mapped[str] = mapped_column(ForeignKey("users.id"), unique=True)
    kind: Mapped[str] = mapped_column(String(20), default="Cá nhân")  # Cá nhân | Tổ chức
    name: Mapped[str] = mapped_column(String(255))
    id_no: Mapped[str] = mapped_column(String(20), default="", index=True)  # CCCD / số GCN ĐKKD
    tax_code: Mapped[str] = mapped_column(String(20), default="")
    phone: Mapped[str] = mapped_column(String(20), index=True)
    email: Mapped[str] = mapped_column(String(120), default="")
    bank_account: Mapped[str] = mapped_column(String(40), default="")
    bank_name: Mapped[str] = mapped_column(String(120), default="")
    region: Mapped[str] = mapped_column(String(60), default="")
    tier: Mapped[str] = mapped_column(String(20), default="Đồng")
    policy_id: Mapped[str | None] = mapped_column(ForeignKey("commission_policies.id"))
    manager_id: Mapped[str | None] = mapped_column(ForeignKey("users.id"))  # quản lý kênh phụ trách
    related_tax_codes: Mapped[list] = mapped_column(JsonType, default=list)  # doanh nghiệp người liên quan (mục 11)
    not_employee: Mapped[bool] = mapped_column(Boolean, default=False)  # cam kết không phải nhân viên
    data_consent: Mapped[bool] = mapped_column(Boolean, default=False)
    kyc_photos: Mapped[bool] = mapped_column(Boolean, default=False)  # đã chụp CCCD hai mặt + chân dung (BM-R4)
    status: Mapped[str] = mapped_column(String(30), index=True)
    review_note: Mapped[str | None] = mapped_column(Text)
    flags: Mapped[list] = mapped_column(JsonType, default=list)  # cảnh báo trùng cho quản lý kênh (ST-R1)
    contract_version: Mapped[str | None] = mapped_column(String(30))
    contract_signed_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    contract_ip: Mapped[str | None] = mapped_column(String(60))
    referral_code: Mapped[str] = mapped_column(String(20), unique=True)
    pending_bank: Mapped[dict | None] = mapped_column(JsonType)  # {account, name, requestedAt} chờ duyệt (ST-08)
    bank_changed_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    suspend_reason: Mapped[str | None] = mapped_column(Text)
    fraud_hold: Mapped[bool] = mapped_column(Boolean, default=False)
    terminated_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    receivable: Mapped[int] = mapped_column(BigInteger, default=0)  # thu hồi âm còn lại sau chấm dứt (ST-R5)
    created_at: Mapped[datetime] = mapped_column(TZDateTime)

    policy: Mapped["CommissionPolicy | None"] = relationship(viewonly=True)


class CommissionPolicy(db.Model):
    """commission_policy (+ dòng theo mặt hàng trong `rates`) – mục 7. Giám đốc ban hành (CS-R7)."""

    __tablename__ = "commission_policies"

    id: Mapped[str] = id_column()
    code: Mapped[str] = mapped_column(String(30), unique=True)
    name: Mapped[str] = mapped_column(String(120))
    method: Mapped[str] = mapped_column(String(2), default="A")  # A: đ/lít cố định; B: chia chênh lệch giá sàn
    rates: Mapped[dict] = mapped_column(JsonType, default=dict)  # A: {productId: đ/lít}; B: {productId: biên kênh đ/lít}
    share_pct: Mapped[float] = mapped_column(Float, default=80)  # B: tỷ lệ chia
    tier_threshold: Mapped[int] = mapped_column(BigInteger, default=0)  # CS-R1: lít/tháng
    tier_bonus: Mapped[int] = mapped_column(BigInteger, default=0)  # CS-R1: đ/lít cho phần vượt
    new_customer_bonus: Mapped[int] = mapped_column(BigInteger, default=0)  # CS-R2
    new_customer_min_liters: Mapped[int] = mapped_column(BigInteger, default=0)
    effective_from: Mapped[datetime] = mapped_column(TZDateTime)
    status: Mapped[str] = mapped_column(String(20), default="Nháp")  # Nháp | Chờ duyệt | Hiệu lực | Ngừng
    version_no: Mapped[int] = mapped_column(Integer, default=1)
    created_by: Mapped[str] = mapped_column(String(40))
    approved_by: Mapped[str | None] = mapped_column(String(40))
    approved_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    note: Mapped[str | None] = mapped_column(Text)


class CustomerRegistration(HistoryMixin, db.Model):
    """customer_registration: đăng ký và bảo vệ khách (mục 5)."""

    __tablename__ = "customer_registrations"
    __doc_type__ = "registration"

    id: Mapped[str] = id_column()
    no: Mapped[str] = mapped_column(String(30), unique=True)
    partner_id: Mapped[str] = mapped_column(ForeignKey("sales_partners.id"), index=True)
    customer_id: Mapped[str | None] = mapped_column(ForeignKey("customers.id"), index=True)
    tax_code: Mapped[str] = mapped_column(String(20), index=True)
    name: Mapped[str] = mapped_column(String(255))
    customer_type: Mapped[str] = mapped_column(String(30))  # Đại lý | Cửa hàng xăng dầu | Khách công nghiệp
    contact: Mapped[dict] = mapped_column(JsonType, default=dict)  # {name, title, phone}
    location: Mapped[dict] = mapped_column(JsonType, default=dict)  # {address, region, x, y}
    demand: Mapped[dict] = mapped_column(JsonType, default=dict)  # {productId, litersPerMonth, currentSupplier}
    evidence: Mapped[list] = mapped_column(JsonType, default=list)
    source: Mapped[str] = mapped_column(String(20), default="App")  # App | Link giới thiệu
    status: Mapped[str] = mapped_column(String(30), index=True)
    block_reason: Mapped[str | None] = mapped_column(Text)  # lý do nội bộ, Sales không thấy (BV-R1)
    warnings: Mapped[list] = mapped_column(JsonType, default=list)  # cảnh báo cho quản lý kênh
    reject_reason: Mapped[str | None] = mapped_column(Text)
    registered_at: Mapped[datetime] = mapped_column(TZDateTime)
    approved_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    first_delivery_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    protect_until: Mapped[datetime | None] = mapped_column(TZDateTime)
    extended: Mapped[bool] = mapped_column(Boolean, default=False)  # BV-R3 gia hạn 30 ngày (một lần)
    warned_at: Mapped[datetime | None] = mapped_column(TZDateTime)  # đã báo sắp hết bảo vệ
    ended_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    end_reason: Mapped[str | None] = mapped_column(Text)
    verified_at: Mapped[datetime | None] = mapped_column(TZDateTime)  # KB-R4 xác minh ở đơn đầu
    verification: Mapped[dict | None] = mapped_column(JsonType)  # {called, profile, license, note, by}
    dispute: Mapped[dict | None] = mapped_column(JsonType)  # {by, at, claim, prevStatus, decision...}

    partner: Mapped[SalesPartner] = relationship(viewonly=True)
    customer: Mapped["Customer | None"] = relationship(viewonly=True)  # noqa: F821


class CommissionStatement(HistoryMixin, db.Model):
    """commission_statement + commission_payout: bảng hoa hồng tháng của một Sales (mục 9)."""

    __tablename__ = "commission_statements"
    __doc_type__ = "statement"

    id: Mapped[str] = id_column()
    no: Mapped[str] = mapped_column(String(30), unique=True)
    partner_id: Mapped[str] = mapped_column(ForeignKey("sales_partners.id"), index=True)
    period: Mapped[str] = mapped_column(String(7), index=True)  # YYYY-MM
    status: Mapped[str] = mapped_column(String(30), index=True)
    commission: Mapped[int] = mapped_column(BigInteger, default=0)  # hoa hồng + thưởng
    clawback: Mapped[int] = mapped_column(BigInteger, default=0)  # thu hồi (số âm)
    carry_in: Mapped[int] = mapped_column(BigInteger, default=0)  # chuyển từ kỳ trước
    gross: Mapped[int] = mapped_column(BigInteger, default=0)
    tax: Mapped[int] = mapped_column(BigInteger, default=0)
    net: Mapped[int] = mapped_column(BigInteger, default=0)
    carried_from: Mapped[list] = mapped_column(JsonType, default=list)  # id bảng kỳ trước đã gộp vào
    created_at: Mapped[datetime] = mapped_column(TZDateTime)
    confirm_due: Mapped[datetime | None] = mapped_column(TZDateTime)
    confirmed_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    confirm_note: Mapped[str | None] = mapped_column(Text)
    disputes: Mapped[list] = mapped_column(JsonType, default=list)  # [{entryId, note, at, answer, result}]
    approval_step: Mapped[str | None] = mapped_column(String(10))  # QLK → KTT → GD (HT-R4)
    approvals: Mapped[list] = mapped_column(JsonType, default=list)  # [{by, role, at}]
    paid_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    payout_ref: Mapped[str | None] = mapped_column(String(40))
    paid_by: Mapped[str | None] = mapped_column(String(40))

    partner: Mapped[SalesPartner] = relationship(viewonly=True)
    entries: Mapped[list["CommissionEntry"]] = relationship(order_by="CommissionEntry.created_at", viewonly=True)


class CommissionEntry(db.Model):
    """commission_entry: một dòng hoa hồng / thưởng / thu hồi (mục 8)."""

    __tablename__ = "commission_entries"

    id: Mapped[str] = id_column()
    partner_id: Mapped[str] = mapped_column(ForeignKey("sales_partners.id"), index=True)
    kind: Mapped[str] = mapped_column(String(30), default="Hoa hồng")  # Hoa hồng | Thu hồi | Thưởng sản lượng | Thưởng khách mới
    customer_id: Mapped[str | None] = mapped_column(ForeignKey("customers.id"), index=True)
    order_id: Mapped[str | None] = mapped_column(String(40), index=True)
    invoice_id: Mapped[str | None] = mapped_column(String(40), index=True)
    adjust_invoice_id: Mapped[str | None] = mapped_column(String(40))
    source_entry_id: Mapped[str | None] = mapped_column(String(40))  # dòng gốc của dòng Thu hồi
    product_id: Mapped[str | None] = mapped_column(String(40))
    qty: Mapped[int] = mapped_column(BigInteger, default=0)
    unit: Mapped[float] = mapped_column(Float, default=0)  # hoa hồng đ/lít sau nhường
    base_amount: Mapped[int] = mapped_column(BigInteger, default=0)  # trước hệ số trả muộn
    late_factor: Mapped[float | None] = mapped_column(Float)
    late_days: Mapped[int | None] = mapped_column(Integer)
    amount: Mapped[int] = mapped_column(BigInteger, default=0)
    status: Mapped[str] = mapped_column(String(30), index=True)
    reason: Mapped[str | None] = mapped_column(Text)
    statement_id: Mapped[str | None] = mapped_column(ForeignKey("commission_statements.id"), index=True)
    created_at: Mapped[datetime] = mapped_column(TZDateTime)
    eligible_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    paid_at: Mapped[datetime | None] = mapped_column(TZDateTime)
