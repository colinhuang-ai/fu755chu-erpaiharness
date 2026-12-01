"""Xuất toàn bộ dữ liệu theo đúng cấu trúc `ErpState` của prototype (prototype/shared/src/types.ts).

Là chiều ngược của `app.seed.load_seed`: nạp seed.json rồi `dump_state()` phải ra lại seed.json (xem
tests/test_snapshot.py). Back-office dùng snapshot này để hiển thị; mọi thao tác ghi vẫn đi qua endpoint nghiệp vụ.
"""

from collections import defaultdict
from datetime import datetime

from sqlalchemy import select

from app.core.clock import VN_TZ, aware
from app.core.models import AppSetting, DocSequence, Notification, StatusHistory
from app.extensions import db
from app.modules.finance.models import BankTxn, CashReceipt, DunningLog, Invoice, JournalEntry
from app.modules.hrm.models import Driver, User
from app.modules.inventory.models import Product, Warehouse
from app.modules.logistics.models import DeliveryNote, LossReport, ReleaseOrder, Trip, Vehicle
from app.modules.sales.models import ApprovalRequest, Contract, Customer, Order, PricePeriod, Quote

SEED_VERSION = 3  # prototype/shared/src/seed.ts


def _t(v: datetime | None) -> str | None:
    return aware(v).astimezone(VN_TZ).isoformat() if v else None


def _clean(d: dict) -> dict:
    """Bỏ khóa None – TS dùng trường tùy chọn (`x?:`), không dùng null."""
    return {k: v for k, v in d.items() if v is not None}


def _all(model, *order):
    return db.session.scalars(select(model).order_by(*order)).all()


def _histories() -> dict[tuple[str, str], list[dict]]:
    out: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for h in _all(StatusHistory, StatusHistory.id):
        out[(h.doc_type, h.doc_id)].append(_clean({"at": _t(h.at), "by": h.actor_id, "to": h.to_status,
                                                   "from": h.from_status, "note": h.note}))
    return out


def _priced(lines) -> list[dict]:
    # commission*, giveaway: chỉ có ở dòng kênh Sales thị trường (SPEC-BH-50 mục 6.1) – null thì bỏ
    return [_clean({"id": l.id, "productId": l.product_id, "qty": l.qty, "periodCode": l.period_code,
                    "basePrice": l.base_price, "discount": l.discount, "price": l.price,
                    "commissionRate": l.commission_rate, "giveaway": l.giveaway, "commissionUnit": l.commission_unit})
            for l in sorted(lines, key=lambda l: l.position)]


def _channel(d) -> dict:
    return {"channel": d.channel, "partnerId": d.partner_id, "internalOwnerId": d.internal_owner_id}


