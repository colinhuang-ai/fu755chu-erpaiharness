"""Endpoint dùng chung cho cả 3 app (health, người dùng hiện tại, thông báo, tính L15) và quản trị hệ thống
(đồng hồ nghiệp vụ, tác vụ định kỳ, tham số)."""

from flask_smorest import Blueprint
from sqlalchemy import select, text

from app.core import clock
from app.core.api import commit
from app.core.auth import authenticated, current_user, require_roles
from app.core.models import Notification
from app.core.params import PARAMS
from app.core.schemas import camelcase, envelope, wrap
from app.core.services import get_or_404
from app.extensions import db
from app.modules.hrm.models import Driver
from app.modules.inventory import rules as inventory_rules
from app.modules.inventory.schemas import L15QuerySchema, L15Schema
from app.modules.sales.services import pricing
from app.modules.system.schemas import (
    ClockInputSchema,
    ClockSchema,
    MeSchema,
    NotificationQuerySchema,
    NotificationSchema,
    TickResultSchema,
)


health_bp = Blueprint("Hệ thống", __name__, description="Health check")


bp = Blueprint("Dùng chung", __name__, description="Người dùng hiện tại, thông báo, tiện ích – dùng cho cả 3 app")


@health_bp.get("/health")
@health_bp.response(200, schema=None)
@health_bp.doc(security=[])
def health():
    """Kiểm tra API và kết nối database"""
    try:
        db.session.execute(text("SELECT 1"))
        db_status = "ok"
    except Exception as exc:  # noqa: BLE001
        db_status = f"error: {exc.__class__.__name__}"
    ok = db_status == "ok"
    return {"status": "ok" if ok else "degraded", "db": db_status}, 200 if ok else 503


@bp.get("/me")
@bp.response(200, MeSchema)
@authenticated
def me():
    """Người dùng đang đăng nhập (kèm hồ sơ tài xế nếu là tài xế) và giờ nghiệp vụ"""
    u = current_user()
    d = db.session.scalars(select(Driver).where(Driver.user_id == u.id)).first()
    return {"user": u, "driver": d, "now": clock.now()}


def _mine(n: Notification) -> bool:
    u = current_user()
    return u.id in (n.to or []) or u.role in (n.to or [])


@bp.get("/notifications")
@bp.arguments(NotificationQuerySchema, location="query")
@bp.response(200, envelope(NotificationSchema, "NotificationList"))
@authenticated
def notifications(args):
    """Thông báo của tôi (gửi theo user hoặc theo vai trò – mục 13)"""
    uid = current_user().id
    out = []
    for n in db.session.scalars(select(Notification).order_by(Notification.at.desc()).limit(1000)):
        if not _mine(n):
            continue
        n.read = uid in (n.read_by or [])
        if args["unread"] and n.read:
            continue
        out.append(n)
        if len(out) >= args["limit"]:
            break
    return wrap(out)


@bp.post("/notifications/<notification_id>/read")
@bp.response(200, NotificationSchema)
@authenticated
def mark_read(notification_id):
    """Đánh dấu đã đọc"""
    n = get_or_404(Notification, notification_id, "thông báo")
    uid = current_user().id
    if uid not in (n.read_by or []):
        n.read_by = [*(n.read_by or []), uid]
    commit()
    n.read = True
    return n


@bp.post("/notifications/read-all")
@bp.response(204)
@authenticated
def mark_all_read():
    """Đánh dấu tất cả đã đọc"""
    uid = current_user().id
    for n in db.session.scalars(select(Notification).order_by(Notification.at.desc()).limit(1000)):
        if _mine(n) and uid not in (n.read_by or []):
            n.read_by = [*(n.read_by or []), uid]
    commit()


@bp.get("/calc/l15")
@bp.arguments(L15QuerySchema, location="query")
@bp.response(200, L15Schema)
@authenticated
def calc_l15(args):
    """Quy đổi lít thực tế → L15 theo nhiệt độ, tỷ trọng 15°C (SL-R3, ASTM D1250 bảng 54B xấp xỉ)"""
    calc = inventory_rules.reading_with_l15(args["product_id"], args["liters"], args["temp_c"], args["density15"])
    return {**args, **calc}


