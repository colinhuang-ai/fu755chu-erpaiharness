from conftest import BO


def test_health(call):
    status, body = call("get", "/api/health")
    assert status == 200
    assert body == {"status": "ok", "db": "ok"}


def test_openapi_and_swagger_ui(call):
    status, spec = call("get", "/api/openapi.json")
    assert status == 200
    assert spec["openapi"].startswith("3.")
    assert "/api/backoffice/orders/{order_id}/submit" in spec["paths"]
    assert "/api/driver/deliveries/{delivery_id}/submit" in spec["paths"]
    # mọi operation có tag và mô tả
    for path, ops in spec["paths"].items():
        for method, op in ops.items():
            if method in ("get", "post", "patch", "put", "delete"):
                assert op.get("tags"), f"{method} {path} thiếu tag"
                assert op.get("summary"), f"{method} {path} thiếu summary"
    assert "UserHeader" in spec["components"]["securitySchemes"]
    status, _ = call("get", "/api/docs")
    assert status == 200


def test_auth_required_and_roles(call):
    assert call("get", f"{BO}/orders")[0] == 401
    assert call("get", f"{BO}/orders", "khong-co")[0] == 401
    status, body = call("get", f"{BO}/bank-txns", "u-an")
    assert status == 403 and body["error"]["code"] == "forbidden"


def test_nvkd_only_sees_own_customers(call):
    _, mine = call("get", f"{BO}/orders", "u-an")
    _, all_ = call("get", f"{BO}/orders", "u-khoa")
    assert 0 < mine["total"] < all_["total"]
    assert all(o["salesRepId"] == "u-an" or o["createdBy"] == "u-an" for o in mine["items"])


def test_validation_error_format(call):
    status, body = call("post", f"{BO}/quotes", "u-an", json={"customerId": "c1"})
    assert status == 422
    assert body["error"]["code"] == "unprocessable_entity"
    assert "json" in body["error"]["details"]


def test_order_list_has_progress_and_camelcase(call):
    _, body = call("get", f"{BO}/orders", "u-khoa", query={"status": "Đã giao đủ"})
    o = body["items"][0]
    assert {"deliveryDate", "billingBasis", "progress", "lines", "customer"} <= set(o)
    assert set(o["progress"]) >= {"delivery", "invoice", "payment"}
    assert {"releasedQty", "deliveredQty", "invoicedQty"} <= set(o["lines"][0])
