"""Đăng ký và bảo vệ khách hàng (SPEC-BH-50 mục 5)."""

from datetime import timedelta

from sqlalchemy import func, select

from app.core.clock import add_days, aware, calendar_days, fmt_num, now
from app.core.db import new_id
from app.core.services import ActionError, Actor, get_or_404, log, log_created, next_no, next_value, notify, set_status
from app.extensions import db
from app.modules.dropship import rules as R
from app.modules.dropship.models import (
    E_HOLD,
    E_OK,
    E_WAIT,
    PROTECTED,
    R_BLOCKED,
    R_DISPUTE,
    R_ENDED,
    R_PENDING,
    R_REJECTED,
    R_STAGE1,
    R_STAGE2,
    CommissionEntry,
    CustomerRegistration,
    SalesPartner,
)
from app.modules.finance.models import ISSUED_INV, Invoice
from app.modules.hrm.models import User
from app.modules.sales.models import Customer, DeliveryLocation, Order


BLOCKED_MSG = "Khách đã có người phụ trách"  # BV-R1: không lộ là ai


def register(a: Actor, p: SalesPartner, data: dict, source: str = "App") -> CustomerRegistration:
    """BV-R1: kiểm tra trùng ngay khi nhập MST; trùng → Bị chặn trùng, không trùng → Chờ duyệt. BV-R9: tối đa 50 khách."""
    why = R.can_sell(p)
    if why:
        raise ActionError(why)
    if R.stage1_count(p.id) >= R.CHANNEL_PARAMS["max_stage1"]:
        raise ActionError(f"Bạn đang giữ {R.CHANNEL_PARAMS['max_stage1']} khách chờ đơn đầu – tối đa cho phép (BV-R9)")
    tax = R.norm_tax(data["tax_code"])
    if len(tax) not in (10, 13):
        raise ActionError("Mã số thuế gồm 10 hoặc 13 chữ số")
    contact = data.get("contact") or {}
    loc = data.get("location") or {}
    chk = R.registration_check(p, tax, contact.get("phone", ""), data["name"], loc.get("region", ""))
    r = CustomerRegistration(
        id=new_id("rg"), no=next_no("DK"), partner_id=p.id, tax_code=tax, name=data["name"],
        customer_type=data.get("customer_type") or "Đại lý", contact=contact, location=loc,
        demand=data.get("demand") or {}, evidence=data.get("evidence") or [], source=source,
        status=R_BLOCKED if chk["block"] else R_PENDING, block_reason=chk["block"], warnings=chk["warnings"],
        registered_at=now(),
    )
    db.session.add(r)
    log_created(r, a.id, chk["block"] or ("Qua link giới thiệu" if source != "App" else None))
    if chk["block"]:
        notify([p.user_id], "Đăng ký khách bị chặn", f"{r.name}: {BLOCKED_MSG}", "/customers", "danger")
    else:
        warn = f" · {len(chk['warnings'])} cảnh báo" if chk["warnings"] else ""
        notify([p.manager_id or "QLK"], "Đăng ký khách chờ duyệt", f"{r.no} · {r.name} · Sales {p.code}{warn}",
               "/channel/registrations", "warn")
    return r


def _customer_from(r: CustomerRegistration, p: SalesPartner, owner_id: str) -> Customer:
    """Khách mới của kênh: hồ sơ cơ bản + trả trước 100% (KB-R5) đến khi KTT cấp hạn mức."""
    n = next_value("KHSTT")
    loc = r.location or {}
    c = Customer(id=new_id("c"), code=f"KH-STT-{n:04d}", name=r.name, short=r.name[:60], type=r.customer_type,
                 tax_code=r.tax_code, billing_address=loc.get("address", ""), sales_rep_id=owner_id, credit_limit=0,
                 payment_term_days=0, prepaid=True, discount_source="Không có chiết khấu hợp đồng",
                 discount_per_liter={}, bank_accounts=[], prepaid_balance=0, pricing_basis="Xuất kho",
                 billing_basis="L15", auto_invoice=False, is_prospect=False, auto_dunning=True)
    db.session.add(c)
    db.session.flush()
    contact = r.contact or {}
    db.session.add(DeliveryLocation(id=new_id("loc"), customer_id=c.id, name="Điểm nhận chính",
                                    address=loc.get("address", ""), region=loc.get("region") or "V1",
                                    receiver=contact.get("name", ""), phone=contact.get("phone", ""),
                                    x=float(loc.get("x") or 50), y=float(loc.get("y") or 50)))
    return c


