"""Hồ sơ và vòng đời Sales thị trường (SPEC-BH-50 mục 4)."""

import secrets
from datetime import timedelta

from sqlalchemy import select

from app.core.clock import now
from app.core.db import new_id
from app.core.services import ActionError, Actor, log, log_created, next_value, notify, set_status
from app.extensions import db
from app.modules.dropship import rules as R
from app.modules.dropship.models import (
    E_HOLD,
    E_OK,
    E_WAIT,
    P_ACTIVE,
    PROTECTED,
    CommissionEntry,
    CommissionPolicy,
    CustomerRegistration,
    SalesPartner,
)
from app.modules.hrm.models import User


PROFILE_FIELDS = ("kind", "name", "id_no", "tax_code", "email", "bank_account", "bank_name", "region",
                  "related_tax_codes", "not_employee", "data_consent", "kyc_photos")
CHANNEL_MANAGERS = ["QLK"]


def _manager_for(region: str) -> str | None:
    """Phân công quản lý kênh theo khu vực – hiện chọn quản lý kênh đầu tiên."""
    return db.session.scalars(select(User.id).where(User.role == "QLK").order_by(User.id).limit(1)).first()


def signup(data: dict) -> SalesPartner:
    """ST-01: tự đăng ký bằng SĐT (OTP giả lập). Tạo người dùng vai trò STT + hồ sơ Đã đăng ký."""
    phone = R.norm_phone(data["phone"])
    if R.find_partner_by_phone_or_id(phone):
        raise ActionError("SĐT đã đăng ký Sales thị trường – đăng nhập bằng SĐT này")
    uid = new_id("u-stt")
    db.session.add(User(id=uid, name=data["name"], role="STT", title="Sales thị trường", phone=phone))
    n = next_value("STT")
    p = SalesPartner(id=new_id("sp"), code=f"STT-{n:04d}", user_id=uid, kind=data.get("kind") or "Cá nhân",
                     name=data["name"], phone=phone, status="Đã đăng ký", referral_code=secrets.token_hex(3).upper(),
                     manager_id=_manager_for(""), related_tax_codes=[], flags=[], created_at=now())
    db.session.add(p)
    log_created(p, uid, "Tự đăng ký trên app")
    return p


def update_profile(a: Actor, p: SalesPartner, data: dict) -> SalesPartner:
    if p.status not in ("Đã đăng ký", "Bổ sung hồ sơ"):
        raise ActionError(f"Hồ sơ đang {p.status} – không sửa được. Đổi tài khoản ngân hàng dùng mục Hồ sơ (ST-08)")
    for f in PROFILE_FIELDS:
        if f in data:
            setattr(p, f, data[f])
    if p.name:
        db.session.get(User, p.user_id).name = p.name
    return p


def submit_profile(a: Actor, p: SalesPartner) -> SalesPartner:
    """ST-R1: nộp hồ sơ → kiểm tra trùng → Chờ xét duyệt. Trùng nhân viên: chặn và báo quản lý kênh (AC-01)."""
    if p.status not in ("Đã đăng ký", "Bổ sung hồ sơ"):
        raise ActionError(f"Hồ sơ đang {p.status}")
    miss = R.missing_profile(p)
    if miss:
        raise ActionError("Hồ sơ còn thiếu", miss)
    p.flags = R.partner_flags(p)
    blocks = [f["text"] for f in p.flags if f["level"] == "block"]
    if blocks:
        notify(CHANNEL_MANAGERS, "Hồ sơ Sales thị trường bị chặn trùng", f"{p.code} {p.name}: {'; '.join(blocks)}",
               "/channel/partners", "danger")
        log(p, p.status, "system", "Chặn trùng: " + "; ".join(blocks))
        raise ActionError("Không nộp được hồ sơ: thông tin trùng với người đã có trong hệ thống. Liên hệ quản lý kênh.",
                          commit=True)
    set_status(p, "Chờ xét duyệt", a.id)
    notify([p.manager_id or "QLK"], "Hồ sơ Sales thị trường chờ xét duyệt", f"{p.code} {p.name} · {p.region}",
           "/channel/partners", "warn")
    return p


