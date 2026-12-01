"""API cho app Sales thị trường (ST-01…ST-08). Mọi dữ liệu lọc ở máy chủ theo khách đang bảo vệ (BM-R2)."""

from flask import request
from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.api import commit
from app.core.auth import current_user, require_roles
from app.core.errors import ApiError, Forbidden
from app.core.schemas import ReasonSchema
from app.core.services import ActionError, get_or_404
from app.extensions import db
from app.modules.dropship import rules as R
from app.modules.dropship.models import CommissionEntry, CommissionStatement, CustomerRegistration
from app.modules.dropship.schemas import (
    BankChangeSchema,
    ChannelActionResultSchema,
    ChannelDocSchema,
    ChannelOrderInputSchema,
    ChannelQuoteInputSchema,
    EntryQuerySchema,
    EntrySchema,
    MessageSchema,
    MyRegistrationSchema,
    OtpSchema,
    PartnerMeSchema,
    ChannelDocListSchema,
    LoginSchema,
    TaxCheckSchema,
    PricingQuerySchema,
    ProfileInputSchema,
    RegistrationInputSchema,
    SendSchema,
    SignupSchema,
    StatementConfirmSchema,
    StatementDetailSchema,
    StatementDisputeSchema,
    StatementSchema,
    ChannelTrackingSchema,
)
from app.modules.dropship.services import commissions, partners, registrations, selling, statements, views
from app.modules.sales.models import Order, Quote
from app.modules.sales.services import quotes as quote_svc


bp = Blueprint("Sales thị trường – app (ST-01…08)", __name__,
               description="App điện thoại của Sales thị trường (SPEC-BH-50). Header X-User-Id = người dùng vai trò STT")

STT = ("STT",)
Me = PartnerMeSchema


def me():
    p = R.partner_of_user(current_user().id)
    if p is None:
        raise Forbidden("Tài khoản không phải Sales thị trường")
    return p


def _detail(p):
    p.missing = R.missing_profile(p)
    return p


# ---------------- ST-01 Đăng ký, đăng nhập ----------------
@bp.post("/signup")
@bp.arguments(SignupSchema)
@bp.response(201, Me)
def signup(data):
    """Tự đăng ký bằng SĐT + OTP (giả lập). Trả hồ sơ; dùng `userId` làm X-User-Id cho các lần gọi sau (ST-R1)"""
    if not data["otp"].isdigit() or len(data["otp"]) != 6:
        raise ActionError("Mã OTP gồm 6 chữ số")
    p = partners.signup(data)
    commit()
    return _detail(p)


@bp.post("/login")
@bp.arguments(LoginSchema)
@bp.response(200, Me)
def login(data):
    """Đăng nhập bằng SĐT + OTP (giả lập) – cổng riêng cho người ngoài công ty (BM-R1)"""
    p = R.find_partner_by_phone_or_id(R.norm_phone(data["phone"]))
    if p is None:
        raise ApiError("SĐT chưa đăng ký Sales thị trường", status=401, code="unauthorized")
    if p.status in ("Chấm dứt", "Từ chối"):
        raise ApiError(f"Tài khoản đã {p.status}", status=401, code="unauthorized")
    return _detail(p)


@bp.get("/me")
@bp.response(200, Me)
@require_roles(*STT)
def get_me():
    """Hồ sơ của tôi, trạng thái, chính sách, link giới thiệu (ST-08)"""
    return _detail(me())


@bp.patch("/me")
@bp.arguments(ProfileInputSchema)
@bp.response(200, Me)
@require_roles(*STT)
def patch_me(data):
    """Điền / bổ sung hồ sơ (Đã đăng ký, Bổ sung hồ sơ)"""
    p = partners.update_profile(selling.partner_actor(me()), me(), data)
    commit()
    return _detail(p)


@bp.post("/me/submit")
@bp.response(200, Me)
@require_roles(*STT)
def submit_me():
    """Nộp hồ sơ → kiểm tra trùng → Chờ xét duyệt (ST-R1, AC-01)"""
    p = partners.submit_profile(selling.partner_actor(me()), me())
    commit()
    return _detail(p)


@bp.post("/me/sign-contract")
@bp.arguments(OtpSchema)
@bp.response(200, Me)
@require_roles(*STT)
def sign_contract(data):
    """Ký hợp đồng cộng tác điện tử bằng OTP (ST-R3)"""
    p = partners.sign_contract(selling.partner_actor(me()), me(), data["otp"], request.remote_addr)
    commit()
    return _detail(p)


@bp.post("/me/bank")
@bp.arguments(BankChangeSchema)
@bp.response(200, Me)
@require_roles(*STT)
def change_bank(data):
    """Đề xuất đổi tài khoản nhận hoa hồng: OTP + quản lý kênh duyệt (ST-08)"""
    p = partners.request_bank_change(selling.partner_actor(me()), me(), data["account"], data["bank_name"], data["otp"])
    commit()
    return _detail(p)


