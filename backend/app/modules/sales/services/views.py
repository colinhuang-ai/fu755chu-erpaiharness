"""Dữ liệu tổng hợp màn hình kinh doanh: chi tiết đơn (SCR-04), pipeline (SCR-14)."""

from datetime import datetime

from sqlalchemy import select

from app.core.clock import aware, minutes_between, now
from app.core.models import StatusHistory
from app.extensions import db
from app.modules.sales import rules as sales_rules
from app.modules.sales.models import ApprovalRequest, Order


# Người chịu trách nhiệm theo trạng thái (bảng trạng thái mục 5–10)
HOLDERS = {
    "order": {"Nháp": "NV kinh doanh", "Chờ duyệt": "TP KD / Giám đốc", "Bị trả lại": "NV kinh doanh",
              "Đã duyệt": "Điều độ", "Đang thực hiện": "Điều độ", "Tạm giữ": "NV kinh doanh + người duyệt",
              "Đã giao đủ": "KT bán hàng, KT công nợ", "Đóng thiếu": "KT bán hàng, KT công nợ"},
    "release": {"Mới": "Điều độ", "Tạm giữ – công nợ": "NV kinh doanh + người duyệt", "Đã gán xe": "Tài xế",
                "Tài xế đã nhận": "Thủ kho", "Đang xuất": "Thủ kho", "Đã xuất kho": "Tài xế", "Đang giao": "Tài xế"},
    "trip": {"Kế hoạch": "Điều độ", "Đang chạy": "Điều độ"},
    "delivery": {"Chờ giao": "Tài xế", "Đã ký – chờ đồng bộ": "Tài xế", "Khách khiếu nại": "NV kinh doanh + điều độ",
                 "Đã xác nhận": "KT bán hàng"},
    "invoice": {"Nháp": "KT bán hàng", "Đã gửi CQT": "Hệ thống", "Lỗi phát hành": "KT bán hàng",
                "Đã cấp mã": "KT công nợ", "Đã gửi khách": "KT công nợ"},
}


def _timeline_item(doc_type: str, label: str, doc) -> dict:
    since = doc.last_change()
    return {"doc_type": label, "doc_id": doc.id, "doc_no": getattr(doc, "no", None) or getattr(doc, "number", None) or doc.id,
            "status": doc.status, "holder": HOLDERS.get(doc_type, {}).get(doc.status),
            "since": since, "minutes_in_status": minutes_between(since, now()) if since else None}


def order_detail(o: Order) -> Order:
    """SCR-04: chuỗi chứng từ con, người đang giữ, thời gian ở trạng thái, nhật ký."""
    trips = {r.trip.id: r.trip for r in o.releases if r.trip}
    o.trips = sorted(trips.values(), key=lambda t: t.planned_out)
    o.approval = db.session.get(ApprovalRequest, o.approval_id) if o.approval_id else None
    timeline = [_timeline_item("order", "Đơn hàng", o)]
    for r in o.releases:
        timeline.append(_timeline_item("release", "Lệnh xuất kho", r))
        if r.delivery:
            timeline.append(_timeline_item("delivery", "Phiếu giao nhận", r.delivery))
    for t in o.trips:
        timeline.append(_timeline_item("trip", "Chuyến xe", t))
    for i in o.invoices:
        timeline.append(_timeline_item("invoice", "Hóa đơn", i))
    o.timeline = timeline
    return o


PIPELINE_STEPS = [
    ("Chờ duyệt", "Chờ duyệt", "Đã duyệt"),
    ("Chờ lên lệnh", "Đã duyệt", "Đang thực hiện"),
    ("Giao hàng", "Đang thực hiện", "Đã giao đủ"),
    ("Hóa đơn + thu tiền", "Đã giao đủ", "Hoàn tất"),
]


def pipeline() -> dict:
    """SCR-14."""
    orders = db.session.scalars(select(Order)).all()
    by_status: dict[str, dict] = {}
    for o in orders:
        s = by_status.setdefault(o.status, {"status": o.status, "count": 0, "liters": 0, "amount": 0})
        s["count"] += 1
        s["liters"] += sales_rules.doc_liters(o.lines)
        s["amount"] += sales_rules.doc_amount(o.lines)
    overdue = [o for o in orders if (o.sla or {}).get("overdue")]
    first_at: dict[str, dict[str, datetime]] = {}
    for h in db.session.scalars(select(StatusHistory).where(StatusHistory.doc_type == "order").order_by(StatusHistory.id)):
        first_at.setdefault(h.doc_id, {}).setdefault(h.to_status, h.at)
    steps = []
    for label, a, b in PIPELINE_STEPS:
        diffs = [minutes_between(m[a], m[b]) for m in first_at.values() if a in m and b in m and aware(m[b]) >= aware(m[a])]
        steps.append({"step": label, "from_status": a, "to_status": b, "samples": len(diffs),
                      "avg_minutes": round(sum(diffs) / len(diffs), 1) if diffs else None})
    order_rank = ["Nháp", "Chờ duyệt", "Bị trả lại", "Đã duyệt", "Đang thực hiện", "Tạm giữ", "Đã giao đủ",
                  "Đóng thiếu", "Hoàn tất", "Đã hủy"]
    return {"by_status": sorted(by_status.values(), key=lambda s: order_rank.index(s["status"]) if s["status"] in order_rank else 99),
            "overdue": overdue, "steps": steps}
