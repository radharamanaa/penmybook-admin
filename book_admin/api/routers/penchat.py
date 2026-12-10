"""Read-only PenChat feedback and unmet-request triage."""

from __future__ import annotations

from typing import Literal

from fastapi import APIRouter, Depends, Query

from app.db.repositories import penchat_repo
from app.db.repositories.penchat_repo import FigureFeedbackPage, PencreateSceneCosts, UnmetRequestsPage
from app.services.auth import AdminPrincipal, require_admin

router = APIRouter()


@router.get("/penchat/scene-costs")
async def pencreate_scene_costs(
    _admin: AdminPrincipal = Depends(require_admin),
) -> PencreateSceneCosts:
    return await penchat_repo.pencreate_scene_costs()


@router.get("/penchat/feedback/list")
async def list_penchat_feedback(
    page: int = Query(1, ge=1, le=100000),
    limit: int = Query(20, ge=1, le=100),
    vote: Literal["up", "down"] | None = None,
    kind: str | None = None,
    _admin: AdminPrincipal = Depends(require_admin),
) -> FigureFeedbackPage:
    return await penchat_repo.list_figure_feedback(page=page, limit=limit, vote=vote, kind=kind)


@router.get("/penchat/unmet-requests/list")
async def list_penchat_unmet_requests(
    page: int = Query(1, ge=1, le=100000),
    limit: int = Query(20, ge=1, le=100),
    kind: Literal["figure_kind", "animation", "edit", "format", "other"] | None = None,
    _admin: AdminPrincipal = Depends(require_admin),
) -> UnmetRequestsPage:
    return await penchat_repo.list_unmet_requests(page=page, limit=limit, kind=kind)
