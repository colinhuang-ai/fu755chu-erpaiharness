"""Nhật ký trạng thái, thông báo, đánh số chứng từ, cấu hình hệ thống."""

from datetime import datetime

from sqlalchemy import BigInteger, Integer, String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import JsonType, TZDateTime, id_column
from app.extensions import db


class StatusHistory(db.Model):
    """NK-R1: mọi lần chuyển trạng thái – ai, lúc nào, từ đâu sang đâu, lý do. Không xóa."""

    __tablename__ = "status_history"

    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    doc_type: Mapped[str] = mapped_column(String(20))
    doc_id: Mapped[str] = mapped_column(String(40))
    at: Mapped[datetime] = mapped_column(TZDateTime)
    actor_id: Mapped[str] = mapped_column(String(40))  # user id hoặc 'system'
    from_status: Mapped[str | None] = mapped_column(String(30))
    to_status: Mapped[str] = mapped_column(String(30))
    note: Mapped[str | None] = mapped_column(Text)

    __table_args__ = (db.Index("ix_status_history_doc", "doc_type", "doc_id"),)


class Notification(db.Model):
    __tablename__ = "notifications"

    id: Mapped[str] = id_column()
    at: Mapped[datetime] = mapped_column(TZDateTime, index=True)
    to: Mapped[list] = mapped_column(JsonType)  # mã vai trò hoặc user id
    title: Mapped[str] = mapped_column(String(255))
    body: Mapped[str] = mapped_column(Text, default="")
    link: Mapped[str | None] = mapped_column(String(255))
    kind: Mapped[str] = mapped_column(String(10), default="info")
    read_by: Mapped[list] = mapped_column(JsonType, default=list)


class DocSequence(db.Model):
    """Đánh số chứng từ tự động, không trùng, không tái sử dụng (mục 4.6)."""

    __tablename__ = "doc_sequences"

    key: Mapped[str] = mapped_column(String(40), primary_key=True)
    value: Mapped[int] = mapped_column(BigInteger, default=0)


class AppSetting(db.Model):
    __tablename__ = "app_settings"

    key: Mapped[str] = mapped_column(String(60), primary_key=True)
    value: Mapped[dict] = mapped_column(JsonType)
    note: Mapped[str | None] = mapped_column(Text)


__all__ = ["StatusHistory", "Notification", "DocSequence", "AppSetting", "id_column"]
