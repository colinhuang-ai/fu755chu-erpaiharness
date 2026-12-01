"""Schema điều độ, xuất kho, giao nhận, hao hụt (SCR-06..10)."""

from marshmallow import Schema, fields, validate

from app.core.schemas import CamelSchema, ExpirySchema, HistorySchema, IssueSchema, SlaSchema, VNDateTime
from app.modules.hrm.schemas import DriverRefSchema
from app.modules.inventory.schemas import WarehouseRefSchema
from app.modules.logistics import rules as logistics_rules
from app.modules.sales.schemas import CustomerRefSchema, LocationSchema


class CompartmentSchema(Schema):
    no = fields.Integer()
    capacity = fields.Integer()


class VehicleSchema(CamelSchema):
    id = fields.String()
    plate = fields.String()
    model = fields.String()
    compartments = fields.List(fields.Nested(CompartmentSchema))
    docs = fields.List(fields.Nested(ExpirySchema))
    issues = fields.List(fields.Nested(IssueSchema), metadata={"description": "LX-R3: giấy tờ hết hạn, xe đang bận"})


class VehicleRefSchema(CamelSchema):
    id = fields.String()
    plate = fields.String()
    model = fields.String()
    compartments = fields.List(fields.Nested(CompartmentSchema))


RELEASE_STATUSES = ["Mới", "Tạm giữ – công nợ", "Đã gán xe", "Tài xế đã nhận", "Đang xuất", "Đã xuất kho",
                    "Đang giao", "Đã giao", "Đã hủy"]


TRIP_STATUSES = ["Kế hoạch", "Đang chạy", "Kết thúc", "Đã hủy"]


DELIVERY_STATUSES = ["Chờ giao", "Đã ký – chờ đồng bộ", "Khách khiếu nại", "Đã xác nhận"]


# ---------------- Output ----------------
class CompQtySchema(Schema):
    no = fields.Integer(required=True)
    qty = fields.Integer(required=True, validate=validate.Range(min=1))


class ReleaseLineSchema(CamelSchema):
    id = fields.String()
    order_line_id = fields.String()
    product_id = fields.String()
    qty = fields.Integer()
    tank_id = fields.String(allow_none=True)
    compartments = fields.List(fields.Nested(CompQtySchema))


class CompartmentReadingSchema(Schema):
    no = fields.Integer()
    productId = fields.String()
    meterStart = fields.Float()
    meterEnd = fields.Float()
    liters = fields.Float()
    tempC = fields.Float()
    density15 = fields.Float()
    vcf = fields.Float()
    l15 = fields.Integer()
    seal = fields.String()


class CustomerVehicleSchema(Schema):
    """Phương tiện khách tự chở (BR-BH-17)."""

    plate = fields.String(load_default="")
    driver = fields.String(load_default="")
    idNo = fields.String(load_default="", metadata={"description": "CCCD"})
    permit = fields.String(load_default="", metadata={"description": "GP vận chuyển hàng nguy hiểm"})
    letter = fields.String(load_default="", metadata={"description": "Giấy giới thiệu của khách"})


class ReleaseSchema(CamelSchema):
    id = fields.String()
    no = fields.String()
    order_id = fields.String()
    order_no = fields.Function(lambda r: r.order.no if r.order else None)
    customer_id = fields.String()
    customer = fields.Nested(CustomerRefSchema)
    location_id = fields.String(allow_none=True)
    location = fields.Nested(LocationSchema, allow_none=True)
    warehouse_id = fields.String()
    planned_out = fields.DateTime()
    lines = fields.List(fields.Nested(ReleaseLineSchema))
    trip_id = fields.String(allow_none=True)
    customer_vehicle = fields.Nested(CustomerVehicleSchema, allow_none=True)
    readings = fields.List(fields.Nested(CompartmentReadingSchema), allow_none=True)
    valve_seal = fields.String(allow_none=True)
    exported_at = fields.DateTime(allow_none=True)
    export_period_code = fields.String(allow_none=True)
    status = fields.String(metadata={"enum": RELEASE_STATUSES})
    hold_reason = fields.String(allow_none=True)
    reject_reason = fields.String(allow_none=True)
    sla = fields.Nested(SlaSchema, allow_none=True)
    version = fields.Integer()


class SealSchema(Schema):
    no = fields.Integer()
    expected = fields.String()
    actual = fields.String()
    intact = fields.Boolean()
    photo = fields.Boolean()


