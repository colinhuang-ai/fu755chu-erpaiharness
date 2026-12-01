"""Bài đăng fanpage do trợ lý AI soạn và đăng (nhật ký: ai soạn, ai đăng, đăng gì, lúc nào)."""

from datetime import datetime

from sqlalchemy import String, Text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import TZDateTime, id_column
from app.extensions import db

FB_DRAFT, FB_PUBLISHED, FB_CANCELLED = "Nháp", "Đã đăng", "Đã hủy"


class FanpagePost(db.Model):
    """Một bài đăng fanpage. Trợ lý tạo bản nháp ở một lượt chat; chỉ được đăng ở lượt SAU, khi người dùng đã
    xem bản nháp và xác nhận (`turn_id` là mã lượt chat tạo bản nháp)."""

    __tablename__ = "fanpage_posts"

    id: Mapped[str] = id_column()
    no: Mapped[str] = mapped_column(String(30), unique=True)
    status: Mapped[str] = mapped_column(String(20), default=FB_DRAFT)
    source_url: Mapped[str] = mapped_column(String(1000))
    source_title: Mapped[str | None] = mapped_column(String(500))
    message: Mapped[str] = mapped_column(Text)
    turn_id: Mapped[str] = mapped_column(String(40))
    created_by: Mapped[str] = mapped_column(String(40))
    created_at: Mapped[datetime] = mapped_column(TZDateTime)
    published_by: Mapped[str | None] = mapped_column(String(40))
    published_at: Mapped[datetime | None] = mapped_column(TZDateTime)
    fb_post_id: Mapped[str | None] = mapped_column(String(100))
    last_error: Mapped[str | None] = mapped_column(Text)
