"""Snapshot ErpState: nạp seed.json rồi xuất lại phải ra đúng seed.json (cùng cấu trúc với prototype)."""

import json
from datetime import datetime

from app.modules.system.snapshot import dump_state
from app.seed import SEED_FILE
from conftest import BO


def _norm(v):
    """Chuẩn hóa để so: bỏ null, sắp danh sách có id theo id, thời gian ISO → datetime."""
    if isinstance(v, dict):
        return {k: _norm(x) for k, x in v.items() if x is not None}
    if isinstance(v, list):
        items = [_norm(x) for x in v]
        if items and all(isinstance(x, dict) and "id" in x for x in items):
            items.sort(key=lambda x: x["id"])
        return items
    if isinstance(v, str) and len(v) >= 19 and v[4] == "-" and v[10] == "T":
        try:
            return datetime.fromisoformat(v)
        except ValueError:
            return v
    return v


def test_snapshot_round_trips_seed(app):
    seed = json.loads(SEED_FILE.read_text(encoding="utf-8"))
    seed.pop("seedVersion", None)  # chỉ là nhãn của file export
    for n in seed["notifications"]:
        n.pop("read", None)  # cờ đã đọc tính theo người xem
    got = dump_state()
    for doc in got["quotes"] + got["orders"]:
        assert doc.pop("version") >= 1  # chống ghi đè khi sửa (NK-R3), seed không có
    assert set(got) == set(seed)
    for key in seed:
        assert _norm(got[key]) == _norm(seed[key]), key


def test_snapshot_endpoint(app, call):
    status, body = call("get", f"{BO}/snapshot", "u-khoa")
    assert status == 200
    assert body["version"] == 3 and len(body["orders"]) >= 20 and "now" in body
    assert call("get", f"{BO}/snapshot")[0] == 401


def test_reset_demo(app, call):
    assert call("post", f"{BO}/orders/o-123/cancel", "u-an", {"reason": "Khách đổi ý"})[0] == 200
    assert call("post", f"{BO}/system/reset-demo", "u-an")[0] == 204
    _, body = call("get", f"{BO}/snapshot", "u-an")
    assert next(o for o in body["orders"] if o["id"] == "o-123")["status"] == "Nháp"
    app.config["DEMO_RESET"] = False
    assert call("post", f"{BO}/system/reset-demo", "u-an")[0] == 403


def test_auto_dunning_toggle(app, call):
    assert call("post", f"{BO}/customers/c1/auto-dunning", "u-an", {"enabled": False})[0] == 403
    status, body = call("post", f"{BO}/customers/c1/auto-dunning", "u-khoa", {"enabled": False})
    assert status == 200 and body["autoDunning"] is False


def test_ask_sales_notifies(app, call):
    _, snap = call("get", f"{BO}/snapshot", "u-lan")
    txn = next(t for t in snap["bankTxns"] if t["status"] == "Chưa xác định")
    status, body = call("post", f"{BO}/bank-txns/{txn['id']}/ask-sales", "u-lan")
    assert status == 200 and body["note"] == "Đã hỏi NV KD xác định khách"
    _, snap = call("get", f"{BO}/snapshot", "u-an")
    assert snap["notifications"][0]["title"] == "KT công nợ cần xác định giao dịch"
