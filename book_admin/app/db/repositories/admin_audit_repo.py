"""Append-only audit trail for every admin action (`admin_audit_log`).

Every config push, money action, and account change writes one row BEFORE the
response returns. The collection is append-only by convention and code (this
module exposes no update/delete); operator-proof immutability (WORM storage)
is an AWS-phase concern recorded in the decision log.

Row shape:
    {
        "actor_uuid": "<admin uuid>",  # or "system:<component>" for machine actors
        "actor_email": "ops@x.com",
        "action": "config.push" | "admin_user.create" | "auth.login" | ...,
        "target": "operations" | "<admin uuid>" | "<user id>" | ...,
        "old": {...} | None,
        "new": {...} | None,
        "outcome": "allow" | "deny" | "error",
        "detail": "<short free text>",
        "client_ip": "1.2.3.4" | None,
        "ts": datetime,
    }
"""

from __future__ import annotations

from collections.abc import Mapping
from datetime import datetime, timezone

from app.db.mongo import get_db
from app.models.records import Record


async def record(
    *,
    actor_uuid: str,
    actor_email: str,
    action: str,
    target: str,
    outcome: str = "allow",
    old: Mapping[str, object] | None = None,
    new: Mapping[str, object] | None = None,
    detail: str = "",
    client_ip: str | None = None,
) -> None:
    await get_db().admin_audit_log.insert_one(
        {
            "actor_uuid": actor_uuid,
            "actor_email": actor_email,
            "action": action,
            "target": target,
            "outcome": outcome,
            "old": old,
            "new": new,
            "detail": detail,
            "client_ip": client_ip,
            "ts": datetime.now(timezone.utc),
        }
    )


async def list_entries(
    *, limit: int = 50, before: datetime | None = None, action: str | None = None
) -> list[Record]:
    """Newest-first keyset pagination (`before` = the last seen ts)."""
    query: Record = {}
    if before is not None:
        query["ts"] = {"$lt": before}
    if action:
        query["action"] = action
    cursor = (
        get_db().admin_audit_log.find(query).sort("ts", -1).limit(max(1, min(limit, 200)))
    )
    return [_with_utc_ts(doc) async for doc in cursor]


def _with_utc_ts(doc: Record) -> Record:
    """The row with its ``ts`` marked UTC (stored UTC, read back without a zone), so the audit
    screen's "When" column carries its offset instead of an unlabelled time (release check, 7 Nov 2026)."""
    ts = doc.get("ts")
    if isinstance(ts, datetime) and ts.tzinfo is None:
        return {**doc, "ts": ts.replace(tzinfo=timezone.utc)}
    return doc
