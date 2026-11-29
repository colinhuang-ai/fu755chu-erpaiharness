"""API cho app dropship."""

from flask import jsonify

from . import bp


@bp.get("/ping")
def ping():
    return jsonify(app="dropship", status="ok")