# ---------------- ST-02 Trang chủ ----------------
@bp.get("/home")
@bp.response(200, schema=None)
@require_roles(*STT)
def home():
    """Hoa hồng 4 ô (Dự kiến / Chờ khách trả / Đủ điều kiện / Đã chi tháng này), sản lượng tháng, việc cần làm"""
    return R.camelize(views.home(me()))


# ---------------- ST-03 Khách của tôi ----------------
@bp.get("/customers")
@bp.response(200, MyRegistrationSchema(many=True))
@require_roles(*STT)
def my_customers():
    """Đăng ký khách của tôi, trạng thái bảo vệ, số ngày còn lại, công nợ từng khách"""
    return views.my_customers(me())


@bp.post("/registrations")
@bp.arguments(RegistrationInputSchema)
@bp.response(201, MyRegistrationSchema)
@require_roles(*STT)
def register_customer(data):
    """Đăng ký khách mới – kiểm tra trùng ngay (BV-R1). Bị chặn thì chỉ báo 'Khách đã có người phụ trách'"""
    p = me()
    r = registrations.register(selling.partner_actor(p), p, data)
    commit()
    return next(x for x in views.my_customers(p) if x["id"] == r.id)


@bp.post("/registrations/check")
@bp.arguments(TaxCheckSchema)
@bp.response(200, MessageSchema)
@require_roles(*STT)
def check_tax(data):
    """Kiểm tra trùng khi vừa nhập MST (không tạo đăng ký)"""
    chk = R.registration_check(me(), data["tax_code"])
    return {"ok": not chk["block"], "message": registrations.BLOCKED_MSG if chk["block"] else "Có thể đăng ký"}


# ---------------- ST-04 Báo giá & đơn ----------------
@bp.get("/pricing")
@bp.arguments(PricingQuerySchema, location="query")
@bp.response(200, schema=None)
@require_roles(*STT)
def pricing(args):
    """Giá cơ sở hiện hành, chiết khấu của khách, hoa hồng gốc, tình trạng hàng – cho thanh trượt nhường hoa hồng"""
    return R.camelize(selling.pricing_for(me(), args["customer_id"], args["location_id"]))


def _docs(model):
    p = me()
    ids = R.visible_customer_ids(p.id)
    if not ids:
        return []
    return db.session.scalars(select(model).where(model.partner_id == p.id, model.customer_id.in_(ids))
                              .order_by(model.date.desc())).all()


@bp.get("/quotes")
@bp.response(200, ChannelDocListSchema(many=True))
@require_roles(*STT)
def list_quotes():
    """Báo giá của tôi (chỉ khách đang bảo vệ)"""
    return _docs(Quote)


@bp.post("/quotes")
@bp.arguments(ChannelQuoteInputSchema)
@bp.response(201, ChannelActionResultSchema)
@require_roles(*STT)
def create_quote(data):
    """Lập và gửi duyệt báo giá. Nhường ≤ hoa hồng gốc → không cần duyệt (KB-R2, AC-06/07)"""
    q, r = selling.create_quote(me(), data)
    commit()
    return {"doc": q, "check": r}


@bp.get("/quotes/<quote_id>")
@bp.response(200, ChannelDocSchema)
@require_roles(*STT)
def get_quote(quote_id):
    """Chi tiết báo giá"""
    return selling.get_doc(me(), Quote, quote_id, "báo giá")


@bp.post("/quotes/<quote_id>/send")
@bp.arguments(SendSchema)
@bp.response(200, ChannelDocSchema)
@require_roles(*STT)
def send_quote(data, quote_id):
    """Gửi báo giá cho khách (PDF thương hiệu công ty, 'Người giới thiệu', 'Chỉ thanh toán vào tài khoản công ty' – KB-R3)"""
    p = me()
    q = selling.get_doc(p, Quote, quote_id, "báo giá")
    quote_svc.send_quote(selling.partner_actor(p), q, data["via"])
    commit()
    return q


@bp.post("/quotes/<quote_id>/won")
@bp.response(201, ChannelDocSchema)
@require_roles(*STT)
def quote_won(quote_id):
    """Khách chốt → tạo đơn nháp kế thừa giá và hoa hồng của báo giá"""
    p = me()
    q = selling.get_doc(p, Quote, quote_id, "báo giá")
    if R.can_sell(p):
        raise ActionError(R.can_sell(p))
    o = quote_svc.quote_won(selling.partner_actor(p), q)
    commit()
    return o


@bp.get("/orders")
@bp.response(200, ChannelDocListSchema(many=True))
@require_roles(*STT)
def list_orders():
    """Đơn của tôi (chỉ khách đang bảo vệ)"""
    return _docs(Order)


@bp.post("/orders")
@bp.arguments(ChannelOrderInputSchema)
@bp.response(201, ChannelActionResultSchema)
@require_roles(*STT)
def create_order(data):
    """Lên đơn và gửi. Đơn đầu của khách mới → Chờ xác minh (KB-R4, AC-08)"""
    o, r = selling.create_order(me(), data)
    commit()
    return {"doc": o, "check": r}


