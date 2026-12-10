from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from unittest.mock import AsyncMock, patch

from fastapi import FastAPI
from fastapi.testclient import TestClient
import pytest

from api.routers.penchat import router
from app.db.repositories import penchat_repo
from app.services.auth import issue_token

_UUID = "11111111-2222-4333-8444-555555555555"


def _app() -> FastAPI:
    app = FastAPI()
    app.include_router(router, prefix="/admin")
    return app


def _auth() -> dict[str, str]:
    token = issue_token(admin_uuid=_UUID, email="admin@example.test", token_version=0)
    return {"Authorization": f"Bearer {token}"}


def test_penchat_triage_routes_require_admin_authentication() -> None:
    client = TestClient(_app())
    assert client.get("/admin/penchat/feedback/list").status_code == 401
    assert client.get("/admin/penchat/unmet-requests/list").status_code == 401
    assert client.get("/admin/penchat/scene-costs").status_code == 401


def test_pencreate_scene_cost_route_returns_aggregate() -> None:
    response_data = {
        "product": "pencreate",
        "chats": 3,
        "ai_picture_tokens": {"llm_input_tokens": 12, "image_output_tokens": 4},
        "illustration_input_tokens": 20,
        "illustration_cached_input_tokens": 5,
        "illustration_cache_write_tokens": 2,
        "illustration_output_tokens": 8,
        "illustration_model_calls": 1,
    }
    with patch("app.services.auth.admin_users_repo.get_by_uuid", new=AsyncMock(return_value={
        "admin_uuid": _UUID, "email": "admin@example.test", "role": "admin", "token_version": 0,
    })), patch(
        "api.routers.penchat.penchat_repo.pencreate_scene_costs",
        new=AsyncMock(return_value=response_data),
    ) as scene_costs:
        response = TestClient(_app()).get("/admin/penchat/scene-costs", headers=_auth())

    assert response.status_code == 200
    assert response.json() == response_data
    scene_costs.assert_awaited_once_with()


def test_penchat_feedback_route_forwards_filters_and_pagination() -> None:
    response_data = {
        "items": [{"user_id": "author-id", "figure_kind": "molecule", "vote": "down"}],
        "total": 1,
        "page": 2,
        "limit": 10,
        "counts_by_kind": {"molecule": {"up": 3, "down": 1}},
    }
    with patch("app.services.auth.admin_users_repo.get_by_uuid", new=AsyncMock(return_value={
        "admin_uuid": _UUID, "email": "admin@example.test", "role": "admin", "token_version": 0,
    })), patch(
        "api.routers.penchat.penchat_repo.list_figure_feedback",
        new=AsyncMock(return_value=response_data),
    ) as list_feedback:
        response = TestClient(_app()).get(
            "/admin/penchat/feedback/list?page=2&limit=10&vote=down&kind=molecule",
            headers=_auth(),
        )

    assert response.status_code == 200
    assert response.json() == response_data
    list_feedback.assert_awaited_once_with(page=2, limit=10, vote="down", kind="molecule")


def test_penchat_unmet_request_route_forwards_kind_and_pagination() -> None:
    response_data = {
        "items": [{"user_id": "author-id", "kind": "animation", "summary": "Unsupported animation style."}],
        "total": 1,
        "page": 1,
        "limit": 20,
        "counts_by_kind": {"animation": 1},
    }
    with patch("app.services.auth.admin_users_repo.get_by_uuid", new=AsyncMock(return_value={
        "admin_uuid": _UUID, "email": "admin@example.test", "role": "admin", "token_version": 0,
    })), patch(
        "api.routers.penchat.penchat_repo.list_unmet_requests",
        new=AsyncMock(return_value=response_data),
    ) as list_unmet:
        response = TestClient(_app()).get(
            "/admin/penchat/unmet-requests/list?kind=animation",
            headers=_auth(),
        )

    assert response.status_code == 200
    assert response.json() == response_data
    list_unmet.assert_awaited_once_with(page=1, limit=20, kind="animation")


@pytest.mark.parametrize("path", [
    "/admin/penchat/feedback/list?page=100001",
    "/admin/penchat/unmet-requests/list?page=100001",
])
def test_penchat_admin_rejects_pages_above_the_cap(path: str) -> None:
    with patch("app.services.auth.admin_users_repo.get_by_uuid", new=AsyncMock(return_value={
        "admin_uuid": _UUID, "email": "admin@example.test", "role": "admin", "token_version": 0,
    })):
        response = TestClient(_app()).get(path, headers=_auth())

    assert response.status_code == 422


