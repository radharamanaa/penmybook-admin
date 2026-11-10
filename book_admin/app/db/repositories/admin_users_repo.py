"""Repository for the `admin_users` collection (closed set, no self-signup).

Document shape (decision log D16):
    {
        "_id": ObjectId,                  # Mongo-internal
        "admin_uuid": "<uuid4 str>",      # stable identity; JWT `sub`
        "email": "ops@example.com",
        "password_hash": "<bcrypt>",
        "role": "admin",
        "token_version": 0,               # bump = revoke all outstanding tokens
        "failed_login_attempts": 0,       # D7 lockout counters (persistent)
        "locked_until": datetime | None,
        "created_at": datetime,
    }
"""

from __future__ import annotations

import math
import uuid
from datetime import datetime, timedelta, timezone

from pymongo import ReturnDocument
from pymongo.errors import OperationFailure

from app.config.settings import settings
from app.db.mongo import get_db
from app.models.records import Record, whole_number


async def get_by_email(email: str) -> Record | None:
    db = get_db()
    return await db.admin_users.find_one({"email": email})


async def get_by_uuid(admin_uuid: str) -> Record | None:
    db = get_db()
    return await db.admin_users.find_one({"admin_uuid": admin_uuid})


async def list_admins() -> list[Record]:
    db = get_db()
    cursor = db.admin_users.find(
        {}, {"password_hash": 0}
    ).sort("created_at", 1)
    return [doc async for doc in cursor]


async def count_admins() -> int:
    db = get_db()
    return int(await db.admin_users.count_documents({}))


async def upsert_admin(email: str, password_hash: str, role: str = "admin") -> None:
    """Idempotently create/refresh an admin user. Used by the seed script.

    Re-seeding an existing admin refreshes the password hash but does NOT reset
    identity (admin_uuid) — audit history stays attached to the same UUID.
    """
    db = get_db()
    await db.admin_users.update_one(
        {"email": email},
        {
            "$set": {"password_hash": password_hash, "role": role},
            "$setOnInsert": {
                "admin_uuid": str(uuid.uuid4()),
                "token_version": 0,
                "failed_login_attempts": 0,
                "locked_until": None,
                "created_at": datetime.now(timezone.utc),
            },
        },
        upsert=True,
    )


async def create_admin(email: str, password_hash: str) -> Record:
    """Create a new admin (portal CRUD). Fails if the email already exists."""
    db = get_db()
    existing = await db.admin_users.find_one({"email": email})
    if existing is not None:
        raise ValueError("admin with this email already exists")
    doc: Record = {
        "admin_uuid": str(uuid.uuid4()),
        "email": email,
        "password_hash": password_hash,
        "role": "admin",
        "token_version": 0,
        "failed_login_attempts": 0,
        "locked_until": None,
        "created_at": datetime.now(timezone.utc),
    }
    await db.admin_users.insert_one(doc)
    doc.pop("password_hash", None)
    return doc


async def delete_admin(admin_uuid: str) -> bool:
    """Remove an admin. The LAST admin can never be removed (lockout guard).

    Atomicity note: the count-then-delete window is acceptable on this surface —
    admin CRUD is a 2-operator, low-write path, and the failure mode (a delete
    racing another delete) still leaves ≥0 admins only if both reads saw >1;
    the seed script can always restore access.
    """
    db = get_db()
    total = await db.admin_users.count_documents({})
    if total <= 1:
        raise ValueError("cannot remove the last admin account")
    result = await db.admin_users.delete_one({"admin_uuid": admin_uuid})
    return result.deleted_count == 1


async def reset_password(admin_uuid: str, password_hash: str) -> bool:
    """Set a new password hash and revoke all outstanding tokens for the admin."""
    result = await get_db().admin_users.update_one(
        {"admin_uuid": admin_uuid},
        {
            "$set": {
                "password_hash": password_hash,
                "failed_login_attempts": 0,
                "locked_until": None,
            },
            "$inc": {"token_version": 1},
        },
    )
    return result.matched_count == 1


async def bump_token_version(admin_uuid: str) -> None:
    """Revoke every outstanding token for the admin (logout / removal hygiene)."""
    await get_db().admin_users.update_one(
        {"admin_uuid": admin_uuid}, {"$inc": {"token_version": 1}}
    )


# ───────────────────────── login lockout (D7) ─────────────────────────


def is_locked(user: Record, now: datetime | None = None) -> bool:
    locked_until = user.get("locked_until")
    if locked_until is None:
        return False
    if not isinstance(locked_until, datetime):
        # Only this module writes the field (a datetime or None). Anything else is a damaged
        # record: refuse the login loudly rather than guess whether the account is locked.
        raise TypeError(f"admin_users.locked_until is {type(locked_until).__name__}, not a datetime")
    now = now or datetime.now(timezone.utc)
    if locked_until.tzinfo is None:
        locked_until = locked_until.replace(tzinfo=timezone.utc)
    return locked_until > now