def review(a: Actor, p: SalesPartner, action: str, note: str | None, policy_id: str | None = None,
           tier: str | None = None) -> SalesPartner:
    """ST-R2: duyệt / yêu cầu bổ sung (nêu thiếu gì) / từ chối (có lý do)."""
    if p.status != "Chờ xét duyệt":
        raise ActionError(f"Hồ sơ đang {p.status}, không ở Chờ xét duyệt")
    if action in ("request_more", "reject") and not (note or "").strip():
        raise ActionError("Ghi rõ thiếu gì / lý do từ chối (ST-R2)")
    if action == "approve":
        blocks = [f["text"] for f in R.partner_flags(p) if f["level"] == "block"]
        if blocks:
            raise ActionError("Không duyệt được: hồ sơ trùng", blocks)
        if policy_id:
            if db.session.get(CommissionPolicy, policy_id) is None:
                raise ActionError(f"Không có chính sách {policy_id}")
            p.policy_id = policy_id
        p.policy_id = p.policy_id or getattr(R.policy_of(p), "id", None)
        p.tier = tier or p.tier
        p.manager_id = p.manager_id or a.id
        set_status(p, "Chờ ký hợp đồng", a.id, note)
        notify([p.user_id], "Hồ sơ đã được duyệt", "Ký hợp đồng cộng tác trên app để bắt đầu bán hàng", "/profile",
               "success")
    elif action == "request_more":
        p.review_note = note
        set_status(p, "Bổ sung hồ sơ", a.id, note)
        notify([p.user_id], "Hồ sơ cần bổ sung", note, "/onboarding", "warn")
    elif action == "reject":
        p.review_note = note
        set_status(p, "Từ chối", a.id, note)
        notify([p.user_id], "Hồ sơ bị từ chối", note, "/onboarding", "danger")
    else:
        raise ActionError(f"Thao tác không hợp lệ: {action}")
    return p


def sign_contract(a: Actor, p: SalesPartner, otp: str, ip: str | None) -> SalesPartner:
    """ST-R3: ký điện tử bằng OTP; lưu phiên bản mẫu, thời điểm, IP. OTP giả lập: 6 chữ số bất kỳ."""
    if p.status != "Chờ ký hợp đồng":
        raise ActionError(f"Hồ sơ đang {p.status}, chưa đến bước ký hợp đồng")
    if not (otp or "").isdigit() or len(otp) != 6:
        raise ActionError("Mã OTP gồm 6 chữ số")
    p.contract_version, p.contract_signed_at, p.contract_ip = R.CHANNEL_PARAMS["contract_version"], now(), ip
    set_status(p, P_ACTIVE, a.id, f"Ký hợp đồng {p.contract_version} bằng OTP")
    notify([p.manager_id or "QLK"], "Sales thị trường đã ký hợp đồng", f"{p.code} {p.name}", "/channel/partners")
    return p


def _hold_pending(p: SalesPartner, reason: str) -> int:
    n = 0
    for e in db.session.scalars(select(CommissionEntry).where(
            CommissionEntry.partner_id == p.id, CommissionEntry.status.in_((E_WAIT, E_OK)),
            CommissionEntry.statement_id.is_(None))):
        e.reason, e.status = reason, E_HOLD
        n += 1
    return n


def suspend(a: Actor, p: SalesPartner, reason: str, fraud: bool = False) -> SalesPartner:
    """ST-R4: mất quyền bán; nghi gian lận thì hoa hồng chờ chi chuyển Tạm giữ."""
    if p.status != P_ACTIVE:
        raise ActionError(f"Chỉ tạm ngưng được Sales đang Hoạt động (đang {p.status})")
    if not reason:
        raise ActionError("Ghi lý do tạm ngưng")
    p.suspend_reason, p.fraud_hold = reason, fraud
    held = _hold_pending(p, f"Sales tạm ngưng vì nghi gian lận: {reason}") if fraud else 0
    set_status(p, "Tạm ngưng", a.id, reason + (f" · tạm giữ {held} dòng hoa hồng" if held else ""))
    notify([p.user_id], "Tài khoản Sales bị tạm ngưng", reason, "/", "danger")
    return p


