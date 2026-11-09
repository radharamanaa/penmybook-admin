"""MongoDB connection and client setup (async only — admin has no checkpointer).

Primary client (`get_db`) serves admin_users / admin_audit_log on
``MONGODB_DB_NAME`` (prod: ``bookforge_admin``). Operations reads of books /
generation_tasks / active_generations go through ``get_app_db()`` — same
primary URI, pinned to ``APP_MONGODB_DB_NAME`` (``bookforge``). That does
**not** put ``admin_users`` on bookforge.

A SECOND Motor client (`get_feedback_db`) is pinned to the app DB with
feedback-scoped creds — least privilege for feedback triage. That user is
DENIED on ``bookforge.books``; never reuse it for Operations counts.
"""

from motor.motor_asyncio import AsyncIOMotorClient

from app.config.settings import settings
from app.models.records import MongoClient, MongoDatabase, Record

client: MongoClient | None = None
feedback_client: MongoClient | None = None


def get_motor_client() -> MongoClient:
    global client
    if client is None:
        # Explicit timeouts (Motor defaults serverSelectionTimeoutMS to 30s) so an
        # unreachable Mongo fails fast instead of stalling a uvicorn worker for 30s
        # on the first /admin/* request. Matches the other services' client setup.
        client = AsyncIOMotorClient[Record](
            settings.MONGODB_URL,
            serverSelectionTimeoutMS=5000,
            connectTimeoutMS=5000,
        )
    return client


def get_db() -> MongoDatabase:
    """Get the async MongoDB database instance (admin / analytics primary)."""
    return get_motor_client()[settings.MONGODB_DB_NAME]


def get_feedback_motor_client() -> MongoClient:
    """Motor client for the feedback-scoped DocumentDB user.

    Falls back to ``MONGODB_URL`` when ``FEEDBACK_MONGODB_URL`` is empty (local
    docker-compose). Production MUST set the scoped URL via SSM.

    ``tz_aware``: the curator stores feedback times in UTC; read back naive they reach the SPA with no
    zone and ``new Date()`` reads them as the browser's local time (hours off outside UTC).
    """
    global feedback_client
    if feedback_client is None:
        url = settings.FEEDBACK_MONGODB_URL or settings.MONGODB_URL
        feedback_client = AsyncIOMotorClient[Record](
            url,
            serverSelectionTimeoutMS=5000,
            connectTimeoutMS=5000,
            tz_aware=True,
        )
    return feedback_client


def get_app_db() -> MongoDatabase:
    """App DB (`bookforge`) for books / generation_tasks / active_generations.

    Primary admin URI (``MONGODB_URL``) pinned to ``APP_MONGODB_DB_NAME``.
    Do **not** use the feedback-scoped client — that user cannot read books.
    Do **not** put ``admin_users`` on bookforge — that stays on ``get_db()``.
    """
    return get_motor_client()[settings.APP_MONGODB_DB_NAME]


def get_feedback_db() -> MongoDatabase:
    """App DB (`bookforge`) via the feedback-scoped client — NOT ``get_app_db()``."""
    return get_feedback_motor_client()[settings.APP_MONGODB_DB_NAME]


def close_db() -> None:
    global client, feedback_client
    if client is not None:
        client.close()
        client = None
    if feedback_client is not None:
        feedback_client.close()
        feedback_client = None
