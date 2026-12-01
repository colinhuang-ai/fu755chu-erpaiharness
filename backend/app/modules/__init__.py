"""Các module nghiệp vụ. Mỗi module là một package độc lập theo cùng khuôn:

    modules/<ten>/
      __init__.py     docstring mô tả phạm vi module
      models.py       bảng SQLAlchemy của module (chỉ import app.core – quan hệ chéo module bằng chuỗi)
      rules.py        quy tắc thuần (không đổi trạng thái)
      services/       nghiệp vụ đổi trạng thái (hoặc services.py nếu nhỏ)
      schemas.py      marshmallow: validate input, serialize output, sinh OpenAPI
      api.py | api/   blueprint mỏng; khai báo `blueprints = [(bp, url_prefix), ...]`

Thứ tự trong MODULES = thứ tự nhóm trong Swagger. Thêm module mới: tạo package rồi thêm tên vào đây.
"""

from importlib import import_module

from flask_smorest import Api

MODULES = ["system", "hrm", "inventory", "sales", "logistics", "finance", "dropship", "assistant"]


def _optional(name: str):
    try:
        return import_module(name)
    except ModuleNotFoundError as exc:
        if exc.name != name:  # lỗi import bên trong module -> báo thật
            raise
        return None


def load_models() -> None:
    """Import models của mọi module để SQLAlchemy / Alembic nhìn thấy metadata."""
    import_module("app.core.models")
    for m in MODULES:
        _optional(f"app.modules.{m}.models")


def register_blueprints(api: Api) -> None:
    # Import hết api (kéo theo schemas) TRƯỚC khi đăng ký: schema tham chiếu chéo module bằng chuỗi
    # (fields.Nested("TripSchema")) chỉ resolve được khi class đã nằm trong registry của marshmallow.
    apis = [_optional(f"app.modules.{m}.api") for m in MODULES]
    for mod in apis:
        for bp, prefix in getattr(mod, "blueprints", []):
            api.register_blueprint(bp, url_prefix=prefix)
