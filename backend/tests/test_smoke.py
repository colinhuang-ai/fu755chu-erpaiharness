import pytest

from app.extensions import db
from app.models import Role, User


def test_health(client):
    res = client.get("/api/health")
    assert res.status_code == 200
    assert res.get_json() == {"status": "ok", "db": "ok"}


@pytest.mark.parametrize("name", ["backoffice", "driver", "dropship"])
def test_ping_each_app(client, name):
    res = client.get(f"/api/{name}/ping")
    assert res.status_code == 200
    assert res.get_json()["app"] == name


def test_list_users(client):
    db.session.add(User(name="Nguyễn Văn A", role=Role.TAIXE, title="Lái xe"))
    db.session.commit()
    res = client.get("/api/backoffice/users")
    assert res.status_code == 200
    items = res.get_json()["items"]
    assert len(items) == 1 and items[0]["role"] == "TAIXE"


def test_404_json(client):
    res = client.get("/api/khong-ton-tai")
    assert res.status_code == 404
    assert res.get_json()["error"]["code"] == "not_found"