class DeliveryReadingSchema(Schema):
    no = fields.Integer()
    productId = fields.String()
    liters = fields.Float()
    tempC = fields.Float()
    density15 = fields.Float()
    vcf = fields.Float()
    l15 = fields.Integer()
    method = fields.String(metadata={"enum": ["Đồng hồ xe", "Barem bồn khách"]})
    customerTank = fields.String()


class ReceiverSchema(Schema):
    name = fields.String(required=True)
    title = fields.String(load_default="")
    phone = fields.String(load_default="")
    signed = fields.Boolean(load_default=True)


class ComplaintSchema(Schema):
    type = fields.String(required=True, validate=validate.OneOf(["Số lượng", "Chất lượng", "Khác"]))
    note = fields.String(load_default="")
    claimedL15 = fields.Integer(load_default=None, allow_none=True)


class GpsSchema(Schema):
    distanceM = fields.Float()
    flagged = fields.Boolean()


class DeliverySchema(CamelSchema):
    id = fields.String()
    no = fields.String()
    release_id = fields.String()
    customer_id = fields.String()
    customer = fields.Nested(CustomerRefSchema)
    location_id = fields.String(allow_none=True)
    status = fields.String(metadata={"enum": DELIVERY_STATUSES})
    arrived_at = fields.DateTime(allow_none=True)
    finished_at = fields.DateTime(allow_none=True)
    gps = fields.Nested(GpsSchema, allow_none=True)
    seals = fields.List(fields.Nested(SealSchema), allow_none=True)
    readings = fields.List(fields.Nested(DeliveryReadingSchema), allow_none=True)
    receiver = fields.Nested(ReceiverSchema, allow_none=True)
    opinion = fields.String(allow_none=True)
    complaint = fields.Nested(ComplaintSchema, allow_none=True)
    photos = fields.List(fields.String(), allow_none=True)
    device_signed_at = fields.DateTime(allow_none=True)
    server_received_at = fields.DateTime(allow_none=True)
    clock_skew_flag = fields.Boolean(allow_none=True)
    export_l15 = fields.Function(lambda g: g.release.export_l15, metadata={"type": "integer"})
    deliver_l15 = fields.Integer()
    version = fields.Integer()


class DeliveryDetailSchema(DeliverySchema):
    release = fields.Nested(ReleaseSchema)
    history = fields.List(fields.Nested(HistorySchema))


class ReleaseWithDeliverySchema(ReleaseSchema):
    delivery = fields.Nested(DeliverySchema, allow_none=True)


class ReleaseDetailSchema(ReleaseWithDeliverySchema):
    history = fields.List(fields.Nested(HistorySchema))


class TripSchema(CamelSchema):
    id = fields.String()
    no = fields.String()
    vehicle_id = fields.String()
    vehicle = fields.Nested(VehicleRefSchema)
    driver_id = fields.String()
    driver = fields.Nested(DriverRefSchema)
    assistant = fields.String(allow_none=True)
    warehouse_id = fields.String()
    planned_out = fields.DateTime()
    release_ids = fields.List(fields.String())
    status = fields.String(metadata={"enum": TRIP_STATUSES})
    assigned_at = fields.DateTime(allow_none=True)
    accepted_at = fields.DateTime(allow_none=True)
    departed_at = fields.DateTime(allow_none=True)
    pos = fields.Dict(allow_none=True, metadata={"description": "{x, y, at, speed} – vị trí GPS gần nhất"})
    version = fields.Integer()


class TripDetailSchema(TripSchema):
    warehouse = fields.Nested(WarehouseRefSchema)
    releases = fields.List(fields.Nested(ReleaseWithDeliverySchema))
    history = fields.List(fields.Nested(HistorySchema))


class LossReportSchema(CamelSchema):
    id = fields.String()
    no = fields.String()
    kind = fields.String(metadata={"enum": ["Hao hụt", "Khiếu nại số lượng"]})
    delivery_id = fields.String()
    release_id = fields.String()
    opened_at = fields.DateTime()
    reason = fields.String()
    export_l15 = fields.Integer()
    deliver_l15 = fields.Integer()
    norm_pct = fields.Float()
    loss = fields.Function(lambda lr: logistics_rules.loss_calc(lr.export_l15, lr.deliver_l15, lr.norm_pct)["loss"],
                           metadata={"type": "integer"})
    loss_pct = fields.Function(lambda lr: round(logistics_rules.loss_calc(lr.export_l15, lr.deliver_l15, lr.norm_pct)["loss_pct"], 3),
                               metadata={"type": "number"})
    status = fields.String(metadata={"enum": ["Mở", "Đã xác định lỗi", "Đóng"]})
    cause = fields.String(allow_none=True)
    fault_user_id = fields.String(allow_none=True)
    conclusion = fields.String(allow_none=True)
    agreed_l15 = fields.Integer(allow_none=True)


