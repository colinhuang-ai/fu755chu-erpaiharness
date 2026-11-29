"""API cho app back-office (điều phối, kinh doanh, kế toán)."""

from flask import jsonify

from ...extensions import db
from ...models import User
from . import bp


@bp.get("/ping")
def ping():
    return jsonify(app="backoffice", status="ok")


@bp.get("/users")
def list_users():
    users = db.session.scalars(db.select(User).order_by(User.name)).all()
    return jsonify(items=[u.to_dict() for u in users])
