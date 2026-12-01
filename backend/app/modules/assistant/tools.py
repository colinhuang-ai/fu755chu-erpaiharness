"""Tool cho trợ lý AI: tra đơn hàng, công nợ khách, hộp duyệt, pipeline (CHỈ ĐỌC) và đăng bài fanpage.

Mỗi tool áp đúng phân quyền như endpoint tương ứng (mục 14): NV KD chỉ thấy khách / đơn mình phụ trách,
pipeline chỉ TP KD / GĐ, công nợ theo DEBT_VIEWERS. Tool nghiệp vụ không đổi dữ liệu – muốn thao tác, người dùng
làm trên màn hình tương ứng. Ngoại lệ duy nhất là đăng bài fanpage (`fanpage.py`): soạn nháp ở một lượt chat, chỉ
đăng ở lượt sau, khi người dùng đã xem và xác nhận.
"""

import json
from datetime import date, datetime

from sqlalchemy import or_, select

from app.core.auth import DEBT_VIEWERS
from app.extensions import db
from app.modules.assistant import fanpage
from app.modules.finance import rules as finance_rules
from app.modules.hrm.models import User
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import ApprovalRequest, Customer, Order

MAX_LIMIT = 30

# Định nghĩa tool gửi cho Claude. strict + additionalProperties=false để input khớp schema;
# eager_input_streaming để input stream ngay khi sinh (phía server phải tự kiểm tra – xem validate()).
TOOLS: list[dict] = [
    {
        "name": "search_orders",
        "description": (
            "Tìm đơn hàng bán buôn. Trả về số đơn, khách, trạng thái, ngày giao, số lít, giá trị và tiến độ "
            "giao hàng / hóa đơn / thanh toán. Dùng khi người dùng hỏi về danh sách đơn, đơn của một khách, "
            "hoặc đơn theo trạng thái."
        ),
        "strict": True,
        "eager_input_streaming": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "status": {
                    "type": ["string", "null"],
                    "description": "Lọc theo trạng thái, ví dụ 'Chờ duyệt', 'Đã duyệt', 'Đang thực hiện', "
                                   "'Tạm giữ', 'Đã giao đủ', 'Hoàn tất'. null = mọi trạng thái.",
                },
                "customer": {
                    "type": ["string", "null"],
                    "description": "Mã, tên, tên viết tắt hoặc MST của khách. null = mọi khách.",
                },
                "limit": {"type": ["integer", "null"], "description": f"Số đơn tối đa (mặc định 10, tối đa {MAX_LIMIT})."},
            },
            "required": ["status", "customer", "limit"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_order",
        "description": (
            "Chi tiết một đơn hàng theo số đơn (vd DH-2611-00119): từng dòng hàng với lượng đã lên lệnh / đã giao / "
            "đã xuất HĐ, tiến độ, thời hạn xử lý, yêu cầu duyệt."
        ),
        "strict": True,
        "eager_input_streaming": True,
        "input_schema": {
            "type": "object",
            "properties": {"order_no": {"type": "string", "description": "Số đơn hàng"}},
            "required": ["order_no"],
            "additionalProperties": False,
        },
    },
    {
        "name": "get_customer_credit",
        "description": (
            "Hồ sơ công nợ một khách: hạn mức, dư nợ dự kiến (4.3), hạn mức còn lại, hóa đơn quá hạn, khóa bán. "
            "Dùng khi hỏi khách còn được mua bao nhiêu, nợ quá hạn, có bị khóa bán không."
        ),
        "strict": True,
        "eager_input_streaming": True,
        "input_schema": {
            "type": "object",
            "properties": {"customer": {"type": "string", "description": "Mã, tên, tên viết tắt hoặc MST của khách"}},
            "required": ["customer"],
            "additionalProperties": False,
        },
    },
    {
        "name": "list_pending_approvals",
        "description": (
            "Các yêu cầu duyệt đang chờ (báo giá, đơn hàng, lệnh xuất kho): lý do cần duyệt, cấp duyệt, người lập, "
            "và người dùng hiện tại có duyệt được không."
        ),
        "strict": True,
        "eager_input_streaming": True,
        "input_schema": {"type": "object", "properties": {}, "required": [], "additionalProperties": False},
    },
    {
        "name": "get_pipeline",
        "description": (
            "Pipeline đơn hàng (SCR-14): số đơn, số lít, giá trị theo trạng thái; đơn quá thời hạn xử lý; thời gian "
            "trung bình mỗi bước. Chỉ TP kinh doanh và Giám đốc xem được."
        ),
        "strict": True,
        "eager_input_streaming": True,
        "input_schema": {"type": "object", "properties": {}, "required": [], "additionalProperties": False},
    },
    {
        "name": "read_web_article",
        "description": (
            "Đọc một bài viết trên website công ty (chỉ các tên miền được phép, vd vuongquocdau.com): tiêu đề, mô tả, "
            "ảnh đại diện, nội dung chữ. Dùng trước khi soạn bài đăng fanpage từ URL người dùng đưa."
        ),
        "strict": True,
        "eager_input_streaming": True,
        "input_schema": {
            "type": "object",
            "properties": {"url": {"type": "string", "description": "URL đầy đủ của bài viết"}},
            "required": ["url"],
            "additionalProperties": False,
        },
    },
    {
        "name": "draft_fanpage_post",
        "description": (
            "Lưu bản nháp bài đăng fanpage Facebook gồm nội dung (caption) và link bài viết. CHƯA đăng. Trả về số "
            "nháp FB-... để người dùng xem trước. Người dùng muốn sửa nội dung thì soạn bản nháp mới."
        ),
        "strict": True,
        "eager_input_streaming": True,
        "input_schema": {
            "type": "object",
            "properties": {
                "url": {"type": "string", "description": "URL bài viết, đính kèm làm link preview"},
                "message": {"type": "string", "description": "Nội dung bài đăng hoàn chỉnh (tiếng Việt)"},
            },
            "required": ["url", "message"],
            "additionalProperties": False,
        },
    },
    {
        "name": "publish_fanpage_post",
        "description": (
            "Đăng THẬT một bản nháp lên fanpage Facebook (công khai). Chỉ gọi khi người dùng đã xem bản nháp và trả "
            "lời đồng ý đăng ở tin nhắn sau đó. Không bao giờ gọi chung lượt với draft_fanpage_post."
        ),
        "strict": True,
        "eager_input_streaming": True,
        "input_schema": {
            "type": "object",
            "properties": {"draft_no": {"type": "string", "description": "Số bản nháp, vd FB-2612-00001"}},
            "required": ["draft_no"],
            "additionalProperties": False,
        },
    },
]

