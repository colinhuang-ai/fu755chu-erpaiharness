"""API nhân sự cho back-office."""

from flask_smorest import Blueprint
from marshmallow import fields
from sqlalchemy import select

from app.core.auth import authenticated
from app.core.schemas import CamelSchema, envelope, wrap
from app.extensions import db
from app.modules.hrm.models import Driver, User
from app.modules.hrm.schemas import DriverSchema, UserSchema


bp = Blueprint("BO – Nhân sự", __name__, description="Người dùng, vai trò, tài xế và chứng chỉ")


class UserQuerySchema(CamelSchema):
    role = fields.String(load_default=None)


@bp.get("/users")
@bp.arguments(UserQuerySchema, location="query")
@bp.response(200, envelope(UserSchema, "UserList"))
@authenticated
def list_users(args):
    """Danh sách người dùng"""
    q = select(User).order_by(User.role, User.name)
    if args["role"]:
        q = q.where(User.role == args["role"])
    return wrap(db.session.scalars(q))


@bp.get("/drivers")
@bp.response(200, envelope(DriverSchema, "DriverList"))
@authenticated
def list_drivers():
    """Tài xế, chứng chỉ và cảnh báo (LX-R4)"""
    return wrap(db.session.scalars(select(Driver).order_by(Driver.code)))


blueprints = [(bp, "/api/backoffice")]
