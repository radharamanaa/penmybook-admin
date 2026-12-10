"""Read-only PenChat feedback and unmet-request lists for admin triage."""

from __future__ import annotations

from typing import TypedDict

from app.db.mongo import get_app_db
from app.models.records import Record, record, text, whole_number

_FIGURE_FEEDBACK = "penchat_figure_feedback"
_UNMET_REQUESTS = "penchat_unmet_requests"
_COGS_LEDGER = "cogs_ledger"
_SCENE_IMAGE_TOKEN_FIELDS = (
    "llm_input_tokens", "llm_output_tokens", "llm_cached_input_tokens", "llm_reasoning_tokens",
    "image_input_text_tokens", "image_input_image_tokens", "image_output_tokens", "llm_estimated_input_tokens",
)


class PenchatPage(TypedDict):
    items: list[Record]
    total: int
    page: int
    limit: int


class FigureFeedbackPage(PenchatPage):
    counts_by_kind: dict[str, dict[str, int]]


class UnmetRequestsPage(PenchatPage):
    counts_by_kind: dict[str, int]


class PencreateSceneCosts(TypedDict):
    product: str
    chats: int
    ai_picture_tokens: dict[str, int]
    illustration_input_tokens: int
    illustration_cached_input_tokens: int
    illustration_cache_write_tokens: int
    illustration_output_tokens: int
    illustration_model_calls: int


async def pencreate_scene_costs() -> PencreateSceneCosts:
    """All-time scene usage from PenCreate chat rows only; no author-level ledger details are exposed."""
    image_fields = {
        field: {"$sum": f"$penchat.scene.ai_picture.image.{field}"} for field in _SCENE_IMAGE_TOKEN_FIELDS
    }
    projection = {
        "chats": {"$sum": 1},
        **{f"ai_picture_{field}": expression for field, expression in image_fields.items()},
        "illustration_input_tokens": {"$sum": "$penchat.scene.illustration.llm.input"},
        "illustration_cached_input_tokens": {"$sum": "$penchat.scene.illustration.llm.cached"},
        "illustration_cache_write_tokens": {"$sum": "$penchat.scene.illustration.llm.cache_write"},
        "illustration_output_tokens": {"$sum": "$penchat.scene.illustration.llm.output"},
        "illustration_model_calls": {"$sum": "$penchat.scene.illustration.model_calls"},
    }
    rows = await get_app_db()[_COGS_LEDGER].aggregate([
        {"$match": {"_id": {"$regex": "^penchat:"}, "product": "pencreate"}},
        {"$group": {"_id": None, **projection}},
    ]).to_list(length=1)
    row = record(rows[0]) if rows else None
    values = row or {}
    return {
        "product": "pencreate",
        "chats": whole_number(values.get("chats")) or 0,
        "ai_picture_tokens": {
            field: whole_number(values.get(f"ai_picture_{field}")) or 0 for field in _SCENE_IMAGE_TOKEN_FIELDS
        },
        "illustration_input_tokens": whole_number(values.get("illustration_input_tokens")) or 0,
        "illustration_cached_input_tokens": whole_number(values.get("illustration_cached_input_tokens")) or 0,
        "illustration_cache_write_tokens": whole_number(values.get("illustration_cache_write_tokens")) or 0,
        "illustration_output_tokens": whole_number(values.get("illustration_output_tokens")) or 0,
        "illustration_model_calls": whole_number(values.get("illustration_model_calls")) or 0,
    }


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
