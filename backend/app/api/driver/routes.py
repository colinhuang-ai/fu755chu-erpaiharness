"""API cho app lái xe (PWA mobile)."""

from flask import jsonify

from . import bp


@bp.get("/ping")
def ping():
    return jsonify(app="driver", status="ok")
