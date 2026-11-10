"""Bugs found while typing book_admin without ``Any`` (7 Nov 2026).

Each test pins one wrong shape the old code did not survive: a reply from PenMyBook that is not a
JSON object, a stored field that is not the type the code assumed, a number JSON cannot carry, and
two Mongo reads that lost information (a counter written by racing requests, a UTC timestamp read
back without its zone).
"""

from __future__ import annotations

import asyncio
from collections.abc import Awaitable, Callable, Iterator, Mapping
from contextlib import AbstractContextManager
from datetime import datetime, timezone
from unittest.mock import AsyncMock, MagicMock, patch

import bson
import httpx
import jwt
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from api.routers.admin_config import router as admin_config_router
from api.routers.analytics_proxy import router as analytics_router
from api.routers.auth import router as auth_router
from app.config.settings import settings
from app.db import mongo as mongo_mod
from app.db.repositories import admin_users_repo, generation_stats_repo
from app.services import curator_push
from app.services.auth import issue_token
from app.services.curator_push import CuratorPushError

_UUID = "11111111-2222-4333-8444-555555555555"
_ADMIN_DOC: dict[str, object] = {"admin_uuid": _UUID, "email": "admin@x", "role": "admin", "token_version": 0}


@pytest.fixture
def admin_lookup() -> Iterator[None]:
    with patch("app.services.auth.admin_users_repo.get_by_uuid", new=AsyncMock(return_value=_ADMIN_DOC)):
        yield


def _auth() -> dict[str, str]:
    token = issue_token(admin_uuid=_UUID, email="admin@x", token_version=0, role="admin")
    return {"Authorization": f"Bearer {token}"}


def _curator_answers(response: httpx.Response) -> AbstractContextManager[object]:
    """Patch the httpx client the service builds so every request gets ``response``."""
    real_client = httpx.AsyncClient

    def _client(**kwargs: object) -> httpx.AsyncClient:
        return real_client(transport=httpx.MockTransport(lambda _request: response))

    return patch("httpx.AsyncClient", new=_client)


# ───────────────────────── replies from PenMyBook ─────────────────────────


@pytest.mark.parametrize("error_body", [["not", "an", "object"], "just text", 42])
async def test_a_refusal_whose_body_is_json_but_not_an_object_is_still_a_push_error(error_body: object) -> None:
    """Before: ``resp.json().get`` raised AttributeError, so the route answered 500, not 502/422."""
    with _curator_answers(httpx.Response(422, json=error_body)):
        with pytest.raises(CuratorPushError) as raised:
            await curator_push.get_config()
    assert raised.value.status_code == 422


@pytest.mark.parametrize(
    "reply",
    [httpx.Response(200, text="<html>proxy page</html>"), httpx.Response(200, json=["a", "list"])],
)
async def test_a_confirmed_reply_that_is_not_a_json_object_is_a_push_error(reply: httpx.Response) -> None:
    """Before: a non-JSON 200 raised JSONDecodeError and a JSON list reached callers that call ``.get``."""
    with _curator_answers(reply):
        with pytest.raises(CuratorPushError):
            await curator_push.get_config()


def test_the_analytics_proxy_answers_502_when_penmybook_sends_something_that_is_not_json(admin_lookup: None) -> None:
    """Before: ``resp.json()`` raised on a non-JSON 200 and the route answered 500."""
    app = FastAPI()
    app.include_router(analytics_router, prefix="/admin")
    with _curator_answers(httpx.Response(200, text="<html>gateway</html>")):
        answer = TestClient(app, raise_server_exceptions=False).get("/admin/analytics/live", headers=_auth())
    assert answer.status_code == 502


# ───────────────────────── admin input that JSON cannot carry ─────────────────────────


@pytest.mark.parametrize("number", ["NaN", "Infinity", "-Infinity"])
def test_a_knob_value_that_is_not_a_finite_number_is_refused_with_422(admin_lookup: None, number: str) -> None:
    """Python's JSON reader accepts NaN/Infinity; httpx then refuses to send them (ValueError, not an
    httpx error), so the old route answered 500 instead of telling the operator the value is invalid."""
    app = FastAPI()
    app.include_router(admin_config_router, prefix="/admin")
    with _curator_answers(httpx.Response(200, json={"applied": {}})), patch(
        "api.routers.admin_config.admin_audit_repo.record", new=AsyncMock()
    ) as audited:
        answer = TestClient(app, raise_server_exceptions=False).put(
            "/admin/config/tiers",
            content=f'{{"values": {{"MAX_CHAPTERS": {number}}}}}',
            headers={**_auth(), "Content-Type": "application/json"},
        )
    assert answer.status_code == 422
    audited.assert_not_awaited()


