"""Kiểm thử theo tiêu chí nghiệm thu SPEC-BH-10 mục 16, dùng các tình huống dựng sẵn trong seed."""

from app.core import clock
from app.extensions import db

from conftest import BO, DRV


def _order(call, oid, user="u-khoa"):
    status, body = call("get", f"{BO}/orders/{oid}", user)
    assert status == 200, body
    return body


# ---------------- Bước 2: đơn hàng & duyệt ----------------
def test_ac01_auto_approve_within_limit(call):
    status, body = call("post", f"{BO}/orders/o-123/submit", "u-an")
    assert status == 200, body
    assert body["check"]["auto"] is True
    assert body["order"]["status"] == "Đã duyệt"
    _, notes = call("get", "/api/notifications", "u-tam")
    assert any("DH-2611-00123" in n["body"] for n in notes["items"])
    # AC-16: nhật ký có người, trạng thái trước/sau, lý do
    last = body["order"]["history"][-1]
    assert last["by"] == "u-an" and last["from"] == "Nháp" and last["to"] == "Đã duyệt" and last["note"]


def test_ac02_credit_over_5pct_goes_to_tpkd(call):
    _, ap = call("get", f"{BO}/approvals/ap-120", "u-khoa")
    assert ap["finalLevel"] == "TPKD"
    assert [v["code"] for v in ap["violations"]] == ["CREDIT"]
    assert ap["canApprove"] is True
    assert ap["context"]["exposure"]["limit"] == 2_000_000_000
    status, body = call("post", f"{BO}/approvals/ap-120/approve", "u-khoa", json={"condition": "Giao tối đa 20.000 lít"})
    assert status == 200 and body["result"] == "approved"
    o = _order(call, "o-120")
    assert o["status"] == "Đã duyệt" and o["approvalCondition"] == "Giao tối đa 20.000 lít"


def test_ac03_one_request_two_reasons_final_gd(call):
    _, ap = call("get", f"{BO}/approvals/ap-119", "u-khoa")
    assert {v["code"] for v in ap["violations"]} == {"CREDIT", "OVERDUE"}
    assert ap["finalLevel"] == "GD"
    status, body = call("post", f"{BO}/approvals/ap-119/approve", "u-khoa", json={})
    assert body["result"] == "escalated" and body["approval"]["currentLevel"] == "GD"
    assert _order(call, "o-119")["status"] == "Chờ duyệt"
    status, body = call("post", f"{BO}/approvals/ap-119/approve", "u-hung", json={"note": "OK"})
    assert body["result"] == "approved"
    assert _order(call, "o-119")["status"] == "Đã duyệt"


def test_ac04_tpkd_self_created_goes_to_gd(call):
    status, o = call("post", f"{BO}/orders", "u-khoa", json={
        "customerId": "c1", "deliveryDate": "2026-11-27T08:00:00+07:00", "deliveryWindow": "08:00–11:00",
        "receiveMode": "Giao tận nơi", "locationId": "c1-l1", "suggestedWarehouseId": "w1",
        "lines": [{"productId": "p-ron95", "qty": 1000}],
    })
    assert status == 201, o
    assert o["lines"][0]["discount"] == 120  # GIA-R2: chiết khấu theo hợp đồng
    status, body = call("post", f"{BO}/orders/{o['id']}/submit", "u-khoa")
    assert body["order"]["status"] == "Chờ duyệt"
    assert body["check"]["finalLevel"] == "GD" and body["check"]["escalatedSelf"] is True
    ap_id = body["order"]["approvalId"]
    _, ap = call("get", f"{BO}/approvals/{ap_id}", "u-khoa")
    assert ap["currentLevel"] == "GD" and ap["canApprove"] is False
    status, err = call("post", f"{BO}/approvals/{ap_id}/approve", "u-khoa", json={})
    assert status == 409


def test_return_requires_reason(call):
    status, _ = call("post", f"{BO}/approvals/ap-120/return", "u-khoa", json={"reason": ""})
    assert status == 422
    status, _ = call("post", f"{BO}/approvals/ap-120/return", "u-khoa", json={"reason": "Giảm số lượng"})
    assert status == 200
    assert _order(call, "o-120")["status"] == "Bị trả lại"


