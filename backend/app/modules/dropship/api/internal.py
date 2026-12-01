"""Màn hình nội bộ kênh Sales thị trường (ST-10…ST-15) – quản lý kênh, TP KD, GĐ, kế toán."""

from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.api import commit
from app.core.auth import actor, require_roles
from app.core.schemas import NoteSchema, ReasonSchema
from app.core.services import get_or_404
from app.extensions import db
from app.modules.dropship import rules as R
from app.modules.dropship.models import (
    CommissionEntry,
    CommissionPolicy,
    CommissionStatement,
    CustomerRegistration,
    SalesPartner,
)
from app.modules.dropship.schemas import (
    AssignSchema,
    BatchResultSchema,
    DecideSchema,
    DisputeAnswerSchema,
    DisputeDecideSchema,
    DisputeOpenSchema,
    EntryQuerySchema,
    EntrySchema,
    GenerateSchema,
    IdsSchema,
    PartnerDetailSchema,
    PartnerSchema,
    PolicyInputSchema,
    PolicySchema,
    PolicyUpdateSchema,
    RegistrationListSchema,
    RegistrationSchema,
    ReviewSchema,
    StatementDetailSchema,
    StatementSchema,
    SuspendSchema,
    VerifySchema,
)
from app.modules.dropship.services import partners, policies, registrations, selling, statements, views
from app.modules.sales.models import Order
from app.modules.sales.schemas import OrderActionResultSchema


bp = Blueprint("BO – Kênh Sales thị trường (ST-10…15)", __name__,
               description="Quản lý kênh: hồ sơ Sales, đăng ký khách, xác minh, chính sách, bảng hoa hồng (SPEC-BH-50)")

CHANNEL_VIEW = ("QLK", "TPKD", "GD", "KTT", "KTCN")
MANAGE = ("QLK", "GD")


def _partner(pid):
    p = get_or_404(SalesPartner, pid, "Sales thị trường")
    p.missing = R.missing_profile(p)
    return p


# ---------------- ST-10 Danh sách Sales thị trường ----------------
@bp.get("/channel/partners")
@bp.response(200, PartnerSchema(many=True))
@require_roles(*CHANNEL_VIEW)
def list_partners():
    """Hàng chờ xét duyệt, hồ sơ, trạng thái, hạng, chính sách"""
    return db.session.scalars(select(SalesPartner).order_by(SalesPartner.code)).all()


@bp.get("/channel/partners/<partner_id>")
@bp.response(200, PartnerDetailSchema)
@require_roles(*CHANNEL_VIEW)
def get_partner(partner_id):
    """Chi tiết hồ sơ, cảnh báo trùng (ST-R1), nhật ký"""
    p = _partner(partner_id)
    p.flags = R.partner_flags(p) if p.status in ("Đã đăng ký", "Chờ xét duyệt", "Bổ sung hồ sơ") else p.flags
    return p


@bp.post("/channel/partners/<partner_id>/review")
@bp.arguments(ReviewSchema)
@bp.response(200, PartnerDetailSchema)
@require_roles("QLK")
def review_partner(data, partner_id):
    """Duyệt / yêu cầu bổ sung / từ chối hồ sơ (ST-R2)"""
    p = _partner(partner_id)
    partners.review(actor(), p, data["action"], data["note"], data["policy_id"], data["tier"])
    commit()
    return _partner(partner_id)


@bp.post("/channel/partners/<partner_id>/suspend")
@bp.arguments(SuspendSchema)
@bp.response(200, PartnerDetailSchema)
@require_roles(*MANAGE)
def suspend_partner(data, partner_id):
    """Tạm ngưng (ST-R4); nghi gian lận → hoa hồng chờ chi Tạm giữ"""
    partners.suspend(actor(), _partner(partner_id), data["reason"], data["fraud"])
    commit()
    return _partner(partner_id)


@bp.post("/channel/partners/<partner_id>/reactivate")
@bp.arguments(NoteSchema)
@bp.response(200, PartnerDetailSchema)
@require_roles(*MANAGE)
def reactivate_partner(data, partner_id):
    """Mở lại Sales đang tạm ngưng"""
    partners.reactivate(actor(), _partner(partner_id), data["note"])
    commit()
    return _partner(partner_id)


