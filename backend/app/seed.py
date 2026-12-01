"""Nạp dữ liệu mẫu từ seed/seed.json – xuất từ prototype/shared/src/seed.ts (createSeed()).

Tạo lại seed.json khi prototype đổi seed: xem README, mục "Dữ liệu mẫu".
"""

import json
from pathlib import Path

from app.core.clock import aware
from app.core.models import AppSetting, DocSequence, Notification, StatusHistory
from app.extensions import db
from app.modules.finance.models import (
    BankTxn,
    CashReceipt,
    DunningLog,
    Invoice,
    InvoiceLine,
    JournalEntry,
    PaymentAllocation,
)
from app.modules.hrm.models import Driver, User
from app.modules.inventory.models import Product, Warehouse, WarehouseStock, WarehouseTank
from app.modules.logistics.models import DeliveryNote, LossReport, ReleaseLine, ReleaseOrder, Trip, Vehicle
from app.modules.sales.models import (
    ApprovalRequest,
    Contract,
    Customer,
    DeliveryLocation,
    Order,
    OrderLine,
    PricePeriod,
    Quote,
    QuoteLine,
)


SEED_FILE = Path(__file__).resolve().parent.parent / "seed" / "seed.json"


def dt(s):
    return aware(s) if s else None


def _history(doc_type: str, doc_id: str, entries: list[dict]) -> list[StatusHistory]:
    return [StatusHistory(doc_type=doc_type, doc_id=doc_id, at=dt(h["at"]), actor_id=h["by"],
                          from_status=h.get("from"), to_status=h["to"], note=h.get("note")) for h in entries or []]


def _priced(model, lines: list[dict], **fk):
    return [model(id=l["id"], position=i, product_id=l["productId"], qty=l["qty"], period_code=l["periodCode"],
                  base_price=l["basePrice"], discount=l["discount"], price=l["price"], **fk)
            for i, l in enumerate(lines)]


def clear_all() -> None:
    for table in reversed(db.metadata.sorted_tables):
        db.session.execute(table.delete())
    db.session.flush()


