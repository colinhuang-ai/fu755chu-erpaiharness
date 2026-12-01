"""API kinh doanh cho back-office."""

from . import approvals, customers, orders, pipeline, quotes

PREFIX = "/api/backoffice"

blueprints = [(m.bp, PREFIX) for m in (customers, quotes, orders, approvals, pipeline)]
