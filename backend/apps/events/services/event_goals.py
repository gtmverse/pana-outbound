"""Event objectives and expected key results (OKR-style goals)."""

from __future__ import annotations

import uuid

from django.db.models import Q
from rest_framework import serializers

from apps.events.models.objective import EventKeyResult, EventObjective
from apps.events.services.objective_catalog import (
    CATEGORY_NAME_TO_OBJECTIVE_SLUG,
    SYSTEM_OBJECTIVES,
)

# Backward-compatible labels for reports and activity logs.
OBJECTIVE_LABELS = {row["slug"]: row["name"] for row in SYSTEM_OBJECTIVES}
KEY_RESULT_LABELS: dict[str, str] = {}
for row in SYSTEM_OBJECTIVES:
    for slug, name in row["key_results"]:
        KEY_RESULT_LABELS[slug] = name

OBJECTIVE_KEYS = tuple(OBJECTIVE_LABELS.keys())
KEY_RESULTS_BY_OBJECTIVE = {
    row["slug"]: tuple(kr[0] for kr in row["key_results"]) for row in SYSTEM_OBJECTIVES
}


def default_event_goals() -> dict:
    return {}


def _workspace_objectives(workspace_id):
    return EventObjective.objects.filter(
        Q(workspace_id=workspace_id) | Q(is_system_default=True, workspace__isnull=True),
        is_active=True,
    ).prefetch_related("key_results")


def _objective_map(workspace_id) -> dict[str, EventObjective]:
    mapping: dict[str, EventObjective] = {}
    for objective in _workspace_objectives(workspace_id):
        if objective.slug:
            mapping[objective.slug] = objective
        mapping[str(objective.id)] = objective
    return mapping


def _key_results_map(workspace_id) -> dict[str, dict[str, EventKeyResult]]:
    by_objective: dict[str, dict[str, EventKeyResult]] = {}
    for objective in _workspace_objectives(workspace_id):
        obj_key = objective.goal_key
        kr_map: dict[str, EventKeyResult] = {}
        for kr in objective.key_results.filter(is_active=True):
            if kr.slug:
                kr_map[kr.slug] = kr
            kr_map[str(kr.id)] = kr
        by_objective[obj_key] = kr_map
    return by_objective


def normalize_event_goals(raw, *, workspace_id=None) -> dict[str, list[str]]:
    if not isinstance(raw, dict):
        return default_event_goals()

    if workspace_id is None:
        return _normalize_static_goals(raw)

    objectives = _objective_map(workspace_id)
    key_results = _key_results_map(workspace_id)
    normalized: dict[str, list[str]] = {}

    for objective_key, selected in raw.items():
        objective = objectives.get(objective_key)
        if objective is None:
            continue
        if not isinstance(selected, list):
            continue
        goal_key = objective.goal_key
        allowed = key_results.get(goal_key, {})
        valid: list[str] = []
        for kr_key in selected:
            if not isinstance(kr_key, str):
                continue
            kr = allowed.get(kr_key)
            if kr is None:
                continue
            resolved = kr.goal_key
            if resolved not in valid:
                valid.append(resolved)
        if valid:
            normalized[goal_key] = valid
    return normalized


def _normalize_static_goals(raw: dict) -> dict[str, list[str]]:
    normalized: dict[str, list[str]] = {}
    for objective, key_results in raw.items():
        if objective not in OBJECTIVE_KEYS:
            continue
        if not isinstance(key_results, list):
            continue
        allowed = set(KEY_RESULTS_BY_OBJECTIVE.get(objective, ()))
        valid = [kr for kr in key_results if isinstance(kr, str) and kr in allowed]
        if valid:
            normalized[objective] = list(dict.fromkeys(valid))
    return normalized


def active_objectives(goals: dict | None, *, workspace_id=None) -> list[str]:
    normalized = (
        normalize_event_goals(goals, workspace_id=workspace_id)
        if workspace_id
        else _normalize_static_goals(goals or {})
    )
    return list(normalized.keys())


