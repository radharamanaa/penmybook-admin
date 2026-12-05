"""Read-only PenChat feedback and unmet-request lists for admin triage."""

from __future__ import annotations

from typing import TypedDict

from app.db.mongo import get_app_db
from app.models.records import Record, record, text, whole_number

_FIGURE_FEEDBACK = "penchat_figure_feedback"
_UNMET_REQUESTS = "penchat_unmet_requests"


class PenchatPage(TypedDict):
    items: list[Record]
    total: int
    page: int
    limit: int


class FigureFeedbackPage(PenchatPage):
    counts_by_kind: dict[str, dict[str, int]]


class UnmetRequestsPage(PenchatPage):
    counts_by_kind: dict[str, int]


async def list_figure_feedback(
    *, page: int, limit: int, vote: str | None, kind: str | None,
) -> FigureFeedbackPage:
    page = max(1, page)
    limit = max(1, min(limit, 100))
    query: dict[str, object] = {}
    if vote is not None:
        query["vote"] = vote
    if kind is not None:
        query["figure_kind"] = kind

    db = get_app_db()
    collection = db[_FIGURE_FEEDBACK]
    counts: dict[str, dict[str, int]] = {}
    groups = await collection.aggregate([
        {"$group": {
            "_id": {"figure_kind": "$figure_kind", "vote": "$vote"},
            "count": {"$sum": 1},
        }},
    ]).to_list(length=None)
    for row in groups:
        group = record(row.get("_id"))
        figure_kind = text(group.get("figure_kind")) if group is not None else ""
        vote_value = text(group.get("vote")) if group is not None else ""
        count = whole_number(row.get("count"))
        if figure_kind and vote_value in {"up", "down"} and count is not None:
            kind_counts = counts.setdefault(figure_kind, {"up": 0, "down": 0})
            kind_counts[vote_value] = count

    total = await collection.count_documents(query)
    cursor = (
        collection.find(
            query,
            {
                "_id": 0,
                "user_id": 1,
                "chat_id": 1,
                "diagram_id": 1,
                "revision": 1,
                "target": 1,
                "figure_kind": 1,
                "vote": 1,
                "comment": 1,
                "plan": 1,
                "created_at": 1,
            },
        )
        .sort("created_at", -1)
        .skip((page - 1) * limit)
        .limit(limit)
    )
    return {
        "items": [doc async for doc in cursor],
        "total": total,
        "page": page,
        "limit": limit,
        "counts_by_kind": counts,
    }


async def list_unmet_requests(*, page: int, limit: int, kind: str | None) -> UnmetRequestsPage:
    page = max(1, page)
    limit = max(1, min(limit, 100))
    query: dict[str, object] = {"kind": kind} if kind is not None else {}
    db = get_app_db()
    collection = db[_UNMET_REQUESTS]
    groups = await collection.aggregate([
        {"$group": {"_id": "$kind", "count": {"$sum": 1}}},
    ]).to_list(length=None)
    counts: dict[str, int] = {}
    for row in groups:
        kind_value = text(row.get("_id"))
        count = whole_number(row.get("count"))
        if kind_value and count is not None:
            counts[kind_value] = count

    total = await collection.count_documents(query)
    cursor = (
        collection.find(
            query,
            {
                "_id": 0,
                "user_id": 1,
                "chat_id": 1,
                "kind": 1,
                "summary": 1,
                "plan": 1,
                "created_at": 1,
            },
        )
        .sort("created_at", -1)
        .skip((page - 1) * limit)
        .limit(limit)
    )
    return {
        "items": [doc async for doc in cursor],
        "total": total,
        "page": page,
        "limit": limit,
        "counts_by_kind": counts,
    }