def approve(a: Actor, r: CustomerRegistration, note: str | None = None) -> CustomerRegistration:
    """BV-R2: MST hoạt động, khách có thật, không thuộc người liên quan → Bảo vệ giai đoạn 1 (BV-R3)."""
    if r.status != R_PENDING:
        raise ActionError(f"Đăng ký đang {r.status}, không ở Chờ duyệt")
    p = db.session.get(SalesPartner, r.partner_id)
    chk = R.registration_check(p, r.tax_code, exclude_id=r.id)
    if chk["block"]:
        raise ActionError("Không duyệt được: khách đã trùng", [chk["block"]])
    owner = p.manager_id or a.id
    c = chk["customer"]
    if c is None:
        c = _customer_from(r, p, owner)
    else:  # BV-R7: khách công ty ngừng mua > 12 tháng coi như khách mới
        c.sales_rep_id = owner
        c.prepaid = True
    r.customer_id = c.id
    r.approved_at = now()
    r.protect_until = add_days(now(), R.CHANNEL_PARAMS["stage1_days"])
    set_status(r, R_STAGE1, a.id, note or f"Bảo vệ đến {r.protect_until:%d/%m/%Y} để có đơn đầu")
    notify([p.user_id], "Đăng ký khách được duyệt",
           f"{r.name} · được bảo vệ đến {r.protect_until:%d/%m/%Y} để có đơn đầu tiên", "/customers", "success")
    from app.modules.dropship.services.selling import draft_quote_from_referral

    db.session.flush()
    draft_quote_from_referral(r)
    return r


def reject(a: Actor, r: CustomerRegistration, reason: str) -> CustomerRegistration:
    if r.status != R_PENDING:
        raise ActionError(f"Đăng ký đang {r.status}")
    if not reason:
        raise ActionError("Ghi lý do từ chối")
    r.reject_reason = reason
    set_status(r, R_REJECTED, a.id, reason)
    p = db.session.get(SalesPartner, r.partner_id)
    notify([p.user_id], "Đăng ký khách bị từ chối", f"{r.name}: {reason}", "/customers", "danger")
    return r


def extend(a: Actor, r: CustomerRegistration, note: str | None) -> CustomerRegistration:
    """BV-R3: gia hạn một lần 30 ngày nếu quản lý kênh đồng ý."""
    if r.status != R_STAGE1:
        raise ActionError("Chỉ gia hạn khách đang chờ đơn đầu")
    if r.extended:
        raise ActionError("Đã gia hạn một lần (BV-R3)")
    r.extended = True
    r.protect_until = add_days(r.protect_until, R.CHANNEL_PARAMS["stage1_extend_days"])
    r.warned_at = None
    log(r, r.status, a.id, f"Gia hạn bảo vệ đến {r.protect_until:%d/%m/%Y}. {note or ''}".strip())
    p = db.session.get(SalesPartner, r.partner_id)
    notify([p.user_id], "Gia hạn bảo vệ khách", f"{r.name} · đến {r.protect_until:%d/%m/%Y}", "/customers", "success")
    return r