def test_optimistic_lock_on_quote(call):
    status, q = call("post", f"{BO}/quotes", "u-an", json={
        "customerId": "c3", "receiveMode": "Giao tận nơi", "locationId": "c3-l1", "warehouseId": "w1",
        "lines": [{"productId": "p-do", "qty": 5000, "discount": 100}],
    })
    assert status == 201, q
    assert q["status"] == "Nháp" and q["lines"][0]["periodCode"] == "KG-2611-03"
    ok, q2 = call("patch", f"{BO}/quotes/{q['id']}", "u-an", json={"version": q["version"], "note": "A"})
    assert ok == 200
    status, err = call("patch", f"{BO}/quotes/{q['id']}", "u-an", json={"version": q["version"], "note": "B"})
    assert status == 409 and err["error"]["code"] == "conflict"


def test_quote_flow_to_order(call):
    _, q = call("post", f"{BO}/quotes", "u-an", json={
        "customerId": "c3", "receiveMode": "Giao tận nơi", "locationId": "c3-l1", "warehouseId": "w1",
        "lines": [{"productId": "p-do", "qty": 5000, "discount": 250}],
    })
    _, r = call("post", f"{BO}/quotes/{q['id']}/submit", "u-an")
    assert r["quote"]["status"] == "Chờ duyệt"  # CK 250 > mức NV 150 → TP KD
    assert call("post", f"{BO}/quotes/{q['id']}/send", "u-an", json={"via": "Zalo"})[0] == 409  # BG-R2
    _, aps = call("get", f"{BO}/approvals", "u-khoa", query={"actionable": "true"})
    ap = next(a for a in aps["items"] if a["docId"] == q["id"])
    call("post", f"{BO}/approvals/{ap['id']}/approve", "u-khoa", json={})
    assert call("post", f"{BO}/quotes/{q['id']}/send", "u-an", json={"via": "Zalo"})[1]["status"] == "Đã gửi"
    status, o = call("post", f"{BO}/quotes/{q['id']}/won", "u-an")
    assert status == 201 and o["quoteId"] == q["id"] and o["lines"][0]["price"] == q["lines"][0]["price"]
    # đã dùng hết số lượng báo giá
    assert call("post", f"{BO}/quotes/{q['id']}/won", "u-an")[0] == 409


# ---------------- Bước 3: lệnh xuất kho, gán chuyến ----------------
def test_ac07_stock_split_across_warehouses(call):
    o = _order(call, "o-121")
    line = o["lines"][0]["id"]
    status, err = call("post", f"{BO}/orders/o-121/releases", "u-tam", json={
        "warehouseId": "w1", "plannedOut": "2026-11-26T13:00:00+07:00", "lines": [{"orderLineId": line, "qty": 30000}]})
    assert status == 409 and any("LX-R1" in d for d in err["error"]["details"])
    s1, r1 = call("post", f"{BO}/orders/o-121/releases", "u-tam", json={
        "warehouseId": "w1", "plannedOut": "2026-11-26T13:00:00+07:00", "lines": [{"orderLineId": line, "qty": 18000}]})
    s2, r2 = call("post", f"{BO}/orders/o-121/releases", "u-tam", json={
        "warehouseId": "w2", "plannedOut": "2026-11-26T13:30:00+07:00", "lines": [{"orderLineId": line, "qty": 12000}]})
    assert s1 == 201 and s2 == 201, (r1, r2)
    assert r1["no"].startswith("LXK-KHO1-") and r2["no"].startswith("LXK-KHO2-")
    o = _order(call, "o-121")
    assert o["status"] == "Đang thực hiện" and o["lines"][0]["releasedQty"] == 30000
    # DH-R4: không vượt số lượng đặt × (1 + dung sai)
    status, err = call("post", f"{BO}/orders/o-121/releases", "u-tam", json={
        "warehouseId": "w2", "plannedOut": "2026-11-26T14:00:00+07:00", "lines": [{"orderLineId": line, "qty": 1000}]})
    assert status == 409 and any("DH-R4" in d for d in err["error"]["details"])


def _new_release(call, oid="o-121", qty=7500, wh="w1"):
    line = _order(call, oid)["lines"][0]["id"]
    status, r = call("post", f"{BO}/orders/{oid}/releases", "u-tam", json={
        "warehouseId": wh, "plannedOut": "2026-11-26T13:00:00+07:00", "lines": [{"orderLineId": line, "qty": qty}]})
    assert status == 201, r
    return r


