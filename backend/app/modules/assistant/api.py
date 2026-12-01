"""API trợ lý AI cho back-office. Trình duyệt chỉ gọi backend; API key Claude chỉ nằm ở server."""

import json

from flask import Response, stream_with_context
from flask_smorest import Blueprint
from marshmallow import ValidationError, fields, validate, validates_schema

from app.core.auth import authenticated, current_user
from app.core.errors import ApiError
from app.core.schemas import CamelSchema
from app.modules.assistant import service

bp = Blueprint("BO – Trợ lý AI", __name__, description="Chat với Claude, tra dữ liệu ERP theo quyền người dùng")

MAX_MESSAGES = 40
MAX_CHARS = 8000


class ChatMessageSchema(CamelSchema):
    role = fields.String(required=True, validate=validate.OneOf(["user", "assistant"]))
    content = fields.String(required=True, validate=validate.Length(min=1, max=MAX_CHARS))


class ChatRequestSchema(CamelSchema):
    messages = fields.List(fields.Nested(ChatMessageSchema), required=True,
                           validate=validate.Length(min=1, max=MAX_MESSAGES),
                           metadata={"description": "Lịch sử hội thoại dạng text, phần tử cuối là câu hỏi mới (role=user)"})

    @validates_schema
    def check_order(self, data, **kwargs):
        roles = [m["role"] for m in data["messages"]]
        if roles[0] != "user" or roles[-1] != "user":
            raise ValidationError("Hội thoại phải bắt đầu và kết thúc bằng tin nhắn của user", "messages")
        if any(a == b for a, b in zip(roles, roles[1:])):
            raise ValidationError("user và assistant phải xen kẽ", "messages")


class AssistantStatusSchema(CamelSchema):
    enabled = fields.Boolean(metadata={"description": "Đã cấu hình ANTHROPIC_API_KEY"})
    model = fields.String()


@bp.get("/assistant/status")
@bp.response(200, AssistantStatusSchema)
@authenticated
def assistant_status():
    """Trạng thái trợ lý AI (đã bật chưa, model nào)"""
    return {"enabled": service.enabled(), "model": service.model()}


@bp.post("/assistant/chat")
@bp.arguments(ChatRequestSchema)
@bp.doc(responses={200: {
    "description": "Server-Sent Events. Mỗi dòng `data:` là JSON: "
                   "`{type:'text',text}` | `{type:'tool',name,label}` | `{type:'done',stopReason,usage}` | "
                   "`{type:'error',message}`",
    "content": {"text/event-stream": {"schema": {"type": "string"}}},
}})
@authenticated
def assistant_chat(args):
    """Hỏi trợ lý AI (Claude), trả lời dạng stream"""
    if not service.enabled():
        raise ApiError("Chưa cấu hình ANTHROPIC_API_KEY ở backend", status=503, code="assistant_disabled")
    user = current_user()

    def events():
        for ev in service.chat(user, args["messages"]):
            yield f"data: {json.dumps(ev, ensure_ascii=False)}\n\n"

    return Response(stream_with_context(events()), mimetype="text/event-stream",
                    headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"})


blueprints = [(bp, "/api/backoffice")]
