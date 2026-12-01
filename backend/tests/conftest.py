import pytest

from app import create_app
from app.config import TestConfig
from app.core import clock
from app.extensions import db
from app.seed import load_seed


@pytest.fixture
def app():
    """App + SQLite in-memory đã nạp seed của prototype, đồng hồ giả lập 26/11/2026 09:20."""
    app = create_app(TestConfig)
    with app.app_context():
        db.create_all()
        load_seed()
        clock.set_clock(clock.SIM_START)
        db.session.commit()
        yield app
        db.session.remove()
        db.drop_all()


class Caller:
    def __init__(self, client):
        self.client = client

    def __call__(self, method: str, url: str, user: str | None = None, json=None, query=None):
        headers = {"X-User-Id": user} if user else {}
        res = self.client.open(url, method=method.upper(), headers=headers, json=json, query_string=query)
        return res.status_code, res.get_json(silent=True)


@pytest.fixture
def call(app):
    return Caller(app.test_client())


BO = "/api/backoffice"
DRV = "/api/driver"