class _Cursor:
    def __init__(self) -> None:
        self.operations: list[tuple[str, object]] = []

    def sort(self, field: str, direction: int) -> "_Cursor":
        self.operations.append(("sort", (field, direction)))
        return self

    def skip(self, count: int) -> "_Cursor":
        self.operations.append(("skip", count))
        return self

    def limit(self, count: int) -> "_Cursor":
        self.operations.append(("limit", count))
        return self

    async def _iterate(self) -> AsyncIterator[dict[str, object]]:
        yield {
            "user_id": "author-id",
            "figure_kind": "diagram",
            "vote": "down",
            "comment": "Label is clipped.",
            "plan": "free",
        }

    def __aiter__(self) -> AsyncIterator[dict[str, object]]:
        return self._iterate()


class _Collection:
    def __init__(self, groups: list[dict[str, object]]) -> None:
        self.groups = groups
        self.query: dict[str, object] | None = None
        self.projection: dict[str, int] | None = None
        self.cursor = _Cursor()

    def aggregate(self, _pipeline: list[dict[str, object]]) -> "_Aggregation":
        return _Aggregation(self.groups)

    async def count_documents(self, query: dict[str, object]) -> int:
        self.query = query
        return 1

    def find(self, query: dict[str, object], projection: dict[str, int]) -> _Cursor:
        self.query = query
        self.projection = projection
        return self.cursor


class _Aggregation:
    def __init__(self, rows: list[dict[str, object]]) -> None:
        self.rows = rows

    async def to_list(self, *, length: int | None) -> list[dict[str, object]]:
        assert length is None
        return self.rows


class _Database:
    def __init__(self, collection: _Collection) -> None:
        self.collection = collection

    def __getitem__(self, _name: str) -> _Collection:
        return self.collection


def test_pencreate_scene_cost_repository_only_aggregates_pencreate_scene_fields() -> None:
    pipeline: list[dict[str, object]] = []
    row: dict[str, object] = {
        "chats": 2,
        "ai_picture_llm_input_tokens": 10,
        "ai_picture_image_output_tokens": 4,
        "illustration_input_tokens": 20,
        "illustration_cached_input_tokens": 5,
        "illustration_cache_write_tokens": 2,
        "illustration_output_tokens": 8,
        "illustration_model_calls": 1,
    }

    class Aggregation:
        async def to_list(self, *, length: int | None) -> list[dict[str, object]]:
            assert length == 1
            return [row]

    class SceneCollection:
        def aggregate(self, stages: list[dict[str, object]]) -> Aggregation:
            pipeline.extend(stages)
            return Aggregation()

    class SceneDatabase:
        def __getitem__(self, name: str) -> SceneCollection:
            assert name == "cogs_ledger"
            return SceneCollection()

    with patch.object(penchat_repo, "get_app_db", return_value=SceneDatabase()):
        result = asyncio.run(penchat_repo.pencreate_scene_costs())

    assert pipeline[0] == {"$match": {"_id": {"$regex": "^penchat:"}, "product": "pencreate"}}
    group = pipeline[1]["$group"]
    assert isinstance(group, dict)
    assert group["illustration_input_tokens"] == {"$sum": "$penchat.scene.illustration.llm.input"}
    assert group["ai_picture_llm_input_tokens"] == {"$sum": "$penchat.scene.ai_picture.image.llm_input_tokens"}
    assert result["chats"] == 2
    assert result["ai_picture_tokens"]["llm_input_tokens"] == 10
    assert result["ai_picture_tokens"]["image_output_tokens"] == 4
    assert result["illustration_model_calls"] == 1


def test_feedback_repository_filters_and_projects_no_author_email() -> None:
    collection = _Collection([
        {"_id": {"figure_kind": "diagram", "vote": "down"}, "count": 2},
        {"_id": {"figure_kind": "molecule", "vote": "up"}, "count": 4},
    ])
    with patch.object(penchat_repo, "get_app_db", return_value=_Database(collection)):
        result = asyncio.run(
            penchat_repo.list_figure_feedback(page=2, limit=10, vote="down", kind="diagram")
        )

    assert result["total"] == 1
    assert result["counts_by_kind"] == {"diagram": {"up": 0, "down": 2}, "molecule": {"up": 4, "down": 0}}
    assert collection.query == {"vote": "down", "figure_kind": "diagram"}
    assert collection.projection is not None
    assert "email" not in collection.projection
    assert collection.cursor.operations == [("sort", ("created_at", -1)), ("skip", 10), ("limit", 10)]
    assert "email" not in result["items"][0]
