from flask import Flask, jsonify
from sqlalchemy.orm.exc import StaleDataError
from werkzeug.exceptions import HTTPException

from app.extensions import db


class ApiError(Exception):
    """Lỗi trả về client dạng {"error": {"code", "message", "details"}}."""

    def __init__(self, message: str, status: int = 400, code: str = "bad_request",
                 details: list | dict | None = None, commit: bool = False):
        super().__init__(message)
        self.message = message
        self.status = status
        self.code = code
        self.details = details
        # commit=True: vẫn lưu thay đổi đã làm trước khi chặn (vd LXK chuyển Tạm giữ rồi mới báo lỗi)
        self.commit = commit


class NotFound(ApiError):
    def __init__(self, what: str):
        super().__init__(f"Không tìm thấy {what}", status=404, code="not_found")


class Forbidden(ApiError):
    def __init__(self, message: str = "Không có quyền thực hiện thao tác này"):
        super().__init__(message, status=403, code="forbidden")


def _body(code: str, message: str, details=None):
    err = {"code": code, "message": message}
    if details:
        err["details"] = details
    return {"error": err}


def register_error_handlers(app: Flask) -> None:
    @app.errorhandler(ApiError)
    def handle_api_error(err: ApiError):
        if err.commit:
            db.session.commit()
        else:
            db.session.rollback()
        return jsonify(_body(err.code, err.message, err.details)), err.status

    @app.errorhandler(StaleDataError)
    def handle_stale(err):
        db.session.rollback()
        msg = "Dữ liệu đã bị người khác thay đổi, vui lòng tải lại (NK-R3)"
        return jsonify(_body("conflict", msg)), 409

    @app.errorhandler(HTTPException)
    def handle_http_error(err: HTTPException):
        db.session.rollback()
        code = (err.name or "error").lower().replace(" ", "_")
        details = None
        data = getattr(err, "data", None) or {}
        if isinstance(data, dict) and data.get("messages"):
            details = data["messages"]  # lỗi validate từ webargs/marshmallow (422)
        message = "Dữ liệu gửi lên không hợp lệ" if details else err.description
        return jsonify(_body(code, message, details)), err.code