# ───────────────────────── stored admin records ─────────────────────────


def test_a_login_against_an_account_with_no_password_hash_is_a_plain_401() -> None:
    """Before: ``None.encode`` raised AttributeError (only ValueError/TypeError were caught) → 500."""
    app = FastAPI()
    app.include_router(auth_router, prefix="/admin/auth")
    user = {**_ADMIN_DOC, "password_hash": None, "failed_login_attempts": 0, "locked_until": None}
    with patch("api.routers.auth.admin_users_repo.get_by_email", new=AsyncMock(return_value=user)), patch(
        "api.routers.auth.admin_users_repo.record_failed_login", new=AsyncMock()
    ), patch("api.routers.auth.admin_audit_repo.record", new=AsyncMock()):
        answer = TestClient(app, raise_server_exceptions=False).post(
            "/admin/auth/login", json={"email": "admin@x", "password": "whatever"}
        )
    assert answer.status_code == 401


def test_a_signed_token_whose_version_is_not_a_number_is_rejected_with_401() -> None:
    """Before: ``int("x")`` raised ValueError inside require_admin → 500."""
    app = FastAPI()
    app.include_router(auth_router, prefix="/admin/auth")
    now = int(datetime.now(timezone.utc).timestamp())
    token = jwt.encode(
        {"sub": _UUID, "role": "admin", "ver": "x", "aud": settings.ADMIN_JWT_AUDIENCE,
         "iss": settings.ADMIN_JWT_ISSUER, "iat": now, "exp": now + 60},
        settings.ADMIN_JWT_SECRET,
        algorithm="HS256",
    )
    with patch("app.services.auth.admin_users_repo.get_by_uuid", new=AsyncMock(return_value=_ADMIN_DOC)), patch(
        "api.routers.auth.admin_users_repo.bump_token_version", new=AsyncMock()
    ), patch("api.routers.auth.admin_audit_repo.record", new=AsyncMock()):
        answer = TestClient(app, raise_server_exceptions=False).post(
            "/admin/auth/logout", headers={"Authorization": f"Bearer {token}"}
        )
    assert answer.status_code == 401


class _RacingAdminUsers:
    """A fake ``admin_users`` collection whose reads and writes yield to the event loop, so two
    failed logins that arrive together interleave the way they do on a real server."""

    def __init__(self) -> None:
        self.doc: dict[str, object] = {"email": "admin@x", "failed_login_attempts": 0, "locked_until": None}

    async def find_one(self, _query: dict[str, object]) -> dict[str, object]:
        await asyncio.sleep(0)
        return dict(self.doc)

    async def find_one_and_update(
        self, _query: dict[str, object], update: dict[str, dict[str, object]], **_kwargs: object
    ) -> dict[str, object]:
        await asyncio.sleep(0)
        self._apply(update)
        return dict(self.doc)

    async def update_one(self, _query: dict[str, object], update: dict[str, dict[str, object]]) -> None:
        await asyncio.sleep(0)
        self._apply(update)

    def _apply(self, update: dict[str, dict[str, object]]) -> None:
        for field, step in update.get("$inc", {}).items():
            current = self.doc.get(field, 0)
            assert isinstance(current, int) and isinstance(step, int)
            self.doc[field] = current + step
        self.doc.update(update.get("$set", {}))


async def test_failed_logins_that_arrive_together_are_all_counted() -> None:
    """Before: read-count-then-write lost every increment but one when attempts raced, so parallel
    guesses never reached the lockout ceiling. Now the count is one atomic ``$inc``."""
    users = _RacingAdminUsers()
    db = MagicMock()
    db.admin_users = users
    with patch.object(admin_users_repo, "get_db", return_value=db), patch.object(
        settings, "ADMIN_LOGIN_MAX_FAILURES", 100
    ):
        await asyncio.gather(*(admin_users_repo.record_failed_login("admin@x") for _ in range(3)))
    assert users.doc["failed_login_attempts"] == 3


async def test_racing_failed_logins_still_trip_the_lock_at_the_ceiling() -> None:
    users = _RacingAdminUsers()
    db = MagicMock()
    db.admin_users = users
    with patch.object(admin_users_repo, "get_db", return_value=db), patch.object(
        settings, "ADMIN_LOGIN_MAX_FAILURES", 3
    ):
        await asyncio.gather(*(admin_users_repo.record_failed_login("admin@x") for _ in range(3)))
    assert isinstance(users.doc["locked_until"], datetime)
    assert users.doc["failed_login_attempts"] == 0