TOOL_LABELS = {
    "search_orders": "Đang tìm đơn hàng",
    "get_order": "Đang xem chi tiết đơn hàng",
    "get_customer_credit": "Đang tra công nợ khách",
    "list_pending_approvals": "Đang xem hộp duyệt",
    "get_pipeline": "Đang tổng hợp pipeline",
    "read_web_article": "Đang đọc bài viết",
    "draft_fanpage_post": "Đang soạn bản nháp fanpage",
    "publish_fanpage_post": "Đang đăng bài lên fanpage",
}


class ToolError(Exception):
    """Lỗi trả về cho Claude dưới dạng tool_result is_error (không phải lỗi hệ thống)."""


# ---------------- Kiểm tra input ----------------
_TYPES = {"string": str, "integer": int, "null": type(None)}


def validate(name: str, args) -> dict:
    """Kiểm tra input theo input_schema của tool. Với eager_input_streaming server không kiểm tra hộ,
    và parser của SDK có thể trả object bị cắt cụt – nên luôn kiểm tra trước khi chạy."""
    tool = next((t for t in TOOLS if t["name"] == name), None)
    if tool is None:
        raise ToolError(f"Không có tool '{name}'")
    if not isinstance(args, dict):
        raise ToolError("Input phải là object JSON")
    schema = tool["input_schema"]
    extra = set(args) - set(schema["properties"])
    missing = set(schema["required"]) - set(args)
    if extra or missing:
        raise ToolError(f"Input sai trường: thiếu {sorted(missing)}, thừa {sorted(extra)}")
    for key, spec in schema["properties"].items():
        allowed = spec["type"] if isinstance(spec["type"], list) else [spec["type"]]
        value = args.get(key)
        if isinstance(value, bool) or not isinstance(value, tuple(_TYPES[t] for t in allowed)):
            raise ToolError(f"Trường '{key}' phải có kiểu {allowed}")
    return args


