"""Chính sách hoa hồng (SPEC-BH-50 mục 7) – danh mục có hiệu lực, giám đốc ban hành (CS-R7)."""

from datetime import timedelta

from sqlalchemy import func, select

from app.core.clock import aware, fmt_num, jround, now
from app.core.db import new_id
from app.core.services import ActionError, Actor, notify
from app.extensions import db
from app.modules.dropship import rules as R
from app.modules.dropship.models import CommissionEntry, CommissionPolicy, SalesPartner


FIELDS = ("name", "method", "rates", "share_pct", "tier_threshold", "tier_bonus", "new_customer_bonus",
          "new_customer_min_liters", "effective_from", "note")


def create(a: Actor, data: dict) -> CommissionPolicy:
    if data.get("method", "A") not in ("A", "B"):
        raise ActionError("Cách tính: A (đ/lít cố định) hoặc B (chia chênh lệch giá sàn)")
    n = int(db.session.scalar(select(func.count(CommissionPolicy.id))) or 0) + 1
    pol = CommissionPolicy(id=new_id("cp"), code=data.get("code") or f"CS-{now():%y%m}-{n:02d}", status="Nháp",
                           created_by=a.id, version_no=1, **{k: data[k] for k in FIELDS if k in data})
    pol.effective_from = pol.effective_from or now() + timedelta(days=7)
    db.session.add(pol)
    return pol


def update(a: Actor, pol: CommissionPolicy, data: dict) -> CommissionPolicy:
    if pol.status not in ("Nháp", "Chờ duyệt"):
        raise ActionError("Chính sách đã ban hành – tạo phiên bản mới thay vì sửa (CS-R4)")
    for k in FIELDS:
        if k in data:
            setattr(pol, k, data[k])
    pol.status = "Nháp"
    return pol


def new_version(a: Actor, pol: CommissionPolicy) -> CommissionPolicy:
    data = {k: getattr(pol, k) for k in FIELDS}
    data["effective_from"] = now() + timedelta(days=7)
    nv = create(a, {**data, "code": f"{pol.code.split('.v')[0]}.v{pol.version_no + 1}"})
    nv.version_no = pol.version_no + 1
    nv.note = f"Phiên bản mới của {pol.code}"
    return nv


def issue(a: Actor, pol: CommissionPolicy) -> CommissionPolicy:
    """CS-R7: giám đốc duyệt; thông báo Sales bị ảnh hưởng trước ngày hiệu lực ít nhất 7 ngày."""
    if a.role != "GD":
        raise ActionError("Chỉ giám đốc ban hành chính sách hoa hồng (CS-R7)")
    if pol.status not in ("Nháp", "Chờ duyệt"):
        raise ActionError(f"Chính sách đang {pol.status}")
    affected = db.session.scalars(select(SalesPartner).where(SalesPartner.status == "Hoạt động")).all()
    if affected and aware(pol.effective_from) < now() + timedelta(days=7) - timedelta(minutes=5):
        raise ActionError("Ngày hiệu lực phải sau hôm nay ít nhất 7 ngày để báo trước Sales (CS-R7)")
    pol.status, pol.approved_by, pol.approved_at = "Hiệu lực", a.id, now()
    old = pol.code.split(".v")[0]
    for prev in db.session.scalars(select(CommissionPolicy).where(CommissionPolicy.id != pol.id,
                                                                  CommissionPolicy.status == "Hiệu lực")):
        if prev.code.split(".v")[0] == old:
            prev.status = "Ngừng"
            for p in db.session.scalars(select(SalesPartner).where(SalesPartner.policy_id == prev.id)):
                p.policy_id = pol.id
    notify([p.user_id for p in affected], "Thay đổi chính sách hoa hồng",
           f"{pol.code} {pol.name} hiệu lực từ {aware(pol.effective_from):%d/%m/%Y}", "/commissions", "info")
    return pol


def simulate(pol: CommissionPolicy, months: int = 3) -> dict:
    """ST-13: mô phỏng tác động trên dữ liệu 3 tháng: áp mức mới lên sản lượng các dòng hoa hồng đã ghi nhận."""
    since = now() - timedelta(days=30 * months)
    rows = db.session.scalars(select(CommissionEntry).where(CommissionEntry.kind == "Hoa hồng",
                                                            CommissionEntry.created_at >= since)).all()
    cur = sum(e.base_amount for e in rows)
    new = 0
    for e in rows:
        c = R.line_commission(pol, e.product_id, 0)
        new += jround(e.qty * c["commission_unit"])
    liters = sum(e.qty for e in rows)
    return {"months": months, "liters": liters, "current": cur, "simulated": new, "delta": new - cur,
            "per_liter": round(new / liters, 1) if liters else 0,
            "note": f"{len(rows)} dòng hoa hồng, {fmt_num(liters)} lít trong {months} tháng (chưa tính nhường chiết khấu)"}
