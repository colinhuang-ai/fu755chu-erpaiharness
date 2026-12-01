"""API cho app dropship – chưa có đặc tả màn hình."""

from flask_smorest import Blueprint


bp = Blueprint("Dropship", __name__, description="Chưa có đặc tả – chỉ có endpoint kiểm tra")


@bp.get("/ping")
@bp.response(200, schema=None)
def ping():
    """Kiểm tra API dropship"""
    return {"app": "dropship", "status": "ok"}


blueprints = [(bp, "/api/dropship")]
