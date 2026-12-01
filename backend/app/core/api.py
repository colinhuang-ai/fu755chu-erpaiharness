"""Tiện ích cho tầng API: commit, chống ghi đè (NK-R3)."""

from app.core.errors import ApiError
from app.extensions import db


def commit():
    db.session.commit()


def check_version(obj, version: int | None) -> None:
    """NK-R3: người lưu sau nhận thông báo dữ liệu đã đổi, không ghi đè im lặng."""
    if version is not None and obj.version != version:
        raise ApiError("Dữ liệu đã bị người khác thay đổi, vui lòng tải lại (NK-R3)", status=409, code="conflict",
                       details={"currentVersion": obj.version})