@bp.post("/channel/partners/<partner_id>/terminate")
@bp.arguments(ReasonSchema)
@bp.response(200, PartnerDetailSchema)
@require_roles(*MANAGE)
def terminate_partner(data, partner_id):
    """Chấm dứt hợp đồng: khách đang bảo vệ chuyển về công ty (ST-R5)"""
    partners.terminate(actor(), _partner(partner_id), data["reason"])
    commit()
    return _partner(partner_id)


@bp.post("/channel/partners/<partner_id>/assign")
@bp.arguments(AssignSchema)
@bp.response(200, PartnerDetailSchema)
@require_roles("QLK")
def assign_policy(data, partner_id):
    """Gán hạng và chính sách hoa hồng"""
    partners.set_policy(actor(), _partner(partner_id), data["policy_id"], data["tier"])
    commit()
    return _partner(partner_id)


@bp.post("/channel/partners/<partner_id>/bank")
@bp.arguments(DecideSchema)
@bp.response(200, PartnerDetailSchema)
@require_roles("QLK")
def decide_bank(data, partner_id):
    """Duyệt / từ chối đổi tài khoản nhận hoa hồng"""
    partners.decide_bank_change(actor(), _partner(partner_id), data["approve"], data["note"])
    commit()
    return _partner(partner_id)


# ---------------- ST-11 Đăng ký khách & tranh chấp ----------------
@bp.get("/channel/registrations")
@bp.response(200, RegistrationListSchema(many=True))
@require_roles(*CHANNEL_VIEW)
def list_registrations():
    """Đăng ký khách: kết quả kiểm tra trùng, cảnh báo, bằng chứng, trạng thái bảo vệ"""
    return db.session.scalars(select(CustomerRegistration).order_by(CustomerRegistration.registered_at.desc())).all()


def _reg(rid):
    return get_or_404(CustomerRegistration, rid, "đăng ký khách")


@bp.get("/channel/registrations/<reg_id>")
@bp.response(200, RegistrationSchema)
@require_roles(*CHANNEL_VIEW)
def get_registration(reg_id):
    """Chi tiết đăng ký + nhật ký quyết định"""
    return _reg(reg_id)


@bp.post("/channel/registrations/<reg_id>/approve")
@bp.arguments(NoteSchema)
@bp.response(200, RegistrationSchema)
@require_roles("QLK")
def approve_registration(data, reg_id):
    """Duyệt đăng ký → bảo vệ giai đoạn 1 (60 ngày chờ đơn đầu – BV-R2, BV-R3)"""
    r = registrations.approve(actor(), _reg(reg_id), data["note"])
    commit()
    return r


@bp.post("/channel/registrations/<reg_id>/reject")
@bp.arguments(ReasonSchema)
@bp.response(200, RegistrationSchema)
@require_roles("QLK")
def reject_registration(data, reg_id):
    """Từ chối đăng ký (có lý do)"""
    r = registrations.reject(actor(), _reg(reg_id), data["reason"])
    commit()
    return r


@bp.post("/channel/registrations/<reg_id>/extend")
@bp.arguments(NoteSchema)
@bp.response(200, RegistrationSchema)
@require_roles("QLK")
def extend_registration(data, reg_id):
    """Gia hạn bảo vệ giai đoạn 1 thêm 30 ngày, một lần (BV-R3)"""
    r = registrations.extend(actor(), _reg(reg_id), data["note"])
    commit()
    return r


@bp.post("/channel/registrations/<reg_id>/dispute")
@bp.arguments(DisputeOpenSchema)
@bp.response(200, RegistrationSchema)
@require_roles("NVKD", "TPKD", "QLK")
def open_dispute(data, reg_id):
    """Khiếu nại tranh chấp khách (NV KD / quản lý kênh ghi nhận thay Sales) – BV-R8"""
    r = registrations.open_dispute(actor(), _reg(reg_id), data["claim"])
    commit()
    return r


