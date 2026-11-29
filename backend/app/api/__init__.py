from flask import Flask

from .backoffice import bp as backoffice_bp
from .driver import bp as driver_bp
from .dropship import bp as dropship_bp
from .health import bp as health_bp


def register_blueprints(app: Flask) -> None:
    app.register_blueprint(health_bp, url_prefix="/api")
    app.register_blueprint(backoffice_bp, url_prefix="/api/backoffice")
    app.register_blueprint(driver_bp, url_prefix="/api/driver")
    app.register_blueprint(dropship_bp, url_prefix="/api/dropship")