# ───────────────────────── reads of the shared app database ─────────────────────────


def test_feedback_times_are_read_back_as_utc() -> None:
    """The curator stores ``created_at`` as UTC. Read back naive, FastAPI sends it with no zone and the
    SPA's ``new Date()`` reads it as LOCAL time — 5h30 early in India. The feedback client must keep
    the zone."""
    original = mongo_mod.feedback_client
    mongo_mod.feedback_client = None
    try:
        codec_options = mongo_mod.get_feedback_motor_client().codec_options
    finally:
        mongo_mod.close_db()
        mongo_mod.feedback_client = original
    stored = datetime(2026, 11, 7, 10, 0, tzinfo=timezone.utc)
    read_back = bson.decode(bson.encode({"created_at": stored}), codec_options=codec_options)["created_at"]
    assert isinstance(read_back, datetime) and read_back.tzinfo is not None
    assert read_back == stored


class _Rows:
    def __init__(self, rows: list[dict[str, object]]) -> None:
        self._rows = rows

    async def to_list(self, length: int | None = None) -> list[dict[str, object]]:
        return self._rows


async def test_a_book_status_that_is_not_text_does_not_break_the_status_panel() -> None:
    """Before: a non-text ``status`` (e.g. a number written by a bad migration) went into
    ``counts_by_status`` and AdminStatus (dict[str, int]) refused it → /admin/status 500."""
    db = MagicMock()
    db.books.aggregate = MagicMock(return_value=_Rows([{"_id": "completed", "count": 3}, {"_id": 7, "count": 1}]))
    db.active_generations.find_one = AsyncMock(return_value={"_id": "counter", "count": 1})
    db.generation_tasks.count_documents = AsyncMock(side_effect=[0, 0])
    with patch.object(generation_stats_repo, "get_app_db", return_value=db):
        counts = await generation_stats_repo.get_status_counts()
    assert counts["counts_by_status"] == {"completed": 3}


class _FilteringAdminUsers(_RacingAdminUsers):
    """Honours a ``failed_login_attempts: {"$gte": n}`` filter on update_one, and runs ``between`` right
    after the ``$inc`` (before the lock write), to script a successful login landing there."""

    def __init__(self, between: Callable[[], Awaitable[None]] | None = None) -> None:
        super().__init__()
        self._between = between

    async def find_one_and_update(
        self, query: dict[str, object], update: dict[str, dict[str, object]], **kwargs: object
    ) -> dict[str, object]:
        after = await super().find_one_and_update(query, update, **kwargs)
        if self._between is not None:
            await self._between()
        return after

    async def update_one(self, query: dict[str, object], update: dict[str, dict[str, object]]) -> None:
        bound = query.get("failed_login_attempts")
        if isinstance(bound, dict):
            floor = bound.get("$gte")
            current = self.doc.get("failed_login_attempts", 0)
            assert isinstance(floor, int) and isinstance(current, int)
            if current < floor:
                return
        await super().update_one(query, update)


async def test_a_successful_login_between_the_count_and_the_lock_is_not_locked_out() -> None:
    """External review M2: the failure that reached the ceiling used to lock the account even after a
    correct password had reset the count in between."""
    users = _FilteringAdminUsers()

    async def correct_password_logs_in() -> None:
        users.doc.update({"failed_login_attempts": 0, "locked_until": None})

    users._between = correct_password_logs_in
    users.doc["failed_login_attempts"] = 2
    db = MagicMock()
    db.admin_users = users
    with patch.object(admin_users_repo, "get_db", return_value=db), patch.object(
        settings, "ADMIN_LOGIN_MAX_FAILURES", 3
    ):
        await admin_users_repo.record_failed_login("admin@x")
    assert users.doc["locked_until"] is None


async def test_the_ceiling_still_locks_with_the_filter() -> None:
    users = _FilteringAdminUsers()
    users.doc["failed_login_attempts"] = 2
    db = MagicMock()
    db.admin_users = users
    with patch.object(admin_users_repo, "get_db", return_value=db), patch.object(
        settings, "ADMIN_LOGIN_MAX_FAILURES", 3
    ):
        await admin_users_repo.record_failed_login("admin@x")
    assert isinstance(users.doc["locked_until"], datetime)
    assert users.doc["failed_login_attempts"] == 0


