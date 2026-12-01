"""Kỳ hoa hồng, duyệt, chi trả và thuế (SPEC-BH-50 mục 9, bút toán mục 10)."""

import secrets
from datetime import datetime

from sqlalchemy import func, select

from app.core.clock import VN_TZ, add_days, aware, fmt_num, jround, now
from app.core.db import new_id
from app.core.models import AppSetting
from app.core.services import ActionError, Actor, log, log_created, notify, set_status
from app.extensions import db
from app.modules.dropship import rules as R
from app.modules.dropship.models import (
    E_HOLD,
    E_IN,
    E_OK,
    E_PAID,
    E_VOID,
    S_APPROVED,
    S_CARRY,
    S_PAID,
    S_WAIT_APPROVAL,
    S_WAIT_PARTNER,
    CommissionEntry,
    CommissionStatement,
    SalesPartner,
)
from app.modules.dropship.services.partners import bank_hold_active
from app.modules.finance.services.journal import journal


STEP_ROLE = {"QLK": "QLK", "KTT": "KTT", "GD": "GD"}
STEP_LABEL = {"QLK": "Quản lý kênh", "KTT": "Kế toán trưởng", "GD": "Giám đốc"}
PAYERS = ("KTT", "KTCN")


def period_bounds(period: str) -> tuple[datetime, datetime]:
    y, m = map(int, period.split("-"))
    start = datetime(y, m, 1, tzinfo=VN_TZ)
    end = datetime(y + (m == 12), m % 12 + 1, 1, tzinfo=VN_TZ)
    return start, end


def prev_period(t: datetime) -> str:
    y, m = t.year, t.month - 1
    if m == 0:
        y, m = y - 1, 12
    return f"{y:04d}-{m:02d}"


def _totals(s: CommissionStatement, p: SalesPartner) -> None:
    rows = db.session.scalars(select(CommissionEntry).where(CommissionEntry.statement_id == s.id)).all()
    s.commission = sum(e.amount for e in rows if e.amount > 0)
    s.clawback = sum(e.amount for e in rows if e.amount < 0)
    s.gross = s.commission + s.clawback + s.carry_in
    rate = R.CHANNEL_PARAMS["pit_rate"]
    # HT-R3: cá nhân khấu trừ TNCN khi tổng chi một lần từ ngưỡng; tổ chức xuất hóa đơn, không khấu trừ
    s.tax = jround(s.gross * rate) if p.kind == "Cá nhân" and s.gross >= R.CHANNEL_PARAMS["pit_threshold"] else 0
    s.net = s.gross - s.tax


def recompute(s: CommissionStatement) -> None:
    _totals(s, db.session.get(SalesPartner, s.partner_id))


