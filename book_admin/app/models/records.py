"""Untrusted records by their shape: Mongo documents and PenMyBook's JSON replies.

A stored document or a reply from another service is not what its type says until it is checked.
These are the types the admin service reads them as, and the few readers that narrow one field.
"""

from __future__ import annotations

from collections.abc import Mapping

from motor.motor_asyncio import AsyncIOMotorClient, AsyncIOMotorDatabase

# One Mongo document or one JSON object, read as plain values (never as a typed model).
type Record = dict[str, object]

type MongoClient = AsyncIOMotorClient[Record]
type MongoDatabase = AsyncIOMotorDatabase[Record]


def text(value: object, default: str = "") -> str:
    """The value when it is text; ``default`` otherwise (missing, ``null``, a number, a list)."""
    return value if isinstance(value, str) else default


def record(value: object) -> Record | None:
    """A copy of the value when it is a JSON object / document; None otherwise."""
    if not isinstance(value, Mapping):
        return None
    return {str(key): item for key, item in value.items()}


def whole_number(value: object) -> int | None:
    """The value when it is a whole number (``3`` or ``3.0``); None otherwise. A bool is not a number."""
    if isinstance(value, bool):
        return None
    if isinstance(value, int):
        return value
    if isinstance(value, float) and value.is_integer():
        return int(value)
    return None