async def test_audit_times_are_sent_with_their_utc_offset() -> None:
    """Release check, 7 Nov 2026: the audit log's stored UTC ts came back without a zone and the
    screen showed it unlabelled; it now carries +00:00."""
    from app.db.repositories import admin_audit_repo

    naive = datetime(2026, 11, 7, 10, 0)

    class _Cursor:
        def sort(self, *_args: object) -> "_Cursor":
            return self

        def limit(self, *_args: object) -> "_Cursor":
            return self

        def __aiter__(self) -> "_Cursor":
            self._rows = iter([{"ts": naive, "action": "login"}])
            return self

        async def __anext__(self) -> dict[str, object]:
            try:
                return next(self._rows)
            except StopIteration:
                raise StopAsyncIteration from None

    db = MagicMock()
    db.admin_audit_log.find.return_value = _Cursor()
    with patch.object(admin_audit_repo, "get_db", return_value=db):
        rows = await admin_audit_repo.list_entries()
    assert rows[0]["ts"] == naive.replace(tzinfo=timezone.utc)
    assert isinstance(rows[0]["ts"], datetime) and rows[0]["ts"].tzinfo is not None


class _TextCountAdminUsers(_RacingAdminUsers):
    """Refuses ``$inc`` on a non-numeric count, as Mongo does."""

    async def find_one_and_update(
        self, query: dict[str, object], update: dict[str, dict[str, object]], **kwargs: object
    ) -> dict[str, object]:
        if "$inc" in update and not isinstance(self.doc.get("failed_login_attempts"), int):
            from pymongo.errors import OperationFailure

            raise OperationFailure("Cannot apply $inc to a value of non-numeric type string", code=14)
        return await super().find_one_and_update(query, update, **kwargs)

    async def find_one(self, _query: dict[str, object], *_args: object) -> dict[str, object]:
        return dict(self.doc)


@pytest.mark.parametrize(("stored", "expected"), [("2", 3), ("junk", 1)])
async def test_a_failure_count_stored_as_text_is_repaired_not_a_500(stored: str, expected: int) -> None:
    """Code review, 7 Nov 2026: the atomic $inc refuses a text count, so every failed login on that
    account was a 500 and the lockout never tripped. The count is repaired as a number."""
    users = _TextCountAdminUsers()
    users.doc["failed_login_attempts"] = stored
    db = MagicMock()
    db.admin_users = users
    with patch.object(admin_users_repo, "get_db", return_value=db), patch.object(
        settings, "ADMIN_LOGIN_MAX_FAILURES", 100
    ):
        await admin_users_repo.record_failed_login("admin@x")
    assert users.doc["failed_login_attempts"] == expected


async def test_a_text_count_at_the_ceiling_still_locks() -> None:
    users = _TextCountAdminUsers()
    users.doc["failed_login_attempts"] = "2"
    db = MagicMock()
    db.admin_users = users
    with patch.object(admin_users_repo, "get_db", return_value=db), patch.object(
        settings, "ADMIN_LOGIN_MAX_FAILURES", 3
    ):
        await admin_users_repo.record_failed_login("admin@x")
    assert isinstance(users.doc["locked_until"], datetime)


class _FailingOverAdminUsers(_RacingAdminUsers):
    """The ``$inc`` fails for a reason that is not the stored type (a failover)."""

    async def find_one_and_update(
        self, query: dict[str, object], update: dict[str, dict[str, object]], **kwargs: object
    ) -> dict[str, object]:
        from pymongo.errors import OperationFailure

        raise OperationFailure("not primary", code=10107)


async def test_a_failover_during_a_failed_login_never_resets_the_count() -> None:
    """Second external review R2 (8 Nov 2026): any OperationFailure took the repair path, which
    rewrote a healthy count of 4 to 1. Only the type-mismatch refusal is repaired now."""
    from pymongo.errors import OperationFailure

    users = _FailingOverAdminUsers()
    users.doc["failed_login_attempts"] = 4
    db = MagicMock()
    db.admin_users = users
    with patch.object(admin_users_repo, "get_db", return_value=db), patch.object(
        settings, "ADMIN_LOGIN_MAX_FAILURES", 100
    ), pytest.raises(OperationFailure):
        await admin_users_repo.record_failed_login("admin@x")
    assert users.doc["failed_login_attempts"] == 4