def generate(period: str, by: str = "system") -> list[CommissionStatement]:
    """HT-R1: ngày 1 tháng sau, lập bảng cho từng Sales: dòng Đủ điều kiện, Thu hồi, số chuyển từ kỳ trước. CS-R1 thưởng bậc."""
    start, end = period_bounds(period)
    if end > now() and by == "system":
        return []
    out = []
    for p in db.session.scalars(select(SalesPartner).order_by(SalesPartner.code)).all():
        if db.session.scalars(select(CommissionStatement.id).where(CommissionStatement.partner_id == p.id,
                                                                   CommissionStatement.period == period)).first():
            continue
        rows = db.session.scalars(select(CommissionEntry).where(
            CommissionEntry.partner_id == p.id, CommissionEntry.status == E_OK, CommissionEntry.statement_id.is_(None),
            CommissionEntry.eligible_at < end)).all()
        carried = db.session.scalars(select(CommissionStatement).where(
            CommissionStatement.partner_id == p.id, CommissionStatement.status == S_CARRY)).all()
        if not rows and not carried:
            continue
        s = CommissionStatement(id=new_id("cs"), no=f"BHH-{period.replace('-', '')}-{p.code}", partner_id=p.id,
                                period=period, status="Nháp", created_at=now(), disputes=[], approvals=[],
                                carried_from=[c.id for c in carried], carry_in=sum(c.gross for c in carried))
        db.session.add(s)
        db.session.flush()
        for e in rows:
            e.statement_id, e.status = s.id, E_IN
        pol = R.policy_of(p)
        vol = sum(e.qty for e in rows if e.kind == "Hoa hồng" and e.eligible_at and aware(e.eligible_at) >= start)
        if pol and pol.tier_threshold and pol.tier_bonus and vol > pol.tier_threshold:
            over = vol - pol.tier_threshold
            b = CommissionEntry(id=new_id("ce"), partner_id=p.id, kind="Thưởng sản lượng", qty=over,
                                unit=pol.tier_bonus, base_amount=over * pol.tier_bonus, amount=over * pol.tier_bonus,
                                late_factor=1, status=E_IN, statement_id=s.id, created_at=now(), eligible_at=now(),
                                reason=f"Sản lượng tháng {fmt_num(vol)} lít, vượt ngưỡng {fmt_num(pol.tier_threshold)} (CS-R1)")
            db.session.add(b)
            journal("Thưởng sản lượng Sales thị trường", s.no, "641", "3388", b.amount)
        db.session.flush()
        _totals(s, p)
        log_created(s, by, f"Lập bảng hoa hồng kỳ {period}")
        if s.gross < 0 or s.net < R.CHANNEL_PARAMS["min_payout"]:
            note = ("Tổng kỳ âm (thu hồi lớn hơn hoa hồng)" if s.gross < 0
                    else f"Thực nhận dưới mức chi tối thiểu {fmt_num(R.CHANNEL_PARAMS['min_payout'])} ₫") + " – chuyển kỳ sau (HT-R6)"
            if s.gross < 0 and p.status == "Chấm dứt":
                p.receivable += -s.gross
                note = f"Sales đã chấm dứt: ghi công nợ phải thu {fmt_num(-s.gross)} ₫ (HT-R6)"
                journal("Thu hồi hoa hồng – Sales đã chấm dứt", s.no, "1388", "3388", -s.gross)
            set_status(s, S_CARRY, by, note)
        else:
            s.confirm_due = add_days(now(), R.CHANNEL_PARAMS["confirm_days"])
            set_status(s, S_WAIT_PARTNER, by, f"Sales xác nhận trước {s.confirm_due:%d/%m %H:%M}")
            notify([p.user_id], "Bảng hoa hồng chờ bạn xác nhận",
                   f"Kỳ {period}: thực nhận {fmt_num(s.net)} ₫ · quá {R.CHANNEL_PARAMS['confirm_days']} ngày coi như đồng ý",
                   "/commissions", "warn")
        for c in carried:
            log(c, c.status, by, f"Gộp vào {s.no}")
        out.append(s)
    return out


def confirm(p: SalesPartner, s: CommissionStatement, note: str | None = None, by: str | None = None) -> None:
    """HT-R2: Sales xác nhận (OTP – mục 12.2) → chờ duyệt cấp quản lý kênh."""
    if s.partner_id != p.id:
        raise ActionError("Bảng hoa hồng không thuộc bạn")
    if s.status != S_WAIT_PARTNER:
        raise ActionError(f"Bảng đang {s.status}, không ở Chờ Sales xác nhận")
    s.confirmed_at, s.confirm_note = now(), note or "Sales xác nhận"
    s.approval_step = "QLK"
    set_status(s, S_WAIT_APPROVAL, by or p.user_id, s.confirm_note)
    notify([p.manager_id or "QLK"], "Bảng hoa hồng chờ duyệt", f"{s.no} · {fmt_num(s.net)} ₫", "/channel/statements", "warn")


def dispute(p: SalesPartner, s: CommissionStatement, entry_id: str, note: str) -> None:
    """HT-R2: khiếu nại gắn vào dòng; dòng được tách ra (Tạm giữ) để không làm chậm phần còn lại."""
    if s.partner_id != p.id or s.status != S_WAIT_PARTNER:
        raise ActionError("Chỉ khiếu nại bảng của bạn đang chờ xác nhận")
    if not note:
        raise ActionError("Ghi nội dung khiếu nại")
    e = db.session.get(CommissionEntry, entry_id)
    if e is None or e.statement_id != s.id:
        raise ActionError("Dòng không thuộc bảng này")
    e.statement_id, e.status, e.reason = None, E_HOLD, f"Sales khiếu nại: {note}"
    s.disputes = [*s.disputes, {"entryId": e.id, "note": note, "at": now().isoformat(), "amount": e.amount}]
    recompute(s)
    log(s, s.status, p.user_id, f"Khiếu nại dòng {e.id}: {note}")
    notify([p.manager_id or "QLK"], "Sales khiếu nại dòng hoa hồng", f"{s.no}: {note} · trả lời trong 3 ngày làm việc",
           "/channel/statements", "warn")