admin_bp = Blueprint("BO – Hệ thống", __name__,
                     description="Đồng hồ nghiệp vụ, tác vụ định kỳ (GIA-R5, BG-R3), tham số")


@admin_bp.get("/system/params")
@admin_bp.response(200, schema=None)
@authenticated
def params():
    """Tham số nghiệp vụ đang áp dụng (giá trị đề xuất – mục 17)"""
    return {camelcase(k): v for k, v in PARAMS.items()}


@admin_bp.get("/system/clock")
@admin_bp.response(200, ClockSchema)
@authenticated
def get_clock():
    """Giờ nghiệp vụ hiện tại"""
    return {"now": clock.now(), "simulated": clock.is_simulated()}


@admin_bp.post("/system/clock")
@admin_bp.arguments(ClockInputSchema)
@admin_bp.response(200, ClockSchema)
@require_roles("GD", "KTT", "DIEUDO", "TPKD")
def set_clock(data):
    """Đặt / tua / reset đồng hồ giả lập (phục vụ demo và kiểm thử nghiệm thu)"""
    if data["reset"]:
        clock.reset_clock()
    elif data["sim_start"]:
        clock.set_clock(clock.SIM_START)
    elif data["set"]:
        clock.set_clock(data["set"])
    elif data["advance_minutes"]:
        clock.advance_clock(data["advance_minutes"])
    commit()
    return {"now": clock.now(), "simulated": clock.is_simulated()}


@admin_bp.post("/system/tick")
@admin_bp.response(200, TickResultSchema)
@authenticated
def tick():
    """Chạy tác vụ định kỳ ngay: đổi kỳ giá (GIA-R5), báo giá hết hiệu lực (BG-R3), kênh Sales thị trường
    (hết bảo vệ khách BV-R3..R5, hoa hồng quá hạn HH-R2, lập bảng kỳ HT-R1, coi như đồng ý HT-R2)"""
    from app.modules.dropship.services import channel_tick

    msgs = pricing.system_tick()
    msgs += channel_tick()
    commit()
    return {"messages": msgs}


@admin_bp.get("/snapshot")
@admin_bp.response(200, schema=None)
@admin_bp.doc(description="Toàn bộ dữ liệu theo cấu trúc `ErpState` của prototype (prototype/shared/src/types.ts), "
                          "kèm `now` (giờ nghiệp vụ) và `simulated`. Back-office dùng để hiển thị; thao tác ghi đi qua "
                          "endpoint nghiệp vụ. Cờ `read` của thông báo tính theo người gọi.")
@authenticated
def snapshot():
    """Toàn bộ dữ liệu cho back-office (cấu trúc ErpState)"""
    from app.modules.system.snapshot import dump_state

    return {**dump_state(current_user()), "now": clock.now().isoformat(), "simulated": clock.is_simulated()}


@admin_bp.post("/system/reset-demo")
@admin_bp.response(204)
@authenticated
def reset_demo():
    """Xóa dữ liệu và nạp lại dữ liệu mẫu, đồng hồ về 26/11/2026 09:20 (như `flask erp seed`). Chỉ khi DEMO_RESET=1"""
    from flask import current_app

    from app.core.errors import ApiError
    from app.seed import clear_all, load_seed

    if not current_app.config.get("DEMO_RESET"):
        raise ApiError("Máy chủ không bật DEMO_RESET", status=403, code="forbidden")
    clear_all()
    db.session.expunge_all()  # bỏ object cũ (vd người gọi) khỏi identity map trước khi nạp lại cùng id
    load_seed()
    from app.modules.dropship.seed import load_channel_seed

    load_channel_seed()
    clock.set_clock(clock.SIM_START)
    commit()


blueprints = [(health_bp, "/api"), (bp, "/api"), (admin_bp, "/api/backoffice")]