class _MongoLikeAdminUsers:
    """A fake ``admin_users`` that honours the query filter the way Mongo does for the shapes the
    lockout uses (exact value, ``$gte``, ``$type`` double/decimal inside ``$or``), accepts ``$inc``
    on any number (NaN and infinity included) and refuses it on anything else with code 14. Test
    audit, 10 Nov 2026: the earlier fakes ignored the filter, so a compare-and-set was never tested."""

    def __init__(self, stored: object) -> None:
        self.doc: dict[str, object] = {"email": "admin@x", "failed_login_attempts": stored, "locked_until": None}
        self.before_cas: "Callable[[], None] | None" = None

    def _matches(self, query: Mapping[str, object]) -> bool:
        for field, wanted in query.items():
            if field == "$or":
                assert isinstance(wanted, list)
                if not any(self._matches(branch) for branch in wanted):
                    return False
                continue
            value = self.doc.get(field)
            if isinstance(wanted, dict) and "$gte" in wanted:
                bound = wanted["$gte"]
                assert isinstance(bound, int)
                if not (isinstance(value, (int, float)) and not isinstance(value, bool) and value >= bound):
                    return False
            elif isinstance(wanted, dict) and "$type" in wanted:
                if not (wanted["$type"] == "double" and isinstance(value, float)):
                    return False
            elif value != wanted or isinstance(value, bool) != isinstance(wanted, bool):
                return False
        return True

    async def find_one(self, query: Mapping[str, object], *_args: object) -> "dict[str, object] | None":
        return dict(self.doc) if self._matches(query) else None

    async def find_one_and_update(
        self, query: Mapping[str, object], update: Mapping[str, Mapping[str, object]], **_kwargs: object
    ) -> "dict[str, object] | None":
        if "$set" in update and "failed_login_attempts" in query and self.before_cas is not None:
            self.before_cas()  # another request moves the count on between the read and the write
            self.before_cas = None
        if not self._matches(query):
            return None
        self._apply(update)
        return dict(self.doc)

    async def update_one(self, query: Mapping[str, object], update: Mapping[str, Mapping[str, object]]) -> None:
        if self._matches(query):
            self._apply(update)

    def _apply(self, update: Mapping[str, Mapping[str, object]]) -> None:
        from pymongo.errors import OperationFailure

        for field, step in update.get("$inc", {}).items():
            current = self.doc.get(field, 0)
            if not isinstance(current, (int, float)) or isinstance(current, bool):
                raise OperationFailure("Cannot apply $inc to a value of non-numeric type", code=14)
            assert isinstance(step, int)
            self.doc[field] = current + step
        self.doc.update(update.get("$set", {}))


async def _one_failed_login(users: _MongoLikeAdminUsers, ceiling: int) -> None:
    db = MagicMock()
    db.admin_users = users
    with patch.object(admin_users_repo, "get_db", return_value=db), patch.object(
        settings, "ADMIN_LOGIN_MAX_FAILURES", ceiling
    ):
        await admin_users_repo.record_failed_login("admin@x")


@pytest.mark.parametrize(
    ("stored", "expected"),
    [(2.5, 3), (float("nan"), 1), (float("inf"), 1), (-4.5, 1), ("²", 1), (None, 1), ("junk", 1), (" 7 ", 8)],
)
async def test_a_stored_count_that_is_not_a_whole_number_becomes_a_count(stored: object, expected: int) -> None:
    """Test audit, 10 Nov 2026: ``$inc`` accepts 2.5, NaN and infinity, so they came back still not
    a count and the lockout could never trip; ``"²".isdigit()`` is True but ``int("²")`` raised (a
    500 on every failed login). Each is now rewritten as a whole count that includes this failure."""
    users = _MongoLikeAdminUsers(stored)
    await _one_failed_login(users, ceiling=100)
    count = users.doc["failed_login_attempts"]
    assert count == expected and isinstance(count, int) and not isinstance(count, bool)


@pytest.mark.parametrize(("stored", "ceiling"), [(2.5, 3), (float("nan"), 1), ("2", 3)])
async def test_a_repaired_count_at_the_ceiling_locks_and_resets(stored: object, ceiling: int) -> None:
    users = _MongoLikeAdminUsers(stored)
    await _one_failed_login(users, ceiling=ceiling)
    assert isinstance(users.doc["locked_until"], datetime)
    assert users.doc["failed_login_attempts"] == 0


async def test_a_repair_that_loses_the_race_counts_this_failure_on_the_newer_value() -> None:
    """The compare-and-set misses when another request repaired the count first: this failure is
    then added with an ordinary ``$inc`` on the newer value, never written over it."""
    users = _MongoLikeAdminUsers("junk")

    def someone_repaired_it() -> None:
        users.doc["failed_login_attempts"] = 5

    users.before_cas = someone_repaired_it
    await _one_failed_login(users, ceiling=100)
    assert users.doc["failed_login_attempts"] == 6