def end_protection(r: CustomerRegistration, by: str, reason: str) -> None:
    """BV-R6: hết bảo vệ → khách công ty, giao NV KD nội bộ. HĐ lập từ nay không còn hoa hồng."""
    if r.status == R_PENDING:
        set_status(r, R_REJECTED, by, reason)
        return
    r.ended_at, r.end_reason = now(), reason
    set_status(r, R_ENDED, by, reason)
    c = db.session.get(Customer, r.customer_id) if r.customer_id else None
    if c:
        rep = db.session.scalars(select(User.id).where(User.role == "NVKD").order_by(User.id).limit(1)).first()
        if rep:
            c.sales_rep_id = rep
        notify(["TPKD"], "Khách chuyển từ kênh Sales thị trường về công ty",
               f"{c.code} {c.short} · {reason}. Tạm giao NV KD – phân công lại nếu cần", f"/debts/{c.id}", "info")
    p = db.session.get(SalesPartner, r.partner_id)
    notify([p.user_id], "Khách hết bảo vệ", f"{r.name}: {reason}", "/customers", "warn")


def mark_first_delivery(customer_id: str, at=None) -> None:
    """Phiếu giao nhận đầu tiên được xác nhận → giai đoạn 2, bảo vệ 12 tháng (BV-R4)."""
    r = db.session.scalars(select(CustomerRegistration).where(
        CustomerRegistration.customer_id == customer_id, CustomerRegistration.status == R_STAGE1)).first()
    if not r:
        return
    at = aware(at) or now()
    r.first_delivery_at = at
    r.protect_until = add_days(at, R.CHANNEL_PARAMS["stage2_days"])
    set_status(r, R_STAGE2, "system", f"Đơn đầu đã giao; bảo vệ đến {r.protect_until:%d/%m/%Y}")
    p = db.session.get(SalesPartner, r.partner_id)
    notify([p.user_id], "Khách đã có đơn đầu tiên", f"{r.name} · bảo vệ 12 tháng đến {r.protect_until:%d/%m/%Y}",
           "/customers", "success")


def open_dispute(a: Actor, r: CustomerRegistration, claim: str) -> CustomerRegistration:
    """BV-R8: hai Sales, hoặc Sales và NV nội bộ cùng nhận một khách. Hoa hồng chưa chi của khách → Tạm giữ."""
    if r.status not in PROTECTED:
        raise ActionError("Chỉ khiếu nại tranh chấp khách đang được bảo vệ")
    if not claim:
        raise ActionError("Ghi nội dung khiếu nại và bằng chứng")
    r.dispute = {"by": a.id, "at": now().isoformat(), "claim": claim, "prevStatus": r.status}
    set_status(r, R_DISPUTE, a.id, claim)
    for e in db.session.scalars(select(CommissionEntry).where(
            CommissionEntry.customer_id == r.customer_id, CommissionEntry.partner_id == r.partner_id,
            CommissionEntry.status.in_((E_WAIT, E_OK)), CommissionEntry.statement_id.is_(None))):
        e.status, e.reason = E_HOLD, f"Tranh chấp khách {r.no}"
    notify(["QLK"], "Tranh chấp khách cần quyết định", f"{r.no} · {r.name} · trong 2 ngày làm việc",
           "/channel/registrations", "warn")
    return r


def decide_dispute(a: Actor, r: CustomerRegistration, decision: str, note: str, to_partner_id: str | None = None):
    """BV-R8: quản lý kênh quyết định (giữ / chuyển người hưởng / hết bảo vệ); TP KD xử lý khiếu nại cuối. Ghi lý do."""
    if r.status != R_DISPUTE:
        raise ActionError("Đăng ký không ở trạng thái Tranh chấp")
    if not note:
        raise ActionError("Ghi lý do quyết định (BV-R8)")
    prev = (r.dispute or {}).get("prevStatus") or R_STAGE1
    r.dispute = {**(r.dispute or {}), "decision": decision, "decidedBy": a.id, "decidedAt": now().isoformat(), "note": note}
    held = db.session.scalars(select(CommissionEntry).where(
        CommissionEntry.customer_id == r.customer_id, CommissionEntry.status == E_HOLD,
        CommissionEntry.reason == f"Tranh chấp khách {r.no}")).all()
    for e in held:
        e.status, e.reason = (E_OK if e.eligible_at else E_WAIT), None
    if decision == "keep":
        set_status(r, prev, a.id, f"Giữ người hưởng: {note}")
    elif decision == "transfer":
        np_ = get_or_404(SalesPartner, to_partner_id or "", "Sales thị trường")
        old = r.partner_id
        r.partner_id = np_.id
        for e in held:
            e.partner_id = np_.id
        set_status(r, prev, a.id, f"Chuyển người hưởng từ {old} sang {np_.code}: {note}")
        notify([np_.user_id], "Bạn được nhận khách sau tranh chấp", r.name, "/customers", "success")
    elif decision == "end":
        end_protection(r, a.id, f"Kết luận tranh chấp: {note}")
    else:
        raise ActionError("Quyết định: keep | transfer | end")
    return r


