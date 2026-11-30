"""Networking layout selection for composition builders (gradient/solid/photo shells)."""

from __future__ import annotations

import re

NETWORKING_RECIPES = frozenset(
    {
        "networking_photo_left",
        "networking_center_solid",
        "networking_solid_left",
        "networking_center_gradient",
        "networking_gradient_left",
    }
)

DEFAULT_NETWORKING_RECIPE = "networking_gradient_left"

_LAYOUT_KEYWORDS = (
    "center",
    "centre",
    "align",
    "photo",
    "gradient",
    "solid",
    "white background",
    "no photo",
    "remove photo",
    "crowd",
    "left align",
    "background",
    "backdrop",
    "purple",
    "pink",
    "blue",
)


def _any(text: str, phrases: tuple) -> bool:
    return any(p in text for p in phrases)


def _wants_photo_background(text: str) -> bool:
    if _any(text, ("no photo", "remove photo", "without photo", "no image")):
        return False
    return _any(text, ("crowd photo", "photo background", "with photo", "use photo"))


def _wants_gradient(text: str) -> bool:
    return "gradient" in text and not _any(text, ("no gradient", "remove gradient"))


def _wants_solid(text: str) -> bool:
    if _wants_gradient(text):
        return False
    if re.search(r"\bsolid\b", text):
        return True
    return _any(text, ("solid color", "flat background", "flat color", "plain white"))


def _wants_center(text: str) -> bool:
    return _any(text, ("center align", "centered", "center-aligned", "align center", "centre align", "center"))


def _wants_background_change(text: str) -> bool:
    return _any(text, ("background", "backdrop", "bg "))


def networking_recipe_from_prompt(prompt: str, content: dict | None = None) -> str:
    """Pick a networking composition shell from prompt keywords."""
    content = content if isinstance(content, dict) else {}
    recipe_obj = content.get("recipe")
    current = recipe_obj.get("id") if isinstance(recipe_obj, dict) else None
    if current not in NETWORKING_RECIPES:
        current = None

    p = (prompt or "").lower()
    if current and not any(k in p for k in _LAYOUT_KEYWORDS):
        return current

    rid = current or DEFAULT_NETWORKING_RECIPE

    if _any(p, ("left align", "align left")) or _wants_photo_background(p):
        rid = "networking_photo_left"

    if _wants_center(p):
        if _wants_gradient(p):
            rid = "networking_center_gradient"
        elif _wants_solid(p) or not _wants_photo_background(p):
            rid = "networking_center_solid"

    if _wants_gradient(p) and _wants_center(p):
        rid = "networking_center_gradient"

    if _wants_solid(p) and not _wants_photo_background(p) and not _wants_gradient(p):
        rid = "networking_center_solid" if _wants_center(p) else "networking_solid_left"

    if _wants_solid(p) and _wants_background_change(p) and not _wants_photo_background(p):
        rid = "networking_center_solid" if _wants_center(p) else "networking_solid_left"

    if _wants_gradient(p) and _wants_background_change(p) and not _wants_photo_background(p):
        rid = "networking_center_gradient" if _wants_center(p) else "networking_gradient_left"

    return rid if rid in NETWORKING_RECIPES else DEFAULT_NETWORKING_RECIPE


# Back-compat alias for tests
recipe_id_from_prompt = networking_recipe_from_prompt
