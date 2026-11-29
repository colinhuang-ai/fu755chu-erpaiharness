from flask import Blueprint

bp = Blueprint("backoffice", __name__)

from . import routes  # noqa: E402, F401