def _free_vehicle_driver(call):
    _, vs = call("get", f"{BO}/vehicles", "u-tam")
    _, ds = call("get", f"{BO}/drivers", "u-tam")
    v = next(v for v in vs["items"] if not any(i["level"] == "block" for i in v["issues"]))
    d = next(d for d in ds["items"] if not any(i["level"] == "block" for i in d["issues"]))
    return v, d


def test_ac08_expired_driver_cert_blocks(call):
    r = _new_release(call)
    _, ds = call("get", f"{BO}/drivers", "u-tam")
    blocked = [d for d in ds["items"] if any(i["level"] == "block" and "hết hạn" in i["text"] for i in d["issues"])]
    assert blocked, "seed phải có tài xế hết hạn chứng chỉ"
    v, _ = _free_vehicle_driver(call)
    comps = {r["lines"][0]["id"]: [{"no": 1, "qty": 7000}, {"no": 2, "qty": 500}]}
    status, err = call("post", f"{BO}/trips", "u-tam", json={
        "releaseIds": [r["id"]], "vehicleId": v["id"], "driverId": blocked[0]["id"], "compartments": comps})
    assert status == 409 and any("hết hạn" in d for d in err["error"]["details"])


def test_ac09_compartment_capacity(call):
    r = _new_release(call)
    v, d = _free_vehicle_driver(call)
    cap1 = v["compartments"][0]["capacity"]
    comps = {r["lines"][0]["id"]: [{"no": 1, "qty": 7500}]}
    _, val = call("post", f"{BO}/trips/validate", "u-tam", json={
        "releaseIds": [r["id"]], "vehicleId": v["id"], "driverId": d["id"], "compartments": comps})
    if cap1 < 7500:
        assert any(f"Ngăn 1" in b and "vượt dung tích" in b for b in val["blocks"])
    _, sug = call("post", f"{BO}/trips/suggest-compartments", "u-tam", json={"vehicleId": v["id"], "releaseIds": [r["id"]]})
    suggested = sug["compartments"][r["lines"][0]["id"]]
    assert sum(c["qty"] for c in suggested) == 7500
    _, val = call("post", f"{BO}/trips/validate", "u-tam", json={
        "releaseIds": [r["id"]], "vehicleId": v["id"], "driverId": d["id"],
        "compartments": {r["lines"][0]["id"]: suggested}})
    assert not val["blocks"]


