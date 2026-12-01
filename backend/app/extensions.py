from flask_cors import CORS
from flask_migrate import Migrate
from flask_smorest import Api
from flask_sqlalchemy import SQLAlchemy
from sqlalchemy import MetaData
from sqlalchemy.orm import DeclarativeBase

# Quy ước đặt tên constraint để Alembic sinh migration ổn định
NAMING_CONVENTION = {
    "ix": "ix_%(column_0_label)s",
    "uq": "uq_%(table_name)s_%(column_0_name)s",
    "ck": "ck_%(table_name)s_%(constraint_name)s",
    "fk": "fk_%(table_name)s_%(column_0_name)s_%(referred_table_name)s",
    "pk": "pk_%(table_name)s",
}


class Base(DeclarativeBase):
    metadata = MetaData(naming_convention=NAMING_CONVENTION)


class ErpApi(Api):
    """flask-smorest: sinh OpenAPI 3 + Swagger UI; lỗi được mô tả theo ErrorSchema của dự án."""

    def __init__(self, *args, **kwargs):
        from .core.schemas import ErrorSchema

        self.ERROR_SCHEMA = ErrorSchema
        super().__init__(*args, **kwargs)


db = SQLAlchemy(model_class=Base)
migrate = Migrate()
cors = CORS()
api = ErpApi()
