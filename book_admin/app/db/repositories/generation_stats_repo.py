"""Read-only generation stats for the admin status panel.

Aggregates live counts from the shared `books` and `generation_tasks`
collections plus the `active_generations` slot counter. book_admin never writes
these — it only reports them.
"""

from __future__ import annotations

from typing import TypedDict

from app.db.mongo import get_app_db
from app.models.records import whole_number

_ACTIVE_GENERATIONS_ID = "counter"


class StatusCounts(TypedDict):
    counts_by_status: dict[str, int]
    active_generation_slots: int
    pending_tasks: int
    processing_tasks: int


async def get_status_counts() -> StatusCounts:
    db = get_app_db()

    rows = await db.books.aggregate(
        [{"$group": {"_id": "$status", "count": {"$sum": 1}}}]
    ).to_list(length=None)
    # A status that is not text (a damaged book) is left out: AdminStatus keys are text, and one bad
    # book must not take the whole status panel down.
    counts_by_status: dict[str, int] = {}
    for row in rows:
        status, count = row.get("_id"), whole_number(row.get("count"))
        if isinstance(status, str) and status and count is not None:
            counts_by_status[status] = count

    slot_doc = await db.active_generations.find_one({"_id": _ACTIVE_GENERATIONS_ID})
    slot_count = whole_number(slot_doc.get("count")) if slot_doc is not None else None
    active_generation_slots = slot_count if slot_count is not None else 0

    pending_tasks = await db.generation_tasks.count_documents({"status": "pending"})
    processing_tasks = await db.generation_tasks.count_documents({"status": "processing"})

    return {
        "counts_by_status": counts_by_status,
        "active_generation_slots": active_generation_slots,
        "pending_tasks": pending_tasks,
        "processing_tasks": processing_tasks,
    }