# ---------------- Luồng đầy đủ 6 bước ----------------
def test_full_flow_order_to_cash(call):
    # 2. đơn tự duyệt
    assert call("post", f"{BO}/orders/o-123/submit", "u-an")[1]["order"]["status"] == "Đã duyệt"
    # 3. lệnh xuất kho + gán chuyến
    r = _new_release(call, "o-123", 8000)
    v, d = _free_vehicle_driver(call)
    _, sug = call("post", f"{BO}/trips/suggest-compartments", "u-tam", json={"vehicleId": v["id"], "releaseIds": [r["id"]]})
    status, trip = call("post", f"{BO}/trips", "u-tam", json={
        "releaseIds": [r["id"]], "vehicleId": v["id"], "driverId": d["id"], "compartments": sug["compartments"]})
    assert status == 201, trip
    driver_user = d["userId"]
    _, mine = call("get", f"{DRV}/trips", driver_user)
    assert any(t["id"] == trip["id"] for t in mine["items"])
    assert call("post", f"{DRV}/trips/{trip['id']}/accept", "u-tx163" if driver_user != "u-tx163" else "u-tx160")[0] == 403
    assert call("post", f"{DRV}/trips/{trip['id']}/accept", driver_user)[0] == 200
    # xuất kho
    assert call("post", f"{BO}/releases/{r['id']}/start-export", "u-luc")[0] == 200
    comps = sug["compartments"][r["lines"][0]["id"]]
    readings = [{"no": c["no"], "productId": "p-do", "liters": c["qty"], "tempC": 25, "density15": 845,
                 "seal": f"NC{c['no']}"} for c in comps]
    status, err = call("post", f"{BO}/releases/{r['id']}/finish-export", "u-luc", json={"readings": readings})
    assert status == 409  # thiếu niêm chì van xả
    status, ex = call("post", f"{BO}/releases/{r['id']}/finish-export", "u-luc",
                      json={"readings": readings, "valveSeal": "NV1"})
    assert status == 200, ex
    assert ex["release"]["status"] == "Đã xuất kho" and ex["delivery"]["status"] == "Chờ giao"
    assert ex["release"]["readings"][0]["vcf"] < 1
    g = ex["delivery"]
    # 4. giao hàng
    assert call("post", f"{DRV}/trips/{trip['id']}/depart", driver_user)[0] == 200
    deliver = [{"no": c["no"], "productId": "p-do", "liters": c["qty"], "tempC": 25, "density15": 845} for c in comps]
    status, gd = call("post", f"{DRV}/deliveries/{g['id']}/submit", driver_user, json={
        "gps": {"distanceM": 40}, "seals": [{"no": c["no"], "actual": f"NC{c['no']}"} for c in comps],
        "readings": deliver, "receiver": {"name": "Anh Vinh", "title": "Thủ kho", "phone": "0909"}, "photos": ["a.jpg"]})
    assert status == 200, gd
    assert gd["status"] == "Đã xác nhận" and gd["release"]["status"] == "Đã giao"
    o = _order(call, "o-123")
    assert o["status"] == "Đã giao đủ" and o["progress"]["delivery"] == "Đã giao đủ"
    # 5. hóa đơn
    inv = o["invoices"][0]
    if inv["status"] == "Nháp":
        status, inv = call("post", f"{BO}/invoices/{inv['id']}/issue", "u-ha")
        assert status == 200, inv
    assert inv["status"] == "Đã gửi khách" and inv["number"]
    assert inv["total"] == inv["lines"][0]["amount"] + inv["lines"][0]["vat"]
    # 6. thu tiền – nội dung chứa số HĐ → tự khớp (AC-14)
    status, res = call("post", f"{BO}/bank-txns/import", "u-lan", json={"txns": [{
        "bankRef": "FT-TEST-1", "at": "2026-11-26T10:00:00+07:00", "amount": inv["total"],
        "fromAccount": "999", "content": f"TT HD {inv['number']}"}]})
    assert status == 201, res
    txn = next(x["txn"] for x in res["items"] if x["txn"]["bankRef"] == "FT-TEST-1")
    assert txn["status"] == "Đã hạch toán" and txn["matchRule"] == 1
    o = _order(call, "o-123")
    assert o["progress"]["payment"] == "Đã thu đủ" and o["status"] == "Hoàn tất"
    _, journal = call("get", f"{BO}/journal", "u-mai")
    events = {j["event"] for j in journal["items"]}
    assert {"LXK Đã xuất kho", "PGN Đã xác nhận", "Hóa đơn Đã cấp mã", "Thu chuyển khoản"} <= events


# ---------------- Bước 4: giao nhận ----------------
def _delivery_payload(call, gid, user, delta_l=0, **extra):
    _, g = call("get", f"{DRV}/deliveries/{gid}", user)
    rds = g["release"]["readings"]
    return {
        "seals": [{"no": x["no"], "actual": x["seal"]} for x in rds],
        "readings": [{"no": x["no"], "productId": x["productId"], "liters": x["liters"] + delta_l,
                      "tempC": x["tempC"], "density15": x["density15"]} for x in rds],
        "receiver": {"name": "Người nhận"}, "photos": ["p.jpg"], "gps": {"distanceM": 50}, **extra,
    }


def test_ac10_offline_then_sync(call):
    body = _delivery_payload(call, "g-448", "u-tx127", offline=True)
    status, g = call("post", f"{DRV}/deliveries/g-448/submit", "u-tx127", json=body)
    assert status == 200 and g["status"] == "Đã ký – chờ đồng bộ"
    _, tr = call("get", f"{BO}/tracking", "u-tam")
    assert any(x["id"] == "g-448" for x in tr["pendingSync"])
    device_now = (clock.now().replace(microsecond=0)).isoformat()
    status, g = call("post", f"{DRV}/deliveries/g-448/sync", "u-tx127", json={"deviceNow": device_now})
    assert g["status"] == "Đã xác nhận" and g["clockSkewFlag"] is False
    _, invs = call("get", f"{BO}/invoices", "u-ha", query={"customerId": "c3"})
    assert any("g-448" in i["deliveryIds"] for i in invs["items"])


