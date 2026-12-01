"""API điều độ, xuất kho, hao hụt (back-office) và app tài xế."""

from . import claims, dispatch, driver, warehouse

blueprints = [
    (dispatch.bp, "/api/backoffice"),
    (warehouse.bp, "/api/backoffice"),
    (claims.bp, "/api/backoffice"),
    (driver.trips_bp, "/api/driver"),
    (driver.deliveries_bp, "/api/driver"),
]
