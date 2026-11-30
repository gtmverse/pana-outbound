"""Sync Event.category (mobile) with Event.event_goals (web OKRs)."""

from __future__ import annotations

from apps.categories.models import Category
from apps.events.models.objective import EventObjective
from apps.events.services.objective_catalog import CATEGORY_NAME_TO_OBJECTIVE_SLUG


def objective_goal_key(objective: EventObjective | None) -> str | None:
    if objective is None:
        return None
    return objective.goal_key


def resolve_objective_for_category(category: Category | None) -> EventObjective | None:
    if category is None:
        return None
    if category.objective_id:
        return category.objective
    slug = CATEGORY_NAME_TO_OBJECTIVE_SLUG.get(category.name)
    if not slug:
        return None
    return EventObjective.objects.filter(
        slug=slug,
        workspace__isnull=True,
        is_system_default=True,
    ).first()


def category_for_objective_key(
    objective_key: str,
    *,
    workspace_id,
) -> Category | None:
    if not objective_key:
        return None

    objective = (
        EventObjective.objects.filter(slug=objective_key, workspace__isnull=True).first()
        or EventObjective.objects.filter(
            id=objective_key,
            workspace_id=workspace_id,
        ).first()
    )
    if objective is None:
        return None

    linked = Category.objects.filter(
        objective_id=objective.id,
    ).first()
    if linked:
        return linked

    if objective.is_system_default:
        return Category.objects.filter(
            name=objective.name,
            is_system_default=True,
            workspace__isnull=True,
        ).first()

    return Category.objects.filter(
        workspace_id=workspace_id,
        name=objective.name,
    ).first()


def primary_objective_key_from_goals(goals: dict | None) -> str | None:
    if not isinstance(goals, dict) or not goals:
        return None
    for key in goals:
        if isinstance(goals.get(key), list):
            return key
    return None


def sync_goals_from_category(
    goals: dict | None,
    category: Category | None,
    *,
    replace_existing: bool = False,
) -> dict:
    base = dict(goals or {})
    if not category:
        return base

    objective = resolve_objective_for_category(category)
    if objective is None:
        return base

    key = objective.goal_key
    if not replace_existing and base:
        if key not in base:
            base[key] = list(base.get(key) or [])
        return base

    existing_krs = list(base.get(key) or [])
    return {key: existing_krs}


def sync_category_from_goals(
    category,
    goals: dict | None,
    *,
    workspace_id,
):
    primary_key = primary_objective_key_from_goals(goals)
    if not primary_key:
        return category
    matched = category_for_objective_key(primary_key, workspace_id=workspace_id)
    return matched or category


def ensure_objective_for_category(
    category: Category,
    *,
    created_by=None,
) -> EventObjective:
    if category.objective_id:
        return category.objective

    slug = CATEGORY_NAME_TO_OBJECTIVE_SLUG.get(category.name)
    if slug:
        objective = EventObjective.objects.filter(
            slug=slug,
            workspace__isnull=True,
            is_system_default=True,
        ).first()
        if objective:
            category.objective = objective
            category.save(update_fields=["objective"])
            return objective

    objective = EventObjective.objects.create(
        workspace=category.workspace,
        name=category.name,
        description=category.description or "",
        color=category.color or "#3B82F6",
        icon=category.icon or "",
        is_system_default=False,
        created_by=created_by or category.created_by,
    )
    category.objective = objective
    category.save(update_fields=["objective"])
    return objective


def ensure_category_for_objective(
    objective: EventObjective,
    *,
    created_by=None,
) -> Category:
    existing = Category.objects.filter(objective_id=objective.id).first()
    if existing:
        return existing

    if objective.is_system_default:
        category = Category.objects.filter(
            name=objective.name,
            is_system_default=True,
            workspace__isnull=True,
        ).first()
        if category:
            category.objective = objective
            category.save(update_fields=["objective"])
            return category

    workspace = objective.workspace
    if workspace is None:
        category = Category.objects.create(
            name=objective.name,
            description=objective.description,
            color=objective.color,
            icon=objective.icon,
            is_system_default=True,
            objective=objective,
            created_by=created_by,
        )
        return category

    category, _created = Category.objects.get_or_create(
        workspace=workspace,
        name=objective.name,
        defaults={
            "description": objective.description,
            "color": objective.color,
            "icon": objective.icon,
            "objective": objective,
            "created_by": created_by,
        },
    )
    if category.objective_id != objective.id:
        category.objective = objective
        category.save(update_fields=["objective"])
    return category