class LossReportDetailSchema(LossReportSchema):
    delivery = fields.Nested(DeliveryDetailSchema)
    history = fields.List(fields.Nested(HistorySchema))


class AssignValidationSchema(CamelSchema):
    blocks = fields.List(fields.String(), metadata={"description": "Lỗi chặn cứng – không có nút bỏ qua"})
    warns = fields.List(fields.String())
    vehicle_issues = fields.List(fields.Nested(IssueSchema))
    driver_issues = fields.List(fields.Nested(IssueSchema))
    compartment_issues = fields.List(fields.Nested(IssueSchema))


class SuggestResultSchema(CamelSchema):
    compartments = fields.Dict(keys=fields.String(), values=fields.List(fields.Nested(CompQtySchema)),
                               metadata={"description": "{releaseLineId: [{no, qty}]}"})


# ---------------- Input ----------------
class ReleaseLineInputSchema(CamelSchema):
    order_line_id = fields.String(required=True)
    qty = fields.Integer(required=True, validate=validate.Range(min=0))


class ReleaseCreateSchema(CamelSchema):
    warehouse_id = fields.String(required=True)
    planned_out = VNDateTime(required=True, metadata={"description": "Ngày giờ xuất dự kiến"})
    lines = fields.List(fields.Nested(ReleaseLineInputSchema), required=True, validate=validate.Length(min=1))


class TripAssignSchema(CamelSchema):
    release_ids = fields.List(fields.String(), required=True, validate=validate.Length(min=1))
    vehicle_id = fields.String(required=True)
    driver_id = fields.String(required=True)
    assistant = fields.String(load_default=None)
    compartments = fields.Dict(keys=fields.String(), values=fields.List(fields.Nested(CompQtySchema)), load_default=dict,
                               metadata={"description": "{releaseLineId: [{no, qty}]} – xếp dòng LXK vào ngăn"})
    trip_id = fields.String(load_default=None, metadata={"description": "Gắn thêm vào chuyến Kế hoạch có sẵn"})


class SuggestInputSchema(CamelSchema):
    vehicle_id = fields.String(required=True)
    release_ids = fields.List(fields.String(), required=True, validate=validate.Length(min=1))
    trip_id = fields.String(load_default=None)


class ExportReadingInputSchema(CamelSchema):
    no = fields.Integer(required=True, metadata={"description": "Số ngăn"})
    product_id = fields.String(required=True)
    meter_start = fields.Float(load_default=0)
    meter_end = fields.Float(load_default=None)
    liters = fields.Float(required=True, validate=validate.Range(min=0))
    temp_c = fields.Float(required=True)
    density15 = fields.Float(required=True, validate=validate.Range(min=600, max=1100))
    seal = fields.String(required=True, metadata={"description": "Số niêm chì ngăn"})
    tank_id = fields.String(load_default=None, metadata={"description": "Bể xuất thực tế, nếu khác bể đã gán"})


class FinishExportSchema(CamelSchema):
    readings = fields.List(fields.Nested(ExportReadingInputSchema), required=True, validate=validate.Length(min=1))
    valve_seal = fields.String(load_default=None, metadata={"description": "Niêm chì van xả (bắt buộc với xe công ty)"})
    reason_if_off = fields.String(load_default=None, metadata={"description": "Bắt buộc khi thực xuất lệch quá dung sai"})


class DeliveryReadingInputSchema(CamelSchema):
    no = fields.Integer(required=True)
    product_id = fields.String(required=True)
    liters = fields.Float(required=True, validate=validate.Range(min=0))
    temp_c = fields.Float(required=True)
    density15 = fields.Float(required=True, validate=validate.Range(min=600, max=1100))
    method = fields.String(load_default="Đồng hồ xe", validate=validate.OneOf(["Đồng hồ xe", "Barem bồn khách"]))
    customer_tank = fields.String(load_default="")


class SealInputSchema(CamelSchema):
    no = fields.Integer(required=True)
    expected = fields.String(load_default=None, metadata={"description": "Bỏ trống = lấy số niêm lúc xuất"})
    actual = fields.String(required=True)
    intact = fields.Boolean(load_default=True)
    photo = fields.Boolean(load_default=False)


class GpsInputSchema(CamelSchema):
    distance_m = fields.Float(required=True, metadata={"description": "Khoảng cách tới điểm giao (m)"})


