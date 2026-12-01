"""API kế toán cho back-office."""

from . import bank, debts, invoices, journal

PREFIX = "/api/backoffice"

blueprints = [(m.bp, PREFIX) for m in (invoices, bank, debts, journal)]