# ---------------- Tiện ích ----------------
def _iso(v):
    return v.isoformat() if isinstance(v, (datetime, date)) else v


def _customer_visible(user: User, c: Customer) -> bool:
    return user.role != "NVKD" or c.sales_rep_id == user.id


def _find_customer(user: User, text: str) -> Customer:
    text = (text or "").strip()
    if not text:
        raise ToolError("Chưa nêu khách hàng")
    like = f"%{text}%"
    q = (select(Customer)
         .where(or_(Customer.id == text, Customer.code.ilike(like), Customer.short.ilike(like),
                    Customer.name.ilike(like), Customer.tax_code.ilike(like)))
         .order_by(Customer.code))
    found = [c for c in db.session.scalars(q) if _customer_visible(user, c)]
    if not found:
        raise ToolError(f"Không tìm thấy khách '{text}' trong phạm vi bạn được xem")
    if len(found) > 1:
        exact = [c for c in found if text.lower() in (c.code.lower(), (c.short or "").lower())]
        if len(exact) == 1:
            return exact[0]
        names = ", ".join(f"{c.code} ({c.short})" for c in found[:8])
        raise ToolError(f"Có {len(found)} khách khớp '{text}': {names}. Hỏi lại người dùng muốn khách nào.")
    return found[0]


def _order_brief(o: Order) -> dict:
    p = o.progress
    return {
        "no": o.no, "customer": o.customer.short if o.customer else o.customer_id, "status": o.status,
        "date": _iso(o.date), "delivery_date": _iso(o.delivery_date),
        "liters": sales_rules.doc_liters(o.lines), "amount_vnd": sales_rules.doc_amount(o.lines),
        "progress": {"delivery": p["delivery"], "invoice": p["invoice"], "payment": p["payment"]},
    }


def _scoped_orders(user: User):
    q = select(Order)
    if user.role == "NVKD":
        q = q.where(or_(Order.sales_rep_id == user.id, Order.created_by == user.id))
    return q


# ---------------- Tool ----------------
def search_orders(user: User, status: str | None, customer: str | None, limit: int | None) -> dict:
    limit = max(1, min(limit or 10, MAX_LIMIT))
    q = _scoped_orders(user)
    if status:
        q = q.where(Order.status == status)
    if customer:
        q = q.where(Order.customer_id == _find_customer(user, customer).id)
    q = q.order_by(Order.date.desc())
    total = len(db.session.scalars(q).all())
    orders = db.session.scalars(q.limit(limit)).all()
    return {"total": total, "shown": len(orders), "orders": [_order_brief(o) for o in orders]}


def get_order(user: User, order_no: str) -> dict:
    o = db.session.scalars(_scoped_orders(user).where(Order.no == order_no.strip())).first()
    if o is None:
        raise ToolError(f"Không tìm thấy đơn '{order_no}' trong phạm vi bạn được xem")
    ap = db.session.get(ApprovalRequest, o.approval_id) if o.approval_id else None
    return {
        **_order_brief(o),
        "progress": o.progress,
        "receive_mode": o.receive_mode, "billing_basis": o.billing_basis,
        "lines": [{"product_id": l.product_id, "qty": l.qty, "price_vnd_per_liter": l.price,
                   "released": l.released_qty, "delivered": l.delivered_qty, "invoiced": l.invoiced_qty}
                  for l in o.lines],
        "sla": {k: _iso(v) for k, v in o.sla.items()} if o.sla else None,
        "approval": {"status": ap.status, "current_level": ap.current_level,
                     "reasons": [v["label"] for v in ap.violations or []]} if ap else None,
    }