class DeliverySubmitSchema(CamelSchema):
    arrived_at = VNDateTime(load_default=None)
    gps = fields.Nested(GpsInputSchema, load_default=None)
    seals = fields.List(fields.Nested(SealInputSchema), load_default=list)
    readings = fields.List(fields.Nested(DeliveryReadingInputSchema), load_default=list,
                           metadata={"description": "Bỏ trống khi nhận tại kho (lấy số thực xuất – GN-R8)"})
    receiver = fields.Nested(ReceiverSchema, required=True)
    opinion = fields.String(load_default="Đồng ý", validate=validate.OneOf(["Đồng ý", "Có khiếu nại"]))
    complaint = fields.Nested(ComplaintSchema, load_default=None)
    photos = fields.List(fields.String(), load_default=list)
    offline = fields.Boolean(load_default=False, metadata={"description": "true = đã ký khi mất mạng (GN-R1)"})
    device_signed_at = VNDateTime(load_default=None)
    device_now = VNDateTime(load_default=None, metadata={"description": "Giờ thiết bị lúc gửi – kiểm tra lệch giờ"})


class DeliverySyncSchema(CamelSchema):
    device_now = VNDateTime(load_default=None)


class ResolveComplaintSchema(CamelSchema):
    agreed_l15 = fields.Integer(required=True, validate=validate.Range(min=0))
    conclusion = fields.String(required=True, validate=validate.Length(min=1))


class ConcludeLossSchema(CamelSchema):
    cause = fields.String(required=True, validate=validate.OneOf(["Khách quan", "Lỗi cá nhân"]))
    fault_user_id = fields.String(load_default=None)
    conclusion = fields.String(required=True, validate=validate.Length(min=1))


class TripQuerySchema(CamelSchema):
    status = fields.List(fields.String(), load_default=None)
    date = fields.Date(load_default=None, metadata={"description": "Ngày xuất dự kiến (YYYY-MM-DD)"})


class LossQuerySchema(CamelSchema):
    kind = fields.String(load_default=None, validate=validate.OneOf(["Hao hụt", "Khiếu nại số lượng"]))
    status = fields.List(fields.String(), load_default=None)


class WarehouseQueueQuerySchema(CamelSchema):
    warehouse_id = fields.String(load_default=None, metadata={"description": "Mặc định kho của thủ kho"})


# ---------------- Màn hình tổng hợp ----------------
class OrderToReleaseSchema(CamelSchema):
    id = fields.String()
    no = fields.String()
    customer = fields.Nested(CustomerRefSchema)
    status = fields.String()
    delivery_date = fields.DateTime()
    delivery_window = fields.String()
    receive_mode = fields.String()
    location = fields.Nested(LocationSchema, allow_none=True)
    suggested_warehouse_id = fields.String(allow_none=True)
    note_for_dispatch = fields.String(allow_none=True)
    approval_condition = fields.String(allow_none=True)
    remaining = fields.List(fields.Dict(), metadata={"description": "[{orderLineId, productId, qty, released, remaining}]"})


class DispatchBoardSchema(CamelSchema):
    """SCR-06: cột trái đơn chờ lên lệnh, giữa lịch xe, phải chi tiết xe/ngăn và cảnh báo giấy tờ."""

    date = fields.Date()
    orders_to_release = fields.List(fields.Nested(OrderToReleaseSchema))
    releases = fields.List(fields.Nested(ReleaseSchema))
    trips = fields.List(fields.Nested(TripSchema))
    vehicles = fields.List(fields.Nested("VehicleSchema"))
    drivers = fields.List(fields.Nested("DriverSchema"))
    warehouses = fields.List(fields.Nested("WarehouseSchema"))


class TrackingSchema(CamelSchema):
    """SCR-07: chuyến đang chạy, trạng thái LXK, PGN chờ đồng bộ."""

    trips = fields.List(fields.Nested(TripDetailSchema))
    pending_sync = fields.List(fields.Nested(DeliverySchema))


class WarehouseQueueSchema(CamelSchema):
    """SCR-08: hàng chờ xuất của kho."""

    warehouse = fields.Nested(WarehouseRefSchema)
    to_export = fields.List(fields.Nested(ReleaseWithDeliverySchema))
    pickups_to_sign = fields.List(fields.Nested(DeliverySchema))


class ExportResultSchema(CamelSchema):
    release = fields.Nested(ReleaseDetailSchema)
    delivery = fields.Nested(DeliverySchema)
