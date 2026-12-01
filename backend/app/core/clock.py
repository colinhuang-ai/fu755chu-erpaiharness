"""Đồng hồ nghiệp vụ.

Mặc định dùng giờ thật (Asia/Ho_Chi_Minh). Có thể đặt đồng hồ giả lập để demo – giống prototype:
neo {real, sim} lưu trong bảng app_settings, thời gian giả lập = sim + (giờ thật hiện tại − real).
"""

import math
from datetime import datetime, timedelta, timezone

from flask import g, has_app_context


VN_TZ = timezone(timedelta(hours=7))


SIM_START = datetime(2026, 11, 26, 9, 20, tzinfo=VN_TZ)  # prototype/shared/src/format.ts


CLOCK_KEY = "clock"


_UNSET = object()


def _real_now() -> datetime:
    return datetime.now(VN_TZ)


def _anchor():
    cached = g.get("_erp_clock_anchor", _UNSET) if has_app_context() else _UNSET
    if cached is not _UNSET:
        return cached
    anchor = None
    if has_app_context():
        from app.extensions import db
        from app.core.models import AppSetting

        try:
            row = db.session.get(AppSetting, CLOCK_KEY)
        except Exception:  # noqa: BLE001 – bảng chưa tạo (trước migrate)
            row = None
        if row and row.value:
            anchor = (datetime.fromisoformat(row.value["real"]), datetime.fromisoformat(row.value["sim"]))
        g._erp_clock_anchor = anchor
    return anchor


def now() -> datetime:
    anchor = _anchor()
    real = _real_now()
    if anchor is None:
        return real.replace(microsecond=0)
    real0, sim0 = anchor
    return (sim0 + (real - real0)).astimezone(VN_TZ).replace(microsecond=0)


def _save_anchor(sim: datetime | None) -> None:
    from app.extensions import db
    from app.core.models import AppSetting

    row = db.session.get(AppSetting, CLOCK_KEY)
    if sim is None:
        if row:
            db.session.delete(row)
    else:
        value = {"real": _real_now().isoformat(), "sim": aware(sim).isoformat()}
        if row:
            row.value = value
        else:
            db.session.add(AppSetting(key=CLOCK_KEY, value=value, note="Neo đồng hồ giả lập"))
    g.pop("_erp_clock_anchor", None)


def set_clock(sim: datetime) -> datetime:
    _save_anchor(sim)
    return sim


def advance_clock(minutes: int) -> datetime:
    target = now() + timedelta(minutes=minutes)
    _save_anchor(target)
    return target


def reset_clock() -> None:
    """Về giờ thật."""
    _save_anchor(None)


def is_simulated() -> bool:
    return _anchor() is not None


# ---------------- Tiện ích ngày giờ (format.ts) ----------------
def aware(dt: datetime | str | None) -> datetime | None:
    if dt is None:
        return None
    if isinstance(dt, str):
        dt = datetime.fromisoformat(dt)
    if dt.tzinfo is None:
        dt = dt.replace(tzinfo=VN_TZ)
    return dt.astimezone(VN_TZ)


def add_days(dt: datetime, days: float) -> datetime:
    return aware(dt) + timedelta(days=days)


def minutes_between(a: datetime, b: datetime) -> int:
    return jround((aware(b) - aware(a)).total_seconds() / 60)


def days_between(a: datetime, b: datetime) -> int:
    return math.floor((aware(b) - aware(a)).total_seconds() / 86400)


def calendar_days(a: datetime, b: datetime) -> int:
    """Chênh lệch theo ngày lịch (giờ VN)."""
    return (aware(b).date() - aware(a).date()).days


def end_of_day(dt: datetime) -> datetime:
    return aware(dt).replace(hour=23, minute=59, second=0, microsecond=0)


def fmt_date(dt: datetime | str | None) -> str:
    return aware(dt).strftime("%d/%m/%Y") if dt else "—"


def fmt_time(dt: datetime | str | None) -> str:
    return aware(dt).strftime("%H:%M") if dt else "—"


def jround(x: float) -> int:
    """Làm tròn như Math.round của JS (0,5 làm tròn lên) để khớp số với prototype."""
    return math.floor(x + 0.5)


def fmt_num(n: float) -> str:
    """1234567 → '1.234.567' (kiểu vi-VN)."""
    return f"{jround(n):,}".replace(",", ".")


def fmt_dec(x: float, digits: int = 1) -> str:
    return f"{x:.{digits}f}".replace(".", ",")