def get_customer_credit(user: User, customer: str) -> dict:
    if user.role not in DEBT_VIEWERS:
        raise ToolError("Vai trò của bạn không được xem công nợ khách")
    c = _find_customer(user, customer)
    ex = finance_rules.exposure(c)
    overdue = finance_rules.overdue_invoices(c.id)
    return {
        "customer": {"code": c.code, "name": c.name, "short": c.short, "prepaid": c.prepaid,
                     "payment_term_days": c.payment_term_days},
        "credit_limit_vnd": ex["limit"], "projected_debt_vnd": ex["projected"], "available_vnd": ex["available"],
        "over_limit_vnd": ex["over"], "breakdown_vnd": {k: ex[k] for k in (
            "receivable", "delivered_not_invoiced", "approved_undelivered", "pending", "prepaid")},
        "overdue_invoices": [{"number": i.number, "due_date": _iso(i.due_date), "balance_vnd": finance_rules.inv_balance(i),
                              "overdue_days": finance_rules.overdue_days(i)} for i in overdue],
        "sales_lock": c.sales_lock_reason,
    }


def list_pending_approvals(user: User) -> dict:
    q = select(ApprovalRequest).where(ApprovalRequest.status == "Chờ duyệt").order_by(ApprovalRequest.requested_at)
    items = []
    for ap in db.session.scalars(q):
        c = db.session.get(Customer, ap.customer_id)
        if c is not None and not _customer_visible(user, c):
            continue
        items.append({
            "doc_type": ap.doc_type, "doc_no": ap.doc_no, "customer": c.short if c else ap.customer_id,
            "requested_by": ap.requested_by, "requested_at": _iso(ap.requested_at),
            "current_level": ap.current_level, "final_level": ap.final_level,
            "reasons": [f"{v['label']}: {v.get('detail', '')}" for v in ap.violations or []],
            "you_can_approve": sales_rules.can_approve(user.role, user.id, ap),
        })
    return {"total": len(items), "approvals": items}


def get_pipeline(user: User) -> dict:
    if user.role not in ("TPKD", "GD"):
        raise ToolError("Chỉ TP kinh doanh và Giám đốc xem được pipeline")
    from app.modules.sales.services.views import pipeline

    p = pipeline()
    return {"by_status": p["by_status"], "steps": p["steps"],
            "overdue_orders": [_order_brief(o) for o in p["overdue"]]}


def read_web_article(user: User, url: str) -> dict:
    fanpage.ensure_role(user)
    return fanpage.read_article(url)


_RUNNERS = {
    "search_orders": search_orders,
    "get_order": get_order,
    "get_customer_credit": get_customer_credit,
    "list_pending_approvals": list_pending_approvals,
    "get_pipeline": get_pipeline,
    "read_web_article": read_web_article,
}

# Tool cần biết lượt chat hiện tại (turn_id): bản nháp tạo ở lượt nào thì không được đăng trong chính lượt đó.
_TURN_RUNNERS = {
    "draft_fanpage_post": fanpage.draft_post,
    "publish_fanpage_post": fanpage.publish_post,
}


def run_tool(user: User, name: str, args, turn_id: str = "") -> tuple[str, bool]:
    """Chạy tool, trả (nội dung tool_result dạng JSON, is_error). `turn_id` là mã của một lần gọi /chat."""
    try:
        args = validate(name, args)
        if name in _TURN_RUNNERS:
            result = _TURN_RUNNERS[name](user, **args, turn_id=turn_id or "no-turn")
        else:
            result = _RUNNERS[name](user, **args)
        return json.dumps(result, ensure_ascii=False, default=_iso), False
    except (ToolError, fanpage.FanpageError) as exc:
        return str(exc), True