@bp.post("/channel/registrations/<reg_id>/decide")
@bp.arguments(DisputeDecideSchema)
@bp.response(200, RegistrationSchema)
@require_roles("QLK", "TPKD")
def decide_dispute(data, reg_id):
    """Quyết định tranh chấp: giữ / chuyển người hưởng / hết bảo vệ (BV-R8)"""
    r = registrations.decide_dispute(actor(), _reg(reg_id), data["decision"], data["note"], data["to_partner_id"])
    commit()
    return r


# ---------------- ST-12 Xác minh khách mới ----------------
@bp.get("/channel/verifications")
@bp.response(200, schema=None)
@require_roles(*CHANNEL_VIEW)
def list_verifications():
    """Đơn đầu chờ xác minh + hồ sơ đăng ký khách (KB-R4)"""
    out = []
    for o in db.session.scalars(select(Order).where(Order.status == "Chờ xác minh").order_by(Order.date)):
        r = R.protection_of(o.customer_id)
        p = db.session.get(SalesPartner, o.partner_id) if o.partner_id else None
        out.append({"orderId": o.id, "orderNo": o.no, "date": o.date.isoformat(), "customerId": o.customer_id,
                    "customerName": o.customer.name, "customerType": o.customer.type, "taxCode": o.customer.tax_code,
                    "liters": sum(l.qty for l in o.lines), "amount": sum(l.qty * l.price for l in o.lines),
                    "partner": p.code + " " + p.name if p else None, "contact": r.contact if r else None,
                    "location": r.location if r else None, "registrationNo": r.no if r else None})
    return out


@bp.post("/channel/orders/<order_id>/verify")
@bp.arguments(VerifySchema)
@bp.response(200, OrderActionResultSchema)
@require_roles("QLK")
def verify_order(data, order_id):
    """Ghi kết quả xác minh: đạt → đơn đi tiếp bước 2 (kiểm tra hạn mức, duyệt); không đạt → trả lại"""
    from app.modules.sales.services.views import order_detail

    o = get_or_404(Order, order_id, "đơn hàng")
    r = selling.verify_order(actor(), o, data)
    commit()
    return {"order": order_detail(o), "check": r}


# ---------------- ST-13 Chính sách hoa hồng ----------------
@bp.get("/channel/policies")
@bp.response(200, PolicySchema(many=True))
@require_roles(*CHANNEL_VIEW)
def list_policies():
    """Danh mục chính sách, lịch sử phiên bản"""
    return db.session.scalars(select(CommissionPolicy).order_by(CommissionPolicy.code)).all()


@bp.post("/channel/policies")
@bp.arguments(PolicyInputSchema)
@bp.response(201, PolicySchema)
@require_roles(*MANAGE)
def create_policy(data):
    """Tạo chính sách nháp"""
    pol = policies.create(actor(), {k: v for k, v in data.items() if v is not None})
    commit()
    return pol


def _pol(pid):
    return get_or_404(CommissionPolicy, pid, "chính sách")


@bp.patch("/channel/policies/<policy_id>")
@bp.arguments(PolicyUpdateSchema(partial=True))
@bp.response(200, PolicySchema)
@require_roles(*MANAGE)
def update_policy(data, policy_id):
    """Sửa chính sách nháp"""
    pol = policies.update(actor(), _pol(policy_id), {k: v for k, v in data.items() if v is not None})
    commit()
    return pol


@bp.post("/channel/policies/<policy_id>/new-version")
@bp.response(201, PolicySchema)
@require_roles(*MANAGE)
def new_policy_version(policy_id):
    """Tạo phiên bản mới từ chính sách đang hiệu lực (CS-R4: không sửa chính sách đã ban hành)"""
    pol = policies.new_version(actor(), _pol(policy_id))
    commit()
    return pol


@bp.post("/channel/policies/<policy_id>/issue")
@bp.response(200, PolicySchema)
@require_roles("GD")
def issue_policy(policy_id):
    """Giám đốc ban hành; báo Sales bị ảnh hưởng trước 7 ngày (CS-R7)"""
    pol = policies.issue(actor(), _pol(policy_id))
    commit()
    return pol


