from marshmallow import Schema, fields, validate

from app.core.clock import aware


def camelcase(s: str) -> str:
    head, *tail = s.split("_")
    return head + "".join(p[:1].upper() + p[1:] for p in tail)


class CamelSchema(Schema):
    """Thuộc tính Python snake_case ↔ khóa JSON camelCase."""

    def on_bind_field(self, field_name, field_obj):
        field_obj.data_key = camelcase(field_obj.data_key or field_name)


class VNDateTime(fields.DateTime):
    """ISO 8601; thiếu múi giờ thì hiểu là giờ Việt Nam (+07:00)."""

    def _deserialize(self, value, attr, data, **kwargs):
        return aware(super()._deserialize(value, attr, data, **kwargs))


class ErrorDetailSchema(Schema):
    code = fields.String(metadata={"example": "action_blocked"})
    message = fields.String(metadata={"example": "Không lập được lệnh xuất kho"})
    details = fields.Raw(metadata={"description": "Danh sách lý do chặn hoặc lỗi validate từng trường"})


class ErrorSchema(Schema):
    error = fields.Nested(ErrorDetailSchema)


class HistorySchema(Schema):
    """Nhật ký chuyển trạng thái (NK-R1)."""

    at = fields.DateTime()
    by = fields.String(attribute="actor_id")
    from_ = fields.String(attribute="from_status", data_key="from", allow_none=True)
    to = fields.String(attribute="to_status")
    note = fields.String(allow_none=True)


class ReasonSchema(CamelSchema):
    reason = fields.String(required=True, validate=validate.Length(min=1))


class NoteSchema(CamelSchema):
    note = fields.String(load_default=None)


class IssueSchema(Schema):
    level = fields.String(metadata={"enum": ["block", "warn"]})
    text = fields.String()


class SlaSchema(CamelSchema):
    """Thời hạn xử lý (4.5)."""

    label = fields.String()
    holder = fields.String()
    due_at = fields.DateTime()
    overdue = fields.Boolean()
    escalated = fields.Boolean()
    minutes_left = fields.Integer()


class ListQuerySchema(CamelSchema):
    limit = fields.Integer(load_default=200, validate=validate.Range(min=1, max=1000))


_envelopes: dict[str, type] = {}


def envelope(item_schema: type[Schema], name: str) -> type[Schema]:
    """{items: [...], total: n} – tên schema cố định để Swagger dễ đọc."""
    if name not in _envelopes:
        _envelopes[name] = type(name, (Schema,), {
            "items": fields.List(fields.Nested(item_schema)),
            "total": fields.Integer(),
        })
    return _envelopes[name]


def wrap(items) -> dict:
    items = list(items)
    return {"items": items, "total": len(items)}


class ExpirySchema(Schema):
    name = fields.String()
    expires = fields.String(metadata={"format": "date-time"})
