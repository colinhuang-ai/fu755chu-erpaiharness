"""Bút toán tự động (mục 12)."""

from app.core.clock import jround, now
from app.core.db import new_id
from app.extensions import db
from app.modules.finance.models import JournalEntry


# ---------------- Bút toán (mục 12) ----------------
def journal(event: str, doc_no: str, debit: str, credit: str, amount: float) -> None:
    db.session.add(JournalEntry(id=new_id("j"), at=now(), event=event, doc_no=doc_no,
                                debit=debit, credit=credit, amount=jround(amount)))