def key_result_label(key: str, *, workspace_id=None) -> str:
    if workspace_id:
        for objective in _workspace_objectives(workspace_id):
            for kr in objective.key_results.all():
                if kr.goal_key == key:
                    return kr.name
    return KEY_RESULT_LABELS.get(key, key.replace("_", " ").title())


def objective_label(key: str, *, workspace_id=None) -> str:
    if workspace_id:
        objectives = _objective_map(workspace_id)
        objective = objectives.get(key)
        if objective:
            return objective.name
    return OBJECTIVE_LABELS.get(key, key.replace("_", " ").title())


def format_event_goals_summary(goals: dict | None, *, workspace_id=None) -> str:
    normalized = normalize_event_goals(goals, workspace_id=workspace_id)
    if not normalized:
        return ""
    parts = []
    for objective_key, krs in normalized.items():
        labels = [key_result_label(kr, workspace_id=workspace_id) for kr in krs]
        parts.append(
            f"{objective_label(objective_key, workspace_id=workspace_id)}: {', '.join(labels)}"
        )
    return "; ".join(parts)


def validate_event_goals(raw, *, workspace_id=None) -> dict[str, list[str]]:
    if raw in (None, "", {}):
        return default_event_goals()
    if not isinstance(raw, dict):
        raise serializers.ValidationError(
            {"event_goals": "Goals must be an object mapping objectives to key results."}
        )

    if workspace_id is None:
        return _validate_static_goals(raw)

    objectives = _objective_map(workspace_id)
    key_results = _key_results_map(workspace_id)
    normalized: dict[str, list[str]] = {}

    for objective_key, selected in raw.items():
        objective = objectives.get(objective_key)
        if objective is None:
            if raw.get(objective_key):
                raise serializers.ValidationError(
                    {"event_goals": f"Unknown objective: {objective_key}"}
                )
            continue
        if not isinstance(selected, list):
            raise serializers.ValidationError(
                {
                    "event_goals": (
                        f"Key results for {objective.name} must be a list."
                    )
                }
            )
        goal_key = objective.goal_key
        allowed = key_results.get(goal_key, {})
        valid: list[str] = []
        unknown: list[str] = []
        for kr_key in selected:
            if not isinstance(kr_key, str):
                continue
            kr = allowed.get(kr_key)
            if kr is None:
                unknown.append(kr_key)
                continue
            resolved = kr.goal_key
            if resolved not in valid:
                valid.append(resolved)
        if unknown:
            raise serializers.ValidationError(
                {
                    "event_goals": (
                        f"Unknown key result(s) for {objective.name}: "
                        f"{', '.join(unknown)}"
                    )
                }
            )
        if valid:
            normalized[goal_key] = valid

    return normalized


def _validate_static_goals(raw: dict) -> dict[str, list[str]]:
    normalized = _normalize_static_goals(raw)
    invalid_objectives = [
        key for key in raw if key not in OBJECTIVE_KEYS and raw.get(key)
    ]
    if invalid_objectives:
        raise serializers.ValidationError(
            {"event_goals": f"Unknown objective(s): {', '.join(invalid_objectives)}"}
        )
    for objective, key_results in raw.items():
        if objective not in OBJECTIVE_KEYS:
            continue
        if not isinstance(key_results, list):
            raise serializers.ValidationError(
                {
                    "event_goals": (
                        f"Key results for {objective_label(objective)} must be a list."
                    )
                }
            )
        allowed = set(KEY_RESULTS_BY_OBJECTIVE[objective])
        unknown = [kr for kr in key_results if kr not in allowed]
        if unknown:
            raise serializers.ValidationError(
                {
                    "event_goals": (
                        f"Unknown key result(s) for {objective_label(objective)}: "
                        f"{', '.join(unknown)}"
                    )
                }
            )
    return normalized


def category_name_for_objective_slug(slug: str) -> str | None:
    for name, mapped in CATEGORY_NAME_TO_OBJECTIVE_SLUG.items():
        if mapped == slug:
            return name
    return None