def dump_state(viewer: User | None = None) -> dict:
    """`viewer`: người xem, để tính cờ `read` của thông báo (đã đọc là theo từng người)."""
    hist = _histories()

    def h(doc_type, doc_id):
        return hist.get((doc_type, doc_id), [])

    warehouses = []
    for w in _all(Warehouse, Warehouse.id):
        warehouses.append({
            "id": w.id, "code": w.code, "name": w.name, "region": w.region, "address": w.address, "x": w.x, "y": w.y,
            "tanks": [{"id": t.id, "code": t.code, "productId": t.product_id} for t in sorted(w.tanks, key=lambda t: t.id)],
            "stockL15": {s.product_id: s.stock_l15 for s in w.stocks},
            "avgCost": {s.product_id: s.avg_cost for s in w.stocks},
        })

    customers = []
    for c in _all(Customer, Customer.id):
        lock = _clean({"by": c.sales_lock_by, "at": _t(c.sales_lock_at), "reason": c.sales_lock_reason})
        customers.append(_clean({
            "id": c.id, "code": c.code, "name": c.name, "short": c.short, "type": c.type, "taxCode": c.tax_code,
            "billingAddress": c.billing_address, "salesRepId": c.sales_rep_id, "creditLimit": c.credit_limit,
            "paymentTermDays": c.payment_term_days, "prepaid": c.prepaid,
            "salesLock": lock if c.sales_lock_reason else None, "contractId": c.contract_id,
            "discountPolicy": {"source": c.discount_source, "perLiter": c.discount_per_liter},
            "bankAccounts": c.bank_accounts or [], "virtualAccount": c.virtual_account,
            "prepaidBalance": c.prepaid_balance, "pricingBasis": c.pricing_basis, "billingBasis": c.billing_basis,
            "autoInvoice": c.auto_invoice, "isProspect": c.is_prospect or None, "autoDunning": c.auto_dunning,
            "locations": [_clean({"id": l.id, "name": l.name, "address": l.address, "region": l.region,
                                  "receiver": l.receiver, "phone": l.phone, "x": l.x, "y": l.y, "tankNote": l.tank_note})
                          for l in sorted(c.locations, key=lambda l: l.id)],
        }))

    orders = _all(Order, Order.date.desc(), Order.no.desc())
    order_ids_of_quote: dict[str, list[str]] = defaultdict(list)
    for o in orders:
        if o.quote_id:
            order_ids_of_quote[o.quote_id].append(o.id)

    releases = _all(ReleaseOrder, ReleaseOrder.planned_out.desc(), ReleaseOrder.no.desc())
    release_ids_of_trip: dict[str, list[str]] = defaultdict(list)
    for r in sorted(releases, key=lambda r: r.no):
        if r.trip_id:
            release_ids_of_trip[r.trip_id].append(r.id)

    def alloc(rows):
        return [{"invoiceId": a.invoice_id, "amount": a.amount} for a in rows]

    def is_read(n: Notification) -> bool | None:
        if viewer is None:
            return None
        return any(x in (n.read_by or []) for x in (viewer.id, viewer.role)) or None

    applied = db.session.get(AppSetting, "applied_period")

    return {
        "version": SEED_VERSION,
        "users": [_clean({"id": u.id, "name": u.name, "role": u.role, "title": u.title, "phone": u.phone,
                          "warehouseId": u.warehouse_id}) for u in _all(User, User.id)],
        "products": [{"id": p.id, "code": p.code, "name": p.name, "short": p.short, "unit": p.unit, "group": p.group,
                      "vatRate": p.vat_rate, "bvmtPerLiter": p.bvmt_per_liter, "density15": p.density15,
                      "lossNormPct": p.loss_norm_pct, "color": p.color} for p in _all(Product, Product.id)],
        "warehouses": warehouses,
        "pricePeriods": [{"id": p.id, "code": p.code, "effectiveFrom": _t(p.effective_from), "base": p.base}
                         for p in _all(PricePeriod, PricePeriod.effective_from)],
        "customers": customers,
        "contracts": [{"id": k.id, "code": k.code, "customerId": k.customer_id, "from": _t(k.date_from),
                       "to": _t(k.date_to), "committedLiters": k.committed_liters, "deliveredLiters": k.delivered_liters,
                       "formula": k.formula} for k in _all(Contract, Contract.id)],
        "vehicles": [{"id": v.id, "plate": v.plate, "model": v.model, "compartments": v.compartments, "docs": v.docs}
                     for v in _all(Vehicle, Vehicle.id)],
        "drivers": [{"id": d.id, "userId": d.user_id, "code": d.code, "name": d.name, "phone": d.phone,
                     "onShift": d.on_shift, "certs": d.certs} for d in _all(Driver, Driver.id)],
        "quotes": [_clean({
            "id": q.id, "no": q.no, "customerId": q.customer_id, "prospect": q.prospect, "salesRepId": q.sales_rep_id,
            "createdBy": q.created_by, "date": _t(q.date), "validUntil": _t(q.valid_until),
            "receiveMode": q.receive_mode, "locationId": q.location_id, "warehouseId": q.warehouse_id,
            "paymentTerm": q.payment_term, "lines": _priced(q.lines), "status": q.status, "sentVia": q.sent_via,
            "sentAt": _t(q.sent_at), "rejectReason": q.reject_reason, "note": q.note,
            "orderIds": order_ids_of_quote.get(q.id, []), "history": h("quote", q.id),
            "version": q.version, **_channel(q),
        }) for q in _all(Quote, Quote.date.desc(), Quote.no.desc())],
        "orders": [_clean({
            "id": o.id, "no": o.no, "customerId": o.customer_id, "quoteId": o.quote_id, "contractId": o.contract_id,
            "salesRepId": o.sales_rep_id, "createdBy": o.created_by, "date": _t(o.date),
            "deliveryDate": _t(o.delivery_date), "deliveryWindow": o.delivery_window, "receiveMode": o.receive_mode,
            "locationId": o.location_id, "suggestedWarehouseId": o.suggested_warehouse_id,
            "paymentTerm": o.payment_term, "pricingBasis": o.pricing_basis, "billingBasis": o.billing_basis,
            "noteForDispatch": o.note_for_dispatch, "lines": _priced(o.lines), "status": o.status,
            "prevStatus": o.prev_status, "approvalId": o.approval_id, "approvalCondition": o.approval_condition,
            "shortCloseReason": o.short_close_reason, "history": h("order", o.id),
            "version": o.version, **_channel(o),
        }) for o in orders],
        "approvals": [{"id": a.id, "docType": a.doc_type, "docId": a.doc_id, "docNo": a.doc_no,
                       "customerId": a.customer_id, "requestedBy": a.requested_by, "requestedAt": _t(a.requested_at),
                       "violations": a.violations, "finalLevel": a.final_level, "currentLevel": a.current_level,
                       "status": a.status, "decisions": a.decisions or []}
                      for a in _all(ApprovalRequest, ApprovalRequest.requested_at.desc())],
        "releases": [_clean({
            "id": r.id, "no": r.no, "orderId": r.order_id, "customerId": r.customer_id, "locationId": r.location_id,
            "warehouseId": r.warehouse_id, "plannedOut": _t(r.planned_out),
            "lines": [_clean({"id": l.id, "orderLineId": l.order_line_id, "productId": l.product_id, "qty": l.qty,
                              "tankId": l.tank_id, "compartments": l.compartments or []})
                      for l in sorted(r.lines, key=lambda l: l.id)],
            "tripId": r.trip_id, "customerVehicle": r.customer_vehicle, "readings": r.readings,
            "valveSeal": r.valve_seal, "exportedAt": _t(r.exported_at), "exportPeriodCode": r.export_period_code,
            "status": r.status, "holdReason": r.hold_reason, "rejectReason": r.reject_reason,
            "history": h("release", r.id),
        }) for r in releases],
        "trips": [_clean({
            "id": t.id, "no": t.no, "vehicleId": t.vehicle_id, "driverId": t.driver_id, "assistant": t.assistant,
            "warehouseId": t.warehouse_id, "plannedOut": _t(t.planned_out),
            "releaseIds": release_ids_of_trip.get(t.id, []), "status": t.status, "assignedAt": _t(t.assigned_at),
            "acceptedAt": _t(t.accepted_at), "departedAt": _t(t.departed_at), "pos": t.pos,
            "history": h("trip", t.id),
        }) for t in _all(Trip, Trip.planned_out.desc(), Trip.no.desc())],
        "deliveries": [_clean({
            "id": g.id, "no": g.no, "releaseId": g.release_id, "customerId": g.customer_id,
            "locationId": g.location_id, "status": g.status, "arrivedAt": _t(g.arrived_at),
            "finishedAt": _t(g.finished_at), "gps": g.gps, "seals": g.seals, "readings": g.readings,
            "receiver": g.receiver, "opinion": g.opinion, "complaint": g.complaint, "photos": g.photos,
            "deviceSignedAt": _t(g.device_signed_at), "serverReceivedAt": _t(g.server_received_at),
            "clockSkewFlag": g.clock_skew_flag, "history": h("delivery", g.id),
        }) for g in _all(DeliveryNote, DeliveryNote.no.desc())],
        "lossReports": [_clean({
            "id": lr.id, "no": lr.no, "kind": lr.kind, "deliveryId": lr.delivery_id, "releaseId": lr.release_id,
            "openedAt": _t(lr.opened_at), "reason": lr.reason, "exportL15": lr.export_l15,
            "deliverL15": lr.deliver_l15, "normPct": lr.norm_pct, "status": lr.status, "cause": lr.cause,
            "faultUserId": lr.fault_user_id, "conclusion": lr.conclusion, "agreedL15": lr.agreed_l15,
            "history": h("loss", lr.id),
        }) for lr in _all(LossReport, LossReport.opened_at.desc())],
        "invoices": [_clean({
            "id": i.id, "template": i.template, "symbol": i.symbol, "number": i.number, "cqtCode": i.cqt_code,
            "customerId": i.customer_id, "orderId": i.order_id, "deliveryIds": i.delivery_ids or [],
            "date": _t(i.date), "dueDate": _t(i.due_date),
            "lines": [{"productId": l.product_id, "qty": l.qty, "priceInclVat": l.price_incl_vat,
                       "unitPrice": l.unit_price, "amount": l.amount, "vatRate": l.vat_rate, "vat": l.vat}
                      for l in i.lines],
            "total": i.total, "paid": i.paid, "status": i.status, "error": i.error, "retries": i.retries,
            "adjustsId": i.adjusts_id, "createdAt": _t(i.created_at), "history": h("invoice", i.id),
        }) for i in _all(Invoice, Invoice.created_at.desc(), Invoice.id.desc())],
        "bankTxns": [_clean({
            "id": t.id, "bankRef": t.bank_ref, "at": _t(t.at), "amount": t.amount, "fromAccount": t.from_account,
            "fromName": t.from_name, "content": t.content, "toAccount": t.to_account, "status": t.status,
            "matchRule": t.match_rule, "customerId": t.customer_id,
            "allocations": alloc(t.allocations), "overpay": t.overpay, "confirmedBy": t.confirmed_by,
            "note": t.note,
        }) for t in _all(BankTxn, BankTxn.at.desc())],
        "receipts": [{"id": rc.id, "no": rc.no, "customerId": rc.customer_id, "amount": rc.amount, "at": _t(rc.at),
                      "status": rc.status, "by": rc.by_user, "allocations": alloc(rc.allocations)}
                     for rc in _all(CashReceipt, CashReceipt.at.desc())],
        "dunning": [_clean({"id": d.id, "customerId": d.customer_id, "invoiceId": d.invoice_id, "at": _t(d.at),
                            "by": d.by_user, "channel": d.channel, "result": d.result,
                            "promiseDate": _t(d.promise_date)})
                    for d in _all(DunningLog, DunningLog.at.desc())],
        "journal": [{"id": j.id, "at": _t(j.at), "event": j.event, "docNo": j.doc_no, "debit": j.debit,
                     "credit": j.credit, "amount": j.amount} for j in _all(JournalEntry, JournalEntry.at.desc())],
        "notifications": [_clean({"id": n.id, "at": _t(n.at), "to": n.to, "title": n.title, "body": n.body,
                                  "link": n.link, "kind": n.kind, "read": is_read(n)})
                          for n in _all(Notification, Notification.at.desc())],
        "seq": {s.key: s.value for s in _all(DocSequence, DocSequence.key)},
        "appliedPeriod": (applied.value or {}).get("code") if applied else None,
    }
