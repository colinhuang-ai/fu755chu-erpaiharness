"""Kiểu cột và mixin dùng chung cho mọi model."""

import uuid
from datetime import datetime, timezone

from sqlalchemy import DateTime, Integer, JSON, String, select
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import Mapped, declared_attr, mapped_column
from sqlalchemy.types import TypeDecorator

from app.core.clock import VN_TZ
from app.extensions import db


# JSONB trên Postgres, JSON thường trên SQLite (test)
JsonType = JSON().with_variant(JSONB(), "postgresql")


class TZDateTime(TypeDecorator):
    """Luôn trả về datetime có múi giờ (+07:00), kể cả trên SQLite."""

    impl = DateTime(timezone=True)
    cache_ok = True

    def process_bind_param(self, value, dialect):
        if value is None:
            return None
        if isinstance(value, str):
            value = datetime.fromisoformat(value)
        if value.tzinfo is None:
            value = value.replace(tzinfo=VN_TZ)
        if dialect.name == "sqlite":
            return value.astimezone(timezone.utc).replace(tzinfo=None)
        return value

    def process_result_value(self, value, dialect):
        if value is None:
            return None
        if value.tzinfo is None:
            value = value.replace(tzinfo=timezone.utc)
        return value.astimezone(VN_TZ)


def new_id(prefix: str) -> str:
    return f"{prefix}-{uuid.uuid4().hex[:12]}"


def id_column() -> Mapped[str]:
    return mapped_column(String(40), primary_key=True)


class HistoryMixin:
    """Chứng từ có nhật ký chuyển trạng thái (NK-R1) và khóa lạc quan (NK-R3)."""

    __doc_type__: str = ""
    version: Mapped[int] = mapped_column(Integer, nullable=False, default=1)

    @declared_attr.directive
    def __mapper_args__(cls):
        # Hai người cùng sửa: người lưu sau nhận StaleDataError → 409 (NK-R3)
        return {"version_id_col": cls.__table__.c.version}

    @property
    def history(self):
        from app.core.models import StatusHistory

        return db.session.scalars(
            select(StatusHistory)
            .where(StatusHistory.doc_type == self.__doc_type__, StatusHistory.doc_id == self.id)
            .order_by(StatusHistory.id)
        ).all()

    def last_change(self, to: str | None = None):
        from app.core.models import StatusHistory

        q = select(StatusHistory.at).where(
            StatusHistory.doc_type == self.__doc_type__, StatusHistory.doc_id == self.id
        )
        if to:
            q = q.where(StatusHistory.to_status == to)
        return db.session.scalars(q.order_by(StatusHistory.id.desc()).limit(1)).first()
