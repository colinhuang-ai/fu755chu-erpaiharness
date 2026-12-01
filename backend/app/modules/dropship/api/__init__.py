"""API kênh Sales thị trường: app Sales (`/api/dropship`), link giới thiệu công khai, màn hình nội bộ (`/api/backoffice`)."""

from app.modules.dropship.api import app, internal, public

blueprints = [*public.blueprints, *app.blueprints, *internal.blueprints]