@bp.get("/channel/policies/<policy_id>/simulate")
@bp.response(200, schema=None)
@require_roles(*CHANNEL_VIEW)
def simulate_policy(policy_id):
    """Mô phỏng tác động trên dữ liệu 3 tháng"""
    return R.camelize(policies.simulate(_pol(policy_id)))


# ---------------- ST-14 Bảng hoa hồng kỳ ----------------
@bp.get("/channel/statements")
@bp.response(200, StatementSchema(many=True))
@require_roles(*CHANNEL_VIEW)
def list_statements():
    """Tổng hợp theo Sales, trạng thái, bước duyệt"""
    return db.session.scalars(select(CommissionStatement).order_by(CommissionStatement.period.desc(),
                                                                   CommissionStatement.no)).all()


def _st(sid):
    return get_or_404(CommissionStatement, sid, "bảng hoa hồng")


@bp.get("/channel/statements/<statement_id>")
@bp.response(200, StatementDetailSchema)
@require_roles(*CHANNEL_VIEW)
def get_statement(statement_id):
    """Chi tiết bảng: các dòng, khiếu nại, nhật ký"""
    return _st(statement_id)


@bp.post("/channel/statements/generate")
@bp.arguments(GenerateSchema)
@bp.response(200, StatementSchema(many=True))
@require_roles("QLK", "KTT")
def generate_statements(data):
    """Lập bảng hoa hồng kỳ (hệ thống tự chạy ngày 1 hằng tháng – HT-R1)"""
    out = statements.generate(data["period"], actor().id)
    commit()
    return out


@bp.post("/channel/statements/<statement_id>/answer")
@bp.arguments(DisputeAnswerSchema)
@bp.response(200, StatementDetailSchema)
@require_roles("QLK")
def answer_dispute(data, statement_id):
    """Trả lời khiếu nại dòng (HT-R2)"""
    s = _st(statement_id)
    statements.answer_dispute(actor(), s, data["entry_id"], data["result"], data["answer"], data["amount"])
    commit()
    return s


@bp.post("/channel/statements/approve")
@bp.arguments(IdsSchema)
@bp.response(200, BatchResultSchema(many=True))
@require_roles("QLK", "KTT", "GD")
def approve_statements(data):
    """Duyệt cả lô theo cấp: quản lý kênh → KTT → GĐ nếu tổng kỳ vượt ngưỡng (HT-R4)"""
    out = statements.batch(actor(), data["ids"], statements.approve)
    commit()
    return out


@bp.post("/channel/statements/pay")
@bp.arguments(IdsSchema)
@bp.response(200, BatchResultSchema(many=True))
@require_roles("KTT", "KTCN")
def pay_statements(data):
    """Lập lệnh chi (chuyển khoản), khấu trừ thuế TNCN, bút toán (HT-R3, HT-R5)"""
    out = statements.batch(actor(), data["ids"], lambda a, s: statements.pay(a, s))
    commit()
    return out


@bp.get("/channel/entries")
@bp.arguments(EntryQuerySchema, location="query")
@bp.response(200, EntrySchema(many=True))
@require_roles(*CHANNEL_VIEW)
def list_entries(args):
    """Dòng hoa hồng toàn kênh (lọc theo Sales, trạng thái)"""
    q = select(CommissionEntry)
    if args.get("partner_id"):
        q = q.where(CommissionEntry.partner_id == args["partner_id"])
    if args.get("status"):
        q = q.where(CommissionEntry.status == args["status"])
    return db.session.scalars(q.order_by(CommissionEntry.created_at.desc())).all()


# ---------------- ST-15 Dashboard kênh ----------------
@bp.get("/channel/dashboard")
@bp.response(200, schema=None)
@require_roles(*CHANNEL_VIEW)
def dashboard():
    """Sản lượng, doanh thu, hoa hồng, phễu, tuổi nợ theo Sales; khách sắp hết bảo vệ (mục 15)"""
    return R.camelize(views.dashboard())


blueprints = [(bp, "/api/backoffice")]
