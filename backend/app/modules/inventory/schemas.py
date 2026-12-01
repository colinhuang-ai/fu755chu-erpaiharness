"""Schema kho & mặt hàng, quy đổi L15."""

from marshmallow import fields

from app.core.schemas import CamelSchema


class ProductSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    name = fields.String()
    short = fields.String()
    unit = fields.String()
    group = fields.String(metadata={"enum": ["gasoline", "diesel"]})
    vat_rate = fields.Float()
    bvmt_per_liter = fields.Integer()
    density15 = fields.Float()
    loss_norm_pct = fields.Float()
    color = fields.String()


class TankSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    product_id = fields.String()


class WarehouseSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    name = fields.String()
    region = fields.String()
    address = fields.String()
    x = fields.Float()
    y = fields.Float()
    tanks = fields.List(fields.Nested(TankSchema))
    stock_l15 = fields.Dict(keys=fields.String(), values=fields.Integer(), metadata={"description": "Tồn sổ sách L15"})
    avg_cost = fields.Dict(keys=fields.String(), values=fields.Integer(), metadata={"description": "Giá vốn bình quân"})
    available_l15 = fields.Dict(keys=fields.String(), values=fields.Integer(),
                                metadata={"description": "Tồn khả dụng = tồn sổ sách − đã giữ cho LXK chưa xuất (LX-R1)"})


class WarehouseRefSchema(CamelSchema):
    id = fields.String()
    code = fields.String()
    name = fields.String()
    address = fields.String()


class L15QuerySchema(CamelSchema):
    product_id = fields.String(required=True)
    liters = fields.Float(required=True)
    temp_c = fields.Float(required=True)
    density15 = fields.Float(required=True)


class L15Schema(CamelSchema):
    product_id = fields.String()
    liters = fields.Float()
    temp_c = fields.Float()
    density15 = fields.Float()
    vcf = fields.Float()
    l15 = fields.Integer()
