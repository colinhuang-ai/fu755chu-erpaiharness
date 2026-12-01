from flask import Flask

from .config import Config
from .extensions import api as smorest_api
from .extensions import cors, db, migrate


def _render_migration_item(type_, obj, autogen_context):
    """Alembic: ghi TZDateTime thành sa.DateTime(timezone=True) để file migration không phụ thuộc code app."""
    from .core.db import TZDateTime

    if type_ == "type" and isinstance(obj, TZDateTime):
        return "sa.DateTime(timezone=True)"
    return False


def create_app(config_class: type[Config] = Config) -> Flask:
    app = Flask(__name__)
    app.config.from_object(config_class)
    app.json.ensure_ascii = False  # trả tiếng Việt nguyên dạng
    app.json.sort_keys = False

    db.init_app(app)
    migrate.init_app(app, db, compare_type=True, render_item=_render_migration_item)
    cors.init_app(app, resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}})
    smorest_api.init_app(app)

    from .cli import register_cli
    from .core.errors import register_error_handlers
    from .modules import load_models, register_blueprints

    load_models()  # để SQLAlchemy / Alembic nhìn thấy metadata
    register_blueprints(smorest_api)
    register_error_handlers(app)  # sau api.init_app để ghi đè handler mặc định của flask-smorest
    register_cli(app)

    return app
