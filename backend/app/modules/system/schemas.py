"""Schema dùng chung: người dùng hiện tại, thông báo, đồng hồ nghiệp vụ."""

from marshmallow import fields, validate

from app.core.schemas import CamelSchema, VNDateTime
from app.modules.hrm.schemas import DriverSchema, UserSchema


class MeSchema(CamelSchema):
    user = fields.Nested(UserSchema)
    driver = fields.Nested(DriverSchema, allow_none=True)
    now = fields.DateTime(metadata={"description": "Giờ nghiệp vụ hiện tại (có thể là đồng hồ giả lập)"})


class NotificationSchema(CamelSchema):
    id = fields.String()
    at = fields.DateTime()
    to = fields.List(fields.String())
    title = fields.String()
    body = fields.String()
    link = fields.String(allow_none=True)
    kind = fields.String(metadata={"enum": ["info", "warn", "danger", "success"]})
    read = fields.Boolean()


class NotificationQuerySchema(CamelSchema):
    unread = fields.Boolean(load_default=False)
    limit = fields.Integer(load_default=100, validate=validate.Range(min=1, max=500))


class ClockSchema(CamelSchema):
    now = fields.DateTime()
    simulated = fields.Boolean()


class ClockInputSchema(CamelSchema):
    set = VNDateTime(load_default=None, metadata={"description": "Đặt đồng hồ đến thời điểm này"})
    advance_minutes = fields.Integer(load_default=None, metadata={"description": "Tua tới N phút"})
    sim_start = fields.Boolean(load_default=False, metadata={"description": "Về mốc demo 26/11/2026 09:20"})
    reset = fields.Boolean(load_default=False, metadata={"description": "Về giờ thật"})


class TickResultSchema(CamelSchema):
    messages = fields.List(fields.String())
