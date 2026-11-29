from flask import Flask

from .config import Config
from .extensions import cors, db, migrate


def create_app(config_class: type[Config] = Config) -> Flask:
    app = Flask(__name__)
    app.config.from_object(config_class)

    db.init_app(app)
    migrate.init_app(app, db, compare_type=True)
    cors.init_app(app, resources={r"/api/*": {"origins": app.config["CORS_ORIGINS"]}})

    # Import models để Alembic nhìn thấy metadata
    from . import models  # noqa: F401

    from .api import register_blueprints
    from .common.errors import register_error_handlers

    register_blueprints(app)
    register_error_handlers(app)

    return app