def load_docs(s: dict) -> None:
    """Nạp chứng từ (bán hàng, kho vận, tài chính, thông báo). Khóa nào thiếu thì bỏ qua – dùng lại cho seed của module."""
    add = db.session.add_all

    # ---- Bán hàng ----
    for q in s.get("quotes", []):
        add([Quote(id=q["id"], no=q["no"], customer_id=q["customerId"], prospect=q.get("prospect"),
                   sales_rep_id=q["salesRepId"], created_by=q["createdBy"], date=dt(q["date"]),
                   valid_until=dt(q["validUntil"]), receive_mode=q["receiveMode"], location_id=q.get("locationId"),
                   warehouse_id=q["warehouseId"], payment_term=q["paymentTerm"], status=q["status"],
                   sent_via=q.get("sentVia"), sent_at=dt(q.get("sentAt")), reject_reason=q.get("rejectReason"),
                   note=q.get("note"), lines=_priced(QuoteLine, q["lines"])), *_history("quote", q["id"], q["history"])])
    db.session.flush()
    quote_of = {oid: q["id"] for q in s.get("quotes", []) for oid in q.get("orderIds", [])}
    for o in s.get("orders", []):
        add([Order(id=o["id"], no=o["no"], customer_id=o["customerId"], quote_id=o.get("quoteId") or quote_of.get(o["id"]),
                   contract_id=o.get("contractId"), sales_rep_id=o["salesRepId"], created_by=o["createdBy"],
                   date=dt(o["date"]), delivery_date=dt(o["deliveryDate"]), delivery_window=o["deliveryWindow"],
                   receive_mode=o["receiveMode"], location_id=o.get("locationId"),
                   suggested_warehouse_id=o.get("suggestedWarehouseId"), payment_term=o["paymentTerm"],
                   pricing_basis=o["pricingBasis"], billing_basis=o["billingBasis"],
                   note_for_dispatch=o.get("noteForDispatch"), status=o["status"], prev_status=o.get("prevStatus"),
                   approval_id=o.get("approvalId"), approval_condition=o.get("approvalCondition"),
                   short_close_reason=o.get("shortCloseReason"), lines=_priced(OrderLine, o["lines"])),
             *_history("order", o["id"], o["history"])])
    add([ApprovalRequest(id=a["id"], doc_type=a["docType"], doc_id=a["docId"], doc_no=a["docNo"],
                         customer_id=a["customerId"], requested_by=a["requestedBy"], requested_at=dt(a["requestedAt"]),
                         violations=a["violations"], final_level=a["finalLevel"], current_level=a["currentLevel"],
                         status=a["status"], decisions=a["decisions"]) for a in s.get("approvals", [])])
    db.session.flush()

    # ---- Kho vận ----
    for t in s.get("trips", []):
        add([Trip(id=t["id"], no=t["no"], vehicle_id=t["vehicleId"], driver_id=t["driverId"],
                  assistant=t.get("assistant"), warehouse_id=t["warehouseId"], planned_out=dt(t["plannedOut"]),
                  status=t["status"], assigned_at=dt(t.get("assignedAt")), accepted_at=dt(t.get("acceptedAt")),
                  departed_at=dt(t.get("departedAt")), pos=t.get("pos")), *_history("trip", t["id"], t["history"])])
    db.session.flush()
    trip_of = {rid: t["id"] for t in s.get("trips", []) for rid in t["releaseIds"]}
    for r in s.get("releases", []):
        add([ReleaseOrder(
            id=r["id"], no=r["no"], order_id=r["orderId"], customer_id=r["customerId"], location_id=r.get("locationId"),
            warehouse_id=r["warehouseId"], planned_out=dt(r["plannedOut"]), trip_id=r.get("tripId") or trip_of.get(r["id"]),
            customer_vehicle=r.get("customerVehicle"), readings=r.get("readings"), valve_seal=r.get("valveSeal"),
            exported_at=dt(r.get("exportedAt")), export_period_code=r.get("exportPeriodCode"), status=r["status"],
            hold_reason=r.get("holdReason"), reject_reason=r.get("rejectReason"),
            lines=[ReleaseLine(id=l["id"], order_line_id=l["orderLineId"], product_id=l["productId"], qty=l["qty"],
                               tank_id=l.get("tankId"), compartments=l.get("compartments", [])) for l in r["lines"]],
        ), *_history("release", r["id"], r["history"])])
    db.session.flush()
    for g in s.get("deliveries", []):
        add([DeliveryNote(
            id=g["id"], no=g["no"], release_id=g["releaseId"], customer_id=g["customerId"], location_id=g.get("locationId"),
            status=g["status"], arrived_at=dt(g.get("arrivedAt")), finished_at=dt(g.get("finishedAt")), gps=g.get("gps"),
            seals=g.get("seals"), readings=g.get("readings"), receiver=g.get("receiver"), opinion=g.get("opinion"),
            complaint=g.get("complaint"), photos=g.get("photos"), device_signed_at=dt(g.get("deviceSignedAt")),
            server_received_at=dt(g.get("serverReceivedAt")), clock_skew_flag=g.get("clockSkewFlag"),
        ), *_history("delivery", g["id"], g["history"])])
    db.session.flush()
    for lr in s.get("lossReports", []):
        add([LossReport(id=lr["id"], no=lr["no"], kind=lr["kind"], delivery_id=lr["deliveryId"], release_id=lr["releaseId"],
                        opened_at=dt(lr["openedAt"]), reason=lr["reason"], export_l15=lr["exportL15"],
                        deliver_l15=lr["deliverL15"], norm_pct=lr["normPct"], status=lr["status"], cause=lr.get("cause"),
                        fault_user_id=lr.get("faultUserId"), conclusion=lr.get("conclusion"),
                        agreed_l15=lr.get("agreedL15")), *_history("loss", lr["id"], lr["history"])])

    # ---- Tài chính ----
    for i in s.get("invoices", []):
        add([Invoice(
            id=i["id"], template=i["template"], symbol=i["symbol"], number=i.get("number"), cqt_code=i.get("cqtCode"),
            customer_id=i["customerId"], order_id=i["orderId"], delivery_ids=i["deliveryIds"], date=dt(i["date"]),
            due_date=dt(i["dueDate"]), total=i["total"], paid=i["paid"], status=i["status"], error=i.get("error"),
            retries=i.get("retries"), adjusts_id=i.get("adjustsId"), created_at=dt(i["createdAt"]),
            lines=[InvoiceLine(product_id=l["productId"], qty=l["qty"], price_incl_vat=l["priceInclVat"],
                               unit_price=l["unitPrice"], amount=l["amount"], vat_rate=l["vatRate"], vat=l["vat"])
                   for l in i["lines"]],
        ), *_history("invoice", i["id"], i["history"])])
    db.session.flush()
    for t in s.get("bankTxns", []):
        add([BankTxn(id=t["id"], bank_ref=t["bankRef"], at=dt(t["at"]), amount=t["amount"], from_account=t["fromAccount"],
                     from_name=t["fromName"], content=t["content"], to_account=t["toAccount"], status=t["status"],
                     match_rule=t.get("matchRule"), customer_id=t.get("customerId"), overpay=t.get("overpay"),
                     confirmed_by=t.get("confirmedBy"), note=t.get("note"),
                     allocations=[PaymentAllocation(invoice_id=a["invoiceId"], amount=a["amount"])
                                  for a in t.get("allocations", [])])])
    for rc in s.get("receipts", []):
        add([CashReceipt(id=rc["id"], no=rc["no"], customer_id=rc["customerId"], amount=rc["amount"], at=dt(rc["at"]),
                         status=rc["status"], by_user=rc["by"],
                         allocations=[PaymentAllocation(invoice_id=a["invoiceId"], amount=a["amount"])
                                      for a in rc.get("allocations", [])])])
    add([DunningLog(id=d["id"], customer_id=d["customerId"], invoice_id=d.get("invoiceId"), at=dt(d["at"]),
                    by_user=d["by"], channel=d["channel"], result=d["result"], promise_date=dt(d.get("promiseDate")))
         for d in s.get("dunning", [])])
    add([JournalEntry(id=j["id"], at=dt(j["at"]), event=j["event"], doc_no=j["docNo"], debit=j["debit"],
                      credit=j["credit"], amount=j["amount"]) for j in s.get("journal", [])])
    add([Notification(id=n["id"], at=dt(n["at"]), to=n["to"], title=n["title"], body=n["body"], link=n.get("link"),
                      kind=n.get("kind") or "info", read_by=list(n["to"]) if n.get("read") else [])
         for n in s.get("notifications", [])])
    db.session.flush()