def test_ac11_loss_over_norm_opens_report_but_invoices(call):
    body = _delivery_payload(call, "g-449", "u-tx127", delta_l=-60)
    status, g = call("post", f"{DRV}/deliveries/g-449/submit", "u-tx127", json=body)
    assert status == 200 and g["status"] == "Đã xác nhận", g
    _, lrs = call("get", f"{BO}/loss-reports", "u-tam", query={"kind": "Hao hụt", "status": "Mở"})
    lr = next(x for x in lrs["items"] if x["deliveryId"] == "g-449")
    assert lr["lossPct"] > lr["normPct"]
    _, invs = call("get", f"{BO}/invoices", "u-ha", query={"customerId": "c6"})
    assert any("g-449" in i["deliveryIds"] for i in invs["items"])
    # biên bản: xác định lỗi → đóng → bút toán
    assert call("post", f"{BO}/loss-reports/{lr['id']}/conclude", "u-luc",
                json={"cause": "Lỗi cá nhân", "conclusion": "Rò van"})[0] == 409  # thiếu người chịu lỗi
    status, lr2 = call("post", f"{BO}/loss-reports/{lr['id']}/conclude", "u-luc",
                       json={"cause": "Lỗi cá nhân", "faultUserId": "u-tx127", "conclusion": "Rò van xả"})
    assert status == 200 and lr2["status"] == "Đã xác định lỗi"
    status, lr3 = call("post", f"{BO}/loss-reports/{lr['id']}/close", "u-luc")
    assert lr3["status"] == "Đóng"


def test_ac12_complaint_blocks_invoice_until_resolved(call):
    body = _delivery_payload(call, "g-448", "u-tx127", opinion="Có khiếu nại",
                             complaint={"type": "Số lượng", "note": "Thiếu 40 lít theo barem"})
    status, g = call("post", f"{DRV}/deliveries/g-448/submit", "u-tx127", json=body)
    assert g["status"] == "Khách khiếu nại"
    _, invs = call("get", f"{BO}/invoices", "u-ha", query={"customerId": "c3"})
    assert not any("g-448" in i["deliveryIds"] for i in invs["items"])
    _, lrs = call("get", f"{BO}/loss-reports", "u-an", query={"kind": "Khiếu nại số lượng", "status": "Mở"})
    lr = next(x for x in lrs["items"] if x["deliveryId"] == "g-448")
    agreed = lr["deliverL15"] - 40
    status, res = call("post", f"{BO}/loss-reports/{lr['id']}/resolve-complaint", "u-an",
                       json={"agreedL15": agreed, "conclusion": "Đối chiếu ảnh đồng hồ"})
    assert status == 200 and res["delivery"]["status"] == "Đã xác nhận"
    _, invs = call("get", f"{BO}/invoices", "u-ha", query={"customerId": "c3"})
    inv = next(i for i in invs["items"] if "g-448" in i["deliveryIds"])
    assert inv["lines"][0]["qty"] == agreed


# ---------------- Bước 6: thu tiền ----------------
def test_ac14_ac15_bank_matching(call):
    status, res = call("post", f"{BO}/bank-txns/sync", "u-lan")
    assert status == 200
    by_ref = {x["txn"]["bankRef"]: x for x in res["items"]}
    t1 = by_ref["FT26330112233"]["txn"]  # TT HD 0001234 → tự khớp
    assert t1["status"] == "Đã hạch toán" and t1["matchRule"] == 1
    t2 = by_ref["FT26330145566"]["txn"]  # STK đã lưu, không ghi số HĐ → gợi ý FIFO
    assert t2["status"] == "Gợi ý" and t2["matchRule"] == 3 and t2["allocations"]
    status, conf = call("post", f"{BO}/bank-txns/{t2['id']}/confirm", "u-lan", json={
        "customerId": t2["customerId"], "allocations": [
            {"invoiceId": a["invoiceId"], "amount": a["amount"]} for a in t2["allocations"]]})
    assert status == 200 and conf["txn"]["status"] == "Đã hạch toán"
    # Sao Nam trả trước theo số đơn → LXK nhận tại kho được giải phóng (HM-R3, HM-R5)
    t3 = by_ref["FT26330178899"]
    assert t3["txn"]["status"] == "Đã hạch toán" and t3["released"]


