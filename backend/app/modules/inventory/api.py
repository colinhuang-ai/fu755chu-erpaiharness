"""API kho & mặt hàng cho back-office."""

from flask_smorest import Blueprint
from sqlalchemy import select

from app.core.auth import authenticated
from app.core.schemas import envelope, wrap
from app.extensions import db
from app.modules.inventory.models import Product, Warehouse
from app.modules.inventory.schemas import ProductSchema, WarehouseSchema


bp = Blueprint("BO – Kho & mặt hàng", __name__, description="Mặt hàng, kho, bể, tồn L15, giá vốn bình quân")


@bp.get("/products")
@bp.response(200, envelope(ProductSchema, "ProductList"))
@authenticated
def list_products():
    """Danh mục mặt hàng"""
    return wrap(db.session.scalars(select(Product).order_by(Product.code)))


@bp.get("/warehouses")
@bp.response(200, envelope(WarehouseSchema, "WarehouseList"))
@authenticated
def list_warehouses():
    """Kho: bể, tồn sổ sách L15, giá vốn bình quân, tồn khả dụng (LX-R1)"""
    return wrap(db.session.scalars(select(Warehouse).order_by(Warehouse.code)))


blueprints = [(bp, "/api/backoffice")]