def answer_dispute(a: Actor, s: CommissionStatement, entry_id: str, result: str, answer: str,
                   amount: int | None = None) -> None:
    """Quản lý kênh trả lời: giữ nguyên / điều chỉnh số tiền / không đủ điều kiện. Dòng giữ / điều chỉnh vào kỳ kế tiếp."""
    d = next((x for x in s.disputes if x["entryId"] == entry_id and not x.get("result")), None)
    if d is None:
        raise ActionError("Không có khiếu nại đang mở cho dòng này")
    if not answer:
        raise ActionError("Ghi nội dung trả lời")
    e = db.session.get(CommissionEntry, entry_id)
    if result == "void":
        journal("Hủy hoa hồng sau khiếu nại", s.no, "3388", "641", e.amount)
        e.status, e.amount, e.reason = E_VOID, 0, f"Khiếu nại: {answer}"
    elif result in ("keep", "adjust"):
        if result == "adjust":
            if amount is None or amount < 0:
                raise ActionError("Nhập số tiền sau điều chỉnh")
            journal("Điều chỉnh hoa hồng sau khiếu nại", s.no, "641", "3388", amount - e.amount)
            e.amount = amount
        e.status, e.reason = E_OK, f"Khiếu nại đã trả lời: {answer} – vào kỳ kế tiếp"
    else:
        raise ActionError("Kết quả: keep | adjust | void")
    s.disputes = [x if x is not d else {**d, "result": result, "answer": answer, "by": a.id,
                                        "answeredAt": now().isoformat()} for x in s.disputes]
    p = db.session.get(SalesPartner, s.partner_id)
    log(s, s.status, a.id, f"Trả lời khiếu nại dòng {entry_id}: {answer}")
    notify([p.user_id], "Khiếu nại hoa hồng đã được trả lời", answer, "/commissions", "info")


def _channel_total(period: str) -> int:
    return int(db.session.scalar(select(func.coalesce(func.sum(CommissionStatement.gross), 0)).where(
        CommissionStatement.period == period, CommissionStatement.status.not_in((S_CARRY,)))) or 0)


def approve(a: Actor, s: CommissionStatement) -> str:
    """HT-R4: quản lý kênh → kế toán trưởng → giám đốc nếu tổng hoa hồng toàn kênh trong kỳ vượt ngưỡng."""
    if s.status != S_WAIT_APPROVAL:
        raise ActionError(f"Bảng đang {s.status}")
    step = s.approval_step or "QLK"
    if a.role != STEP_ROLE[step]:
        raise ActionError(f"Bảng đang chờ {STEP_LABEL[step]} duyệt")
    s.approvals = [*s.approvals, {"by": a.id, "role": a.role, "at": now().isoformat()}]
    nxt = {"QLK": "KTT", "KTT": "GD" if _channel_total(s.period) > R.CHANNEL_PARAMS["gd_threshold"] else None,
           "GD": None}[step]
    if nxt:
        s.approval_step = nxt
        log(s, s.status, a.id, f"{STEP_LABEL[step]} duyệt → chờ {STEP_LABEL[nxt]}")
        return "next"
    s.approval_step = None
    set_status(s, S_APPROVED, a.id, f"{STEP_LABEL[step]} duyệt cấp cuối")
    notify(list(PAYERS), "Bảng hoa hồng đã duyệt – cần lập lệnh chi", f"{s.no} · {fmt_num(s.net)} ₫ · chi trước ngày 10",
           "/channel/statements", "info")
    return "approved"