def reactivate(a: Actor, p: SalesPartner, note: str | None) -> SalesPartner:
    if p.status != "Tạm ngưng":
        raise ActionError("Chỉ mở lại Sales đang Tạm ngưng")
    if p.fraud_hold:
        for e in db.session.scalars(select(CommissionEntry).where(CommissionEntry.partner_id == p.id,
                                                                  CommissionEntry.status == E_HOLD)):
            e.status = E_OK if e.eligible_at else E_WAIT
            e.reason = None
    p.suspend_reason, p.fraud_hold = None, False
    set_status(p, P_ACTIVE, a.id, note)
    notify([p.user_id], "Tài khoản Sales đã mở lại", note or "", "/", "success")
    return p


def terminate(a: Actor, p: SalesPartner, reason: str) -> SalesPartner:
    """ST-R5: khách đang bảo vệ chuyển thành khách công ty; HĐ lập sau ngày chấm dứt không có hoa hồng."""
    from app.modules.dropship.services.registrations import end_protection

    if p.status in ("Chấm dứt", "Từ chối"):
        raise ActionError(f"Hồ sơ đã {p.status}")
    if not reason:
        raise ActionError("Ghi lý do chấm dứt")
    for r in db.session.scalars(select(CustomerRegistration).where(
            CustomerRegistration.partner_id == p.id, CustomerRegistration.status.in_((*PROTECTED, "Chờ duyệt")))):
        end_protection(r, a.id, f"Sales chấm dứt hợp đồng: {reason}")
    p.terminated_at = now()
    set_status(p, "Chấm dứt", a.id, reason)
    notify([p.user_id], "Hợp đồng cộng tác đã chấm dứt", reason, "/", "danger")
    return p


def request_bank_change(a: Actor, p: SalesPartner, account: str, bank_name: str, otp: str) -> SalesPartner:
    """Mục 4.1, 11: đổi tài khoản cần OTP + quản lý kênh duyệt; báo SĐT/email cũ."""
    if not (otp or "").isdigit() or len(otp) != 6:
        raise ActionError("Mã OTP gồm 6 chữ số")
    if not account:
        raise ActionError("Nhập số tài khoản mới")
    p.pending_bank = {"account": account, "name": bank_name, "requestedAt": now().isoformat()}
    log(p, p.status, a.id, f"Đề xuất đổi tài khoản nhận hoa hồng sang {bank_name} …{account[-4:]}")
    notify([p.manager_id or "QLK"], "Sales đề xuất đổi tài khoản ngân hàng", f"{p.code} {p.name}", "/channel/partners",
           "warn")
    notify([p.user_id], "Đã gửi đề xuất đổi tài khoản", f"Thông báo đã gửi tới SĐT {p.phone} và email {p.email}", "/profile")
    return p


def decide_bank_change(a: Actor, p: SalesPartner, approve: bool, note: str | None) -> SalesPartner:
    if not p.pending_bank:
        raise ActionError("Không có đề xuất đổi tài khoản")
    pb = p.pending_bank
    if approve:
        p.bank_account, p.bank_name, p.bank_changed_at = pb["account"], pb.get("name") or p.bank_name, now()
        log(p, p.status, a.id, f"Duyệt đổi tài khoản …{pb['account'][-4:]}; hoa hồng chờ chi tạm giữ 24 giờ")
        notify([p.user_id], "Đã đổi tài khoản nhận hoa hồng", "Kỳ chi đang chờ được tạm giữ 24 giờ", "/profile", "success")
    else:
        log(p, p.status, a.id, f"Từ chối đổi tài khoản: {note or ''}")
        notify([p.user_id], "Đề xuất đổi tài khoản bị từ chối", note or "", "/profile", "danger")
    p.pending_bank = None
    return p


def bank_hold_active(p: SalesPartner) -> bool:
    return bool(p.bank_changed_at and now() - p.bank_changed_at < timedelta(hours=24))


def set_policy(a: Actor, p: SalesPartner, policy_id: str | None, tier: str | None) -> SalesPartner:
    """Quản lý kênh gán hạng / chính sách (mục 4.1). CS-R4: không ảnh hưởng dòng đơn đã tạo."""
    if policy_id:
        pol = db.session.get(CommissionPolicy, policy_id)
        if pol is None or pol.status != "Hiệu lực":
            raise ActionError("Chỉ gán được chính sách đang hiệu lực")
        p.policy_id = policy_id
    if tier:
        p.tier = tier
    pol = db.session.get(CommissionPolicy, p.policy_id) if p.policy_id else None
    log(p, p.status, a.id, f"Gán hạng {p.tier}, chính sách {pol.code if pol else '–'}")
    return p