def load_seed(path: Path = SEED_FILE) -> dict:
    s = json.loads(Path(path).read_text(encoding="utf-8"))
    add = db.session.add_all

    # ---- Danh mục ----
    add([Warehouse(id=w["id"], code=w["code"], name=w["name"], region=w["region"], address=w["address"],
                   x=w["x"], y=w["y"]) for w in s["warehouses"]])
    add([Product(id=p["id"], code=p["code"], name=p["name"], short=p["short"], unit=p["unit"], group=p["group"],
                 vat_rate=p["vatRate"], bvmt_per_liter=p["bvmtPerLiter"], density15=p["density15"],
                 loss_norm_pct=p["lossNormPct"], color=p["color"]) for p in s["products"]])
    db.session.flush()
    for w in s["warehouses"]:
        add([WarehouseTank(id=t["id"], warehouse_id=w["id"], code=t["code"], product_id=t["productId"]) for t in w["tanks"]])
        pids = set(w["stockL15"]) | set(w["avgCost"])
        add([WarehouseStock(warehouse_id=w["id"], product_id=pid, stock_l15=w["stockL15"].get(pid, 0),
                            avg_cost=w["avgCost"].get(pid, 0)) for pid in pids])
    add([User(id=u["id"], name=u["name"], role=u["role"], title=u["title"], phone=u.get("phone"),
              warehouse_id=u.get("warehouseId")) for u in s["users"]])
    add([PricePeriod(id=p["id"], code=p["code"], effective_from=dt(p["effectiveFrom"]), base=p["base"])
         for p in s["pricePeriods"]])
    db.session.flush()
    for c in s["customers"]:
        lock = c.get("salesLock") or {}
        add([Customer(
            id=c["id"], code=c["code"], name=c["name"], short=c["short"], type=c["type"], tax_code=c["taxCode"],
            billing_address=c["billingAddress"], sales_rep_id=c["salesRepId"], credit_limit=c["creditLimit"],
            payment_term_days=c["paymentTermDays"], prepaid=c["prepaid"], sales_lock_by=lock.get("by"),
            sales_lock_at=dt(lock.get("at")), sales_lock_reason=lock.get("reason"), contract_id=c.get("contractId"),
            discount_source=c["discountPolicy"]["source"], discount_per_liter=c["discountPolicy"]["perLiter"],
            bank_accounts=c.get("bankAccounts", []), virtual_account=c.get("virtualAccount"),
            prepaid_balance=c.get("prepaidBalance", 0), pricing_basis=c["pricingBasis"],
            billing_basis=c["billingBasis"], auto_invoice=c.get("autoInvoice", False),
            is_prospect=bool(c.get("isProspect")), auto_dunning=c.get("autoDunning", True),
        )])
        add([DeliveryLocation(id=l["id"], customer_id=c["id"], name=l["name"], address=l["address"],
                              region=l["region"], receiver=l["receiver"], phone=l["phone"], x=l["x"], y=l["y"],
                              tank_note=l.get("tankNote")) for l in c["locations"]])
    db.session.flush()  # contracts → customers: không có relationship nên phải flush trước
    add([Contract(id=k["id"], code=k["code"], customer_id=k["customerId"], date_from=dt(k["from"]), date_to=dt(k["to"]),
                  committed_liters=k["committedLiters"], delivered_liters=k["deliveredLiters"], formula=k["formula"])
         for k in s["contracts"]])
    add([Vehicle(id=v["id"], plate=v["plate"], model=v["model"], compartments=v["compartments"], docs=v["docs"])
         for v in s["vehicles"]])
    add([Driver(id=d["id"], user_id=d["userId"], code=d["code"], name=d["name"], phone=d["phone"],
                on_shift=d["onShift"], certs=d["certs"]) for d in s["drivers"]])
    db.session.flush()

    load_docs(s)

    # ---- Hệ thống ----
    add([DocSequence(key=k, value=v) for k, v in s["seq"].items()])
    add([AppSetting(key="applied_period", value={"code": s["appliedPeriod"]}, note="Kỳ giá đã chạy xử lý GIA-R5")])
    db.session.flush()
    return {k: len(v) for k, v in s.items() if isinstance(v, list)}