def pay(a: Actor, s: CommissionStatement) -> None:
    """HT-R5: chuyển khoản vào tài khoản đã đăng ký (giả lập file / API ngân hàng). Bút toán 3388 / 112, 3335 (mục 10)."""
    if a.role not in PAYERS:
        raise ActionError("Chỉ kế toán lập lệnh chi hoa hồng")
    if s.status != S_APPROVED:
        raise ActionError(f"Bảng đang {s.status}, chưa duyệt")
    p = db.session.get(SalesPartner, s.partner_id)
    if not p.bank_account:
        raise ActionError("Sales chưa có tài khoản nhận hoa hồng")
    if bank_hold_active(p):
        raise ActionError("Tài khoản nhận tiền vừa đổi – tạm giữ 24 giờ trước khi chi (mục 4.1)")
    s.paid_at, s.paid_by = now(), a.id
    s.payout_ref = f"CK{now():%y%m%d}{secrets.token_hex(3).upper()}"
    ids = [s.id, *(s.carried_from or [])]
    for e in db.session.scalars(select(CommissionEntry).where(CommissionEntry.statement_id.in_(ids))):
        e.status, e.paid_at = E_PAID, s.paid_at
    for cid in s.carried_from or []:
        c = db.session.get(CommissionStatement, cid)
        set_status(c, S_PAID, a.id, f"Chi gộp trong {s.no}")
        c.paid_at, c.payout_ref = s.paid_at, s.payout_ref
    if p.kind == "Cá nhân":
        journal("Chi hoa hồng Sales thị trường", f"{s.no} · {s.payout_ref}", "3388", "112", s.net)
        if s.tax:
            journal("Khấu trừ thuế TNCN hoa hồng", s.no, "3388", "3335", s.tax)
    else:
        journal("Tổ chức xuất hóa đơn hoa hồng", s.no, "3388", "331", s.gross)
        journal("Chi hoa hồng cho tổ chức", f"{s.no} · {s.payout_ref}", "331", "112", s.net)
    set_status(s, S_PAID, a.id, f"Chuyển khoản {s.payout_ref} vào …{p.bank_account[-4:]}")
    tax = f", thuế TNCN khấu trừ {fmt_num(s.tax)} ₫" if s.tax else ""
    notify([p.user_id], "Hoa hồng đã chi", f"Kỳ {s.period}: {fmt_num(s.net)} ₫ · mã GD {s.payout_ref}{tax}",
           "/commissions", "success")


def batch(a: Actor, ids: list[str], fn) -> list[dict]:
    """Duyệt / chi cả lô; bảng lỗi không làm hỏng bảng khác (có thể loại từng bảng ra)."""
    out = []
    for sid in ids:
        s = db.session.get(CommissionStatement, sid)
        if s is None:
            out.append({"id": sid, "ok": False, "error": "Không tìm thấy bảng hoa hồng"})
            continue
        sp = db.session.begin_nested()
        try:
            r = fn(a, s)
            sp.commit()
            out.append({"id": sid, "ok": True, "status": s.status, "result": r if isinstance(r, str) else None})
        except ActionError as e:
            sp.rollback()
            out.append({"id": sid, "ok": False, "error": e.message})
    return out


AUTO_KEY = "commission_generated_period"


def tick() -> list[str]:
    """HT-R1: ngày 1 tự lập bảng kỳ trước. AC-13: quá hạn xác nhận → Chờ duyệt, 'coi như đồng ý'."""
    msgs = []
    t = now()
    period = prev_period(t)
    st = db.session.get(AppSetting, AUTO_KEY)
    if st is None or st.value.get("period") != period:
        made = generate(period)
        if st is None:
            st = AppSetting(key=AUTO_KEY, value={}, note="Kỳ hoa hồng đã tự lập (HT-R1)")
            db.session.add(st)
        st.value = {"period": period}
        if made:
            msgs.append(f"Đã lập {len(made)} bảng hoa hồng kỳ {period}")
    for s in db.session.scalars(select(CommissionStatement).where(CommissionStatement.status == S_WAIT_PARTNER)).all():
        if s.confirm_due and aware(s.confirm_due) <= t:
            p = db.session.get(SalesPartner, s.partner_id)
            confirm(p, s, "Coi như đồng ý – quá hạn xác nhận (HT-R2)", by="system")
            msgs.append(f"{s.no}: coi như Sales đồng ý")
    return msgs