def _liters_12m(customer_id: str, since) -> int:
    return int(db.session.scalar(select(func.coalesce(func.sum(CommissionEntry.qty), 0)).where(
        CommissionEntry.customer_id == customer_id, CommissionEntry.kind == "Hoa hồng",
        CommissionEntry.created_at >= since)) or 0)


def tick() -> list[str]:
    """Chạy định kỳ: báo trước 7 ngày, hết bảo vệ giai đoạn 1 (BV-R3), giai đoạn 2 gia hạn / hết (BV-R4, BV-R5)."""
    msgs = []
    t = now()
    P = R.CHANNEL_PARAMS
    for r in db.session.scalars(select(CustomerRegistration).where(CustomerRegistration.status.in_(PROTECTED))).all():
        p = db.session.get(SalesPartner, r.partner_id)
        until = aware(r.protect_until)
        if r.status == R_STAGE2 and r.customer_id:
            last = db.session.scalars(select(Order.date).where(Order.customer_id == r.customer_id, Order.status != "Đã hủy")
                                      .order_by(Order.date.desc()).limit(1)).first()
            if last and calendar_days(aware(last), t) > P["idle_days"]:
                end_protection(r, "system", f"Khách ngừng mua {P['idle_days'] // 30} tháng (BV-R5)")
                msgs.append(f"{r.no} hết bảo vệ (ngừng mua)")
                continue
        if until <= t:
            if r.status == R_STAGE1:
                end_protection(r, "system", f"Hết {P['stage1_days']} ngày chưa có đơn đầu được giao (BV-R3)")
                msgs.append(f"{r.no} hết bảo vệ giai đoạn 1")
                continue
            since = until - timedelta(days=P["stage2_days"])
            liters = _liters_12m(r.customer_id, since)
            bad = [i for i in db.session.scalars(select(Invoice).where(
                Invoice.customer_id == r.customer_id, Invoice.status.in_(ISSUED_INV), Invoice.total > Invoice.paid))
                if calendar_days(aware(i.due_date), t) > P["renew_max_overdue_days"]]
            if liters >= P["renew_min_liters"] and not bad:
                r.protect_until = add_days(until, P["stage2_days"])
                r.warned_at = None
                log(r, r.status, "system", f"Tự gia hạn 12 tháng: sản lượng {fmt_num(liters)} lít (BV-R4)")
                notify([p.user_id], "Bảo vệ khách được gia hạn 12 tháng", r.name, "/customers", "success")
            else:
                why = f"sản lượng 12 tháng {fmt_num(liters)} lít < {fmt_num(P['renew_min_liters'])}" if liters < P["renew_min_liters"] \
                    else "có hóa đơn quá hạn quá 60 ngày"
                end_protection(r, "system", f"Hết 12 tháng, không đủ điều kiện gia hạn: {why} (BV-R4)")
                msgs.append(f"{r.no} hết bảo vệ giai đoạn 2")
            continue
        if not r.warned_at and until - t <= timedelta(days=P["warn_days"]):
            r.warned_at = t
            notify([p.user_id], "Khách sắp hết bảo vệ", f"{r.name} · còn {max(0, calendar_days(t, until))} ngày "
                   f"(đến {until:%d/%m/%Y})", "/customers", "warn")
    return msgs