def test_unallocate_requires_reason(call):
    call("post", f"{BO}/bank-txns/sync", "u-lan")
    _, lst = call("get", f"{BO}/bank-txns", "u-lan", query={"status": "Đã hạch toán"})
    t = lst["items"][0]
    assert call("post", f"{BO}/bank-txns/{t['id']}/unallocate", "u-lan", json={"reason": ""})[0] == 422
    status, t2 = call("post", f"{BO}/bank-txns/{t['id']}/unallocate", "u-lan", json={"reason": "Sai khách"})
    assert status == 200 and t2["status"] == "Chưa xác định" and t2["allocations"] == []


def test_cash_receipt_warns_over_limit(call):
    _, debt = call("get", f"{BO}/debts/c2", "u-bich")
    inv = debt["openInvoices"][0]
    status, res = call("post", f"{BO}/cash-receipts", "u-nga", json={
        "customerId": "c2", "amount": 30_000_000, "allocations": [{"invoiceId": inv["id"], "amount": 30_000_000}]})
    assert status == 201 and res["warnings"] and res["receipt"]["no"].startswith("PT-")


def test_sales_lock_holds_and_releases(call):
    r = _new_release(call, "o-121", 5000)
    assert r["status"] == "Mới"
    assert call("post", f"{BO}/customers/c6/sales-lock", "u-an", json={"lock": True, "reason": "x"})[0] == 403
    call("post", f"{BO}/customers/c6/sales-lock", "u-mai", json={"lock": True, "reason": "Đối chiếu công nợ"})
    _, r2 = call("get", f"{BO}/releases/{r['id']}", "u-tam")
    assert r2["status"] == "Tạm giữ – công nợ"
    call("post", f"{BO}/customers/c6/sales-lock", "u-mai", json={"lock": False})
    _, r3 = call("get", f"{BO}/releases/{r['id']}", "u-tam")
    assert r3["status"] == "Mới"


# ---------------- Đổi kỳ giá (AC-05, AC-06) ----------------
def test_ac05_ac06_price_period_change(call, app):
    # LXK-451 (CX-077, TX-0127) chờ nhận → nhận → bắt đầu xuất trước 15:00
    assert call("post", f"{DRV}/trips/t-77/accept", "u-tx127")[0] == 200
    _, r = call("get", f"{BO}/releases/r-451", "u-luc")
    assert call("post", f"{BO}/releases/r-451/start-export", "u-luc")[0] == 200
    clock.set_clock(clock.SIM_START.replace(hour=15, minute=5))
    db.session.commit()
    status, msgs = call("post", f"{BO}/system/tick", "u-mai")
    assert any("KG-2611-04" in m for m in msgs["messages"])
    _, quotes = call("get", f"{BO}/quotes", "u-khoa", query={"status": "Hết hiệu lực"})
    assert quotes["total"] >= 1
    readings = []
    for l in r["lines"]:
        for c in l["compartments"]:
            readings.append({"no": c["no"], "productId": l["productId"], "liters": c["qty"], "tempC": 28,
                             "density15": 745 if l["productId"] != "p-do" else 845, "seal": f"S{c['no']}"})
    status, ex = call("post", f"{BO}/releases/r-451/finish-export", "u-luc", json={"readings": readings, "valveSeal": "V"})
    assert status == 200, ex
    assert ex["release"]["exportPeriodCode"] == "KG-2611-04"
    o = _order(call, ex["release"]["orderId"])
    assert all(l["periodCode"] == "KG-2611-04" for l in o["lines"])


def test_pipeline_and_board(call):
    _, p = call("get", f"{BO}/pipeline", "u-hung")
    assert p["byStatus"] and len(p["steps"]) == 4
    _, b = call("get", f"{BO}/dispatch/board", "u-tam")
    assert any(o["no"] == "DH-2611-00121" for o in b["ordersToRelease"])
    _, q = call("get", f"{BO}/warehouse/queue", "u-luc")
    assert q["warehouse"]["id"] == "w1"