@bp.post("/orders/<order_id>/submit")
@bp.response(200, ChannelActionResultSchema)
@require_roles(*STT)
def submit_order(order_id):
    """Gửi đơn nháp (vd đơn tạo từ báo giá)"""
    from app.modules.sales.services.orders import submit_order as svc_submit

    p = me()
    o = selling.get_doc(p, Order, order_id, "đơn hàng")
    if R.can_sell(p):
        raise ActionError(R.can_sell(p))
    r = svc_submit(selling.partner_actor(p), o)
    commit()
    return {"doc": o, "check": r}


@bp.post("/orders/<order_id>/cancel")
@bp.arguments(ReasonSchema)
@bp.response(200, ChannelDocSchema)
@require_roles(*STT)
def cancel_order(data, order_id):
    """Hủy đơn chưa duyệt. Đơn đã duyệt cần quản lý kênh đồng ý (KB-R7)"""
    from app.modules.sales.services.orders import cancel_order as svc_cancel

    p = me()
    o = selling.get_doc(p, Order, order_id, "đơn hàng")
    svc_cancel(selling.partner_actor(p), o, data["reason"])
    commit()
    return o


# ---------------- ST-05 Theo dõi đơn ----------------
@bp.get("/orders/<order_id>")
@bp.response(200, ChannelTrackingSchema)
@require_roles(*STT)
def track_order(order_id):
    """Dòng thời gian rút gọn: duyệt, xuất kho, đang giao, đã giao, hóa đơn, thanh toán (KB-R8)"""
    o = selling.get_doc(me(), Order, order_id, "đơn hàng")
    return {"order": o, **R.camelize(selling.order_tracking(o))}


# ---------------- ST-06 Hoa hồng ----------------
@bp.get("/commissions")
@bp.arguments(EntryQuerySchema, location="query")
@bp.response(200, EntrySchema(many=True))
@require_roles(*STT)
def my_entries(args):
    """Chi tiết hoa hồng theo hóa đơn, lọc theo trạng thái"""
    q = select(CommissionEntry).where(CommissionEntry.partner_id == me().id)
    if args.get("status"):
        q = q.where(CommissionEntry.status == args["status"])
    return db.session.scalars(q.order_by(CommissionEntry.created_at.desc())).all()


@bp.get("/commissions/summary")
@bp.response(200, schema=None)
@require_roles(*STT)
def my_summary():
    """Tổng theo trạng thái"""
    return R.camelize(commissions.summary(me().id))


@bp.get("/statements")
@bp.response(200, StatementSchema(many=True))
@require_roles(*STT)
def my_statements():
    """Bảng hoa hồng kỳ của tôi, lịch sử chi"""
    return db.session.scalars(select(CommissionStatement).where(CommissionStatement.partner_id == me().id)
                              .order_by(CommissionStatement.period.desc())).all()


def _my_statement(sid):
    s = get_or_404(CommissionStatement, sid, "bảng hoa hồng")
    if s.partner_id != me().id:
        raise Forbidden("Bảng hoa hồng không thuộc bạn")
    return s


@bp.get("/statements/<statement_id>")
@bp.response(200, StatementDetailSchema)
@require_roles(*STT)
def my_statement(statement_id):
    """Chi tiết bảng kỳ"""
    return _my_statement(statement_id)


@bp.post("/statements/<statement_id>/confirm")
@bp.arguments(StatementConfirmSchema)
@bp.response(200, StatementDetailSchema)
@require_roles(*STT)
def confirm_statement(data, statement_id):
    """Xác nhận bảng kỳ (OTP – BM-R1)"""
    if not data["otp"].isdigit() or len(data["otp"]) != 6:
        raise ActionError("Mã OTP gồm 6 chữ số")
    s = _my_statement(statement_id)
    statements.confirm(me(), s, data.get("note"))
    commit()
    return s


@bp.post("/statements/<statement_id>/dispute")
@bp.arguments(StatementDisputeSchema)
@bp.response(200, StatementDetailSchema)
@require_roles(*STT)
def dispute_line(data, statement_id):
    """Khiếu nại một dòng – dòng được tách ra Tạm giữ (HT-R2)"""
    s = _my_statement(statement_id)
    statements.dispute(me(), s, data["entry_id"], data["note"])
    commit()
    return s


# ---------------- ST-07 Link & QR ----------------
@bp.get("/referral")
@bp.response(200, schema=None)
@require_roles(*STT)
def referral():
    """Link, mã giới thiệu, số yêu cầu báo giá nhận được (KB-R10)"""
    p = me()
    n = len(db.session.scalars(select(CustomerRegistration.id).where(
        CustomerRegistration.partner_id == p.id, CustomerRegistration.source == "Link giới thiệu")).all())
    return {"code": p.referral_code, "path": f"/dropship/#/r/{p.referral_code}", "requests": n}


blueprints = [(bp, "/api/dropship")]