_TYPE_MISMATCH = 14  # Mongo: "Cannot apply $inc to a value of non-numeric type"


async def _repair_failure_count(email: str) -> Record | None:
    """A stored count that is not a number, as ``$inc`` found it: rewrite it as a real number (the
    count a whole-number text held, else 0) plus this failure, so the lockout still trips (code
    review, 7 Nov 2026; old read-then-int() took a "2"). Compare-and-set on the value read, so a
    concurrent repair or increment is never overwritten; if it moved on, count this failure with
    the ordinary ``$inc`` (second external review R2)."""
    db = get_db()
    current = await db.admin_users.find_one({"email": email}, {"failed_login_attempts": 1})
    if current is None:
        return None
    stored = current.get("failed_login_attempts")
    if isinstance(stored, int) and not isinstance(stored, bool):
        # Already a number: someone repaired it meanwhile; count this failure normally.
        return await db.admin_users.find_one_and_update(
            {"email": email}, {"$inc": {"failed_login_attempts": 1}}, return_document=ReturnDocument.AFTER,
        )
    text = stored.strip() if isinstance(stored, str) else ""
    # isascii + isdecimal: "²".isdigit() is True but int("²") raises (test audit, 10 Nov 2026).
    count = int(text) if text.isascii() and text.isdecimal() else 0
    repaired = await db.admin_users.find_one_and_update(
        {"email": email, "failed_login_attempts": stored},
        {"$set": {"failed_login_attempts": count + 1}},
        return_document=ReturnDocument.AFTER,
    )
    if repaired is not None:
        return repaired
    return await db.admin_users.find_one_and_update(
        {"email": email}, {"$inc": {"failed_login_attempts": 1}}, return_document=ReturnDocument.AFTER,
    )


async def _normalise_counted_failure(email: str, counted: object) -> Record | None:
    """``$inc`` already counted this failure on a stored number that is not a whole count (2.5, NaN,
    infinity): set it to the whole part, or 1 when it has none. Compare-and-set on the value read
    (NaN never equals itself in a query, so a non-finite value is matched by type); if the count
    moved on meanwhile, the newer document is returned unchanged."""
    if isinstance(counted, float) and math.isfinite(counted):
        count = max(int(counted), 1)
        match: dict[str, object] = {"failed_login_attempts": counted}
    else:
        count = 1
        # Matched by type: NaN never equals itself. Only "double" (DocumentDB support for "decimal"
        # is unproven, and an unsupported query would turn every failed login into a 500).
        match = {"failed_login_attempts": {"$type": "double"}}
    db = get_db()
    repaired = await db.admin_users.find_one_and_update(
        {"email": email, **match},
        {"$set": {"failed_login_attempts": count}},
        return_document=ReturnDocument.AFTER,
    )
    if repaired is not None:
        return repaired
    return await db.admin_users.find_one({"email": email}, {"failed_login_attempts": 1, "locked_until": 1})


async def record_failed_login(email: str) -> None:
    """Increment the failure counter; trip the lock at the configured ceiling.

    The count is one atomic ``$inc``: a read-then-write lost the increments of failed logins that
    arrived together, so parallel guesses never reached the ceiling.
    """
    db = get_db()
    try:
        user = await db.admin_users.find_one_and_update(
            {"email": email},
            {"$inc": {"failed_login_attempts": 1}},
            return_document=ReturnDocument.AFTER,
        )
    except OperationFailure as exc:
        # Only Mongo's "not a number" refusal is repaired (second external review R2, 8 Nov 2026:
        # a failover or timeout is also an OperationFailure and must stay an error, never reset a
        # healthy count).
        if exc.code != _TYPE_MISMATCH:
            raise
        user = await _repair_failure_count(email)
    if user is None:
        return  # unknown email — nothing to lock (response is the same 401)
    failures = whole_number(user.get("failed_login_attempts"))
    if failures is None:
        # $inc accepts any number, so a stored 2.5, NaN or infinity came back still not a count and
        # the lockout could never trip (test audit, 10 Nov 2026): rewrite it as one.
        user = await _normalise_counted_failure(email, user.get("failed_login_attempts"))
        failures = whole_number(user.get("failed_login_attempts")) if user is not None else None
    if failures is None or failures < settings.ADMIN_LOGIN_MAX_FAILURES:
        return
    # The lock applies only while the count is still at the ceiling: a successful login that reset it
    # between the two writes must not be locked out afterwards (external review M2, 7 Nov 2026).
    await db.admin_users.update_one(
        {"email": email, "failed_login_attempts": {"$gte": settings.ADMIN_LOGIN_MAX_FAILURES}},
        {
            "$set": {
                "locked_until": datetime.now(timezone.utc)
                + timedelta(minutes=settings.ADMIN_LOGIN_LOCKOUT_MIN),
                "failed_login_attempts": 0,
            }
        },
    )


async def record_successful_login(email: str) -> None:
    await get_db().admin_users.update_one(
        {"email": email},
        {"$set": {"failed_login_attempts": 0, "locked_until": None}},
    )
