"""Schema nhân sự: người dùng, tài xế."""

from marshmallow import fields

from app.core.schemas import CamelSchema, ExpirySchema, IssueSchema
from app.modules.hrm.models import ROLE_LABEL


class UserSchema(CamelSchema):
    id = fields.String()
    name = fields.String()
    role = fields.String(metadata={"enum": list(ROLE_LABEL)})
    role_label = fields.Function(lambda u: ROLE_LABEL.get(u.role, u.role))
    title = fields.String()
    phone = fields.String(allow_none=True)
    warehouse_id = fields.String(allow_none=True)


class DriverSchema(CamelSchema):
    id = fields.String()
    user_id = fields.String()
    code = fields.String()
    name = fields.String()
    phone = fields.String()
    on_shift = fields.Boolean()
    certs = fields.List(fields.Nested(ExpirySchema))
    issues = fields.List(fields.Nested(IssueSchema), metadata={"description": "LX-R4: chứng chỉ hết hạn, ngoài ca"})


class DriverRefSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    name = fields.String()
    phone = fields.String()
