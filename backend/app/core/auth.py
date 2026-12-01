"""Xác thực tạm thời bằng header `X-User-Id` + phân quyền theo vai trò (SPEC-BH-10 mục 14).

TODO: thay bằng đăng nhập thật (JWT / session). Chỉ cần sửa `current_user()`, các endpoint giữ nguyên.
"""

from functools import wraps

from flask import request

from app.core.errors import ApiError, Forbidden
from app.core.services import Actor
from app.extensions import db
from app.modules.hrm.models import EXTERNAL_ROLES, ROLE_LABEL, User


USER_HEADER = "X-User-Id"


def current_user() -> User:
    # Không cache vào flask.g: g có thể dùng chung giữa các request trong cùng app context (test).
    # session.get lấy từ identity map nên gọi nhiều lần không tốn thêm truy vấn.
    uid = request.headers.get(USER_HEADER)
    if not uid:
        raise ApiError(f"Thiếu header {USER_HEADER}", status=401, code="unauthorized")
    user = db.session.get(User, uid)
    if user is None:
        raise ApiError(f"Người dùng '{uid}' không tồn tại", status=401, code="unauthorized")
    # SPEC-BH-50 BM-R1: người ngoài công ty (Sales thị trường) chỉ vào cổng riêng /api/dropship
    if user.role in EXTERNAL_ROLES and request.path.startswith(("/api/backoffice", "/api/driver")):
        raise Forbidden("Cổng nội bộ – Sales thị trường dùng app riêng")
    return user


def actor() -> Actor:
    return Actor.of(current_user())


def require_roles(*roles: str):
    """Chặn 403 nếu vai trò không nằm trong danh sách; ghi quyền vào mô tả Swagger."""

    def deco(fn):
        @wraps(fn)
        def wrapper(*args, **kwargs):
            u = current_user()
            if roles and u.role not in roles:
                raise Forbidden(f"Thao tác chỉ dành cho: {', '.join(ROLE_LABEL[r] for r in roles)}")
            return fn(*args, **kwargs)

        doc = (fn.__doc__ or "").rstrip()
        who = ", ".join(f"{ROLE_LABEL[r]} ({r})" for r in roles) if roles else "mọi người dùng đã đăng nhập"
        wrapper.__doc__ = f"{doc}\n\n**Quyền:** {who}"
        return wrapper

    return deco


def authenticated(fn):
    return require_roles()(fn)


# Nhóm vai trò dùng lại (bảng mục 14)
SALES = ("NVKD", "TPKD")


APPROVERS = ("TPKD", "GD")


DEBT_VIEWERS = ("NVKD", "TPKD", "GD", "KTBH", "KTCN", "KTT")


INVOICE_ROLES = ("KTBH", "KTT")


CASH_ROLES = ("KTCN", "KTT")
