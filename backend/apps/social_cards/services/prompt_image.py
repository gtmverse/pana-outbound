"""Detect image intent from prompts and inject image_requests (no bundled stock photo)."""

from __future__ import annotations

import re

from .color_resolver import (
    prompt_mentions_color,
    resolve_accent_color,
    resolve_solid_background_color,
)

BUNDLED_PHOTO_MARKER = "networking-default"

AI_BACKGROUND_KEYWORDS = (
    "ai-generated",
    "ai generated",
    "generate background",
    "generated background",
    "custom background",
    "create background",
    "dall-e",
    "dalle",
)

EXPLICIT_PHOTO_KEYWORDS = (
    "crowd photo",
    "photo background",
    "with photo",
    "use photo",
    "networking photo",
    "background image",
    "background photo",
)

DEFAULT_CROWD_IMAGE_PROMPT = (
    "Professional business networking event with diverse attendees mingling and conversing, "
    "warm golden lighting, lively atmosphere, editorial photography, no empty conference room, "
    "no rows of empty chairs or tables"
)


def prompt_wants_ai_background(prompt: str) -> bool:
    p = prompt.lower()
    if any(k in p for k in AI_BACKGROUND_KEYWORDS):
        return True
    return "background" in p and any(k in p for k in ("generate", " ai ", "custom", "create", "generated"))


def prompt_wants_photo_background(prompt: str) -> bool:
    p = prompt.lower()
    if any(k in p for k in ("no photo", "remove photo", "without photo", "gradient", "solid white")):
        return False
    return prompt_wants_ai_background(prompt) or any(k in p for k in EXPLICIT_PHOTO_KEYWORDS)


def extract_image_prompt(user_prompt: str) -> str:
    """Pull a DALL·E scene description from the user prompt."""
    p = user_prompt.strip()
    if not p:
        return DEFAULT_CROWD_IMAGE_PROMPT

    # After colon or "background:" phrases
    for pattern in (
        r"ai[- ]generated background[:\s]+(.+?)(?:\.\s*headline|\.\s*Headline|$)",
        r"background[:\s]+(.+?)(?:\.\s*headline|\.\s*Headline|$)",
        r"generated background[:\s]+(.+?)(?:\.\s*headline|\.\s*Headline|$)",
    ):
        m = re.search(pattern, p, re.I)
        if m and len(m.group(1).strip()) > 20:
            scene = m.group(1).strip()
            if "headline" in scene.lower():
                scene = scene.split("headline", 1)[0].strip(" .,")
            return scene[:900]

    if prompt_wants_ai_background(p):
        cleaned = re.sub(
            r"(?i)\b(networking card with|create a|make a|generate)\b",
            "",
            p,
        ).strip(" .,")
        if len(cleaned) > 25:
            return cleaned[:900]

    return DEFAULT_CROWD_IMAGE_PROMPT


def _tree_walk(node: dict):
    if not isinstance(node, dict):
        return
    yield node
    for child in node.get("children") or []:
        if isinstance(child, dict):
            yield from _tree_walk(child)


def tree_uses_bg_photo(composition: dict) -> bool:
    tree = composition.get("tree")
    if not isinstance(tree, dict):
        return False
    for node in _tree_walk(tree):
        if node.get("component") == "BgPhotoFullBleed":
            return True
    return False


def strip_bundled_photo_assets(composition: dict) -> None:
    assets = composition.get("assets")
    if not isinstance(assets, dict):
        composition["assets"] = {}
        return
    for aid in list(assets.keys()):
        meta = assets.get(aid)
        if isinstance(meta, dict) and BUNDLED_PHOTO_MARKER in str(meta.get("url", "")):
            del assets[aid]


def _accent_from_composition(composition: dict) -> str:
    theme = composition.get("theme")
    if isinstance(theme, dict):
        accent = theme.get("accent")
        if isinstance(accent, str) and accent.startswith("#"):
            return accent
    return "#7c3aed"


def _replace_bg_photo_with_gradient(composition: dict) -> dict:
    """Swap BgPhotoFullBleed → BgAccentGradient when user asked for no photo."""
    accent = _accent_from_composition(composition)

    def walk(node: dict) -> None:
        if node.get("component") == "BgPhotoFullBleed":
            node["component"] = "BgAccentGradient"
            node["props"] = {"accent": accent, "variant": "bold"}
        for child in node.get("children") or []:
            if isinstance(child, dict):
                walk(child)

    tree = composition.get("tree")
    if isinstance(tree, dict):
        walk(tree)
    return composition


def prompt_wants_solid_background(prompt: str) -> bool:
    p = prompt.lower()
    if "no solid" in p or "remove solid" in p:
        return False
    if "gradient" in p and "no gradient" not in p:
        return False
    if re.search(r"\bsolid\b", p):
        return True
    return any(k in p for k in ("flat background", "flat color", "solid color"))


def prompt_wants_gradient_background(prompt: str) -> bool:
    if prompt_wants_solid_background(prompt):
        return False
    p = prompt.lower()
    if "no gradient" in p or "remove gradient" in p:
        return False
    if "gradient" in p:
        return True
    return prompt_mentions_color(prompt) and "white" in p and "background" in p


def accent_from_prompt(
    prompt: str,
    composition: dict,
    branding_accent: str | None = None,
) -> str:
    return resolve_accent_color(
        prompt,
        composition=composition,
        branding_accent=branding_accent,
    )


    return composition


def enforce_solid_background(composition: dict, user_prompt: str) -> dict:
    """Guarantee a flat BgSolidColor when the prompt asks for solid (not gradient)."""
    if not prompt_wants_solid_background(user_prompt):
        return composition

    composition = dict(composition)
    fill = resolve_solid_background_color(user_prompt, composition=composition)
    accent = resolve_accent_color(
        user_prompt,
        composition=composition,
        branding_accent=_accent_from_composition(composition),
    )
    theme = dict(composition.get("theme") or {})
    theme["accent"] = accent
    composition["theme"] = theme

    canvas = dict(composition.get("canvas") or {})
    canvas["backgroundColor"] = fill
    composition["canvas"] = canvas

    has_solid = False

    def walk(node: dict) -> None:
        nonlocal has_solid
        comp = node.get("component")
        if comp == "BgSolidColor":
            has_solid = True
            node["props"] = {**(node.get("props") or {}), "backgroundColor": fill}
        elif comp in ("BgAccentGradient", "BgPhotoFullBleed"):
            node["component"] = "BgSolidColor"
            node["props"] = {"backgroundColor": fill}
            has_solid = True
        elif comp in ("CtaBottomLeft", "CtaBottomCenter", "CtaPrimary"):
            props = dict(node.get("props") or {})
            props["backgroundColor"] = accent
            node["props"] = props
        for child in node.get("children") or []:
            if isinstance(child, dict):
                walk(child)

    tree = composition.get("tree")
    if isinstance(tree, dict):
        walk(tree)
        if not has_solid:
            children = list(tree.get("children") or [])
            children.insert(
                0,
                {
                    "id": "bg_solid",
                    "component": "BgSolidColor",
                    "props": {"backgroundColor": fill},
                },
            )
            tree["children"] = children

    return composition


def enforce_gradient_background(composition: dict, user_prompt: str) -> dict:
    """Guarantee visible purple/white gradient when the prompt asks for it."""
    if not prompt_wants_gradient_background(user_prompt):
        return composition
    if prompt_wants_photo_background(user_prompt):
        return composition

    composition = dict(composition)
    accent = resolve_accent_color(
        user_prompt,
        composition=composition,
        branding_accent=_accent_from_composition(composition),
    )
    theme = dict(composition.get("theme") or {})
    theme["accent"] = accent
    composition["theme"] = theme

    has_gradient = False

    def walk(node: dict) -> None:
        nonlocal has_gradient
        comp = node.get("component")
        if comp == "BgAccentGradient":
            has_gradient = True
            node["props"] = {**(node.get("props") or {}), "accent": accent, "variant": "bold"}
        elif comp in ("BgSolidColor", "BgPhotoFullBleed"):
            node["component"] = "BgAccentGradient"
            node["props"] = {"accent": accent, "variant": "bold"}
            has_gradient = True
        elif comp in ("CtaBottomLeft", "CtaBottomCenter", "CtaPrimary"):
            props = dict(node.get("props") or {})
            props["backgroundColor"] = accent
            node["props"] = props
        for child in node.get("children") or []:
            if isinstance(child, dict):
                walk(child)

    tree = composition.get("tree")
    if isinstance(tree, dict):
        walk(tree)
        if not has_gradient:
            children = list(tree.get("children") or [])
            children.insert(
                0,
                {
                    "id": "bg_gradient",
                    "component": "BgAccentGradient",
                    "props": {"accent": accent, "variant": "bold"},
                },
            )
            tree["children"] = children

    return composition


def sync_accent_from_prompt(
    composition: dict,
    user_prompt: str,
    *,
    branding_accent: str | None = None,
) -> dict:
    """Update theme, solid/gradient backgrounds, and CTAs when the user names a color."""
    wants_solid = prompt_wants_solid_background(user_prompt)
    if not prompt_mentions_color(user_prompt) and not wants_solid:
        return composition

    composition = dict(composition)
    accent = resolve_accent_color(
        user_prompt,
        composition=composition,
        branding_accent=branding_accent,
    )
    fill = resolve_solid_background_color(user_prompt, composition=composition) if wants_solid else None
    theme = dict(composition.get("theme") or {})
    theme["accent"] = accent
    composition["theme"] = theme

    if wants_solid and fill:
        canvas = dict(composition.get("canvas") or {})
        canvas["backgroundColor"] = fill
        composition["canvas"] = canvas

    def walk(node: dict) -> None:
        comp = node.get("component")
        if wants_solid and fill:
            if comp in ("BgAccentGradient", "BgPhotoFullBleed", "BgSolidColor"):
                node["component"] = "BgSolidColor"
                node["props"] = {"backgroundColor": fill}
        elif comp == "BgAccentGradient":
            node["props"] = {**(node.get("props") or {}), "accent": accent, "variant": "bold"}
        elif comp == "BgSolidColor" and prompt_mentions_color(user_prompt):
            node["props"] = {**(node.get("props") or {}), "backgroundColor": fill or accent}
        elif comp in ("CtaBottomLeft", "CtaBottomCenter", "CtaPrimary"):
            props = dict(node.get("props") or {})
            props["backgroundColor"] = accent
            node["props"] = props
        for child in node.get("children") or []:
            if isinstance(child, dict):
                walk(child)

    tree = composition.get("tree")
    if isinstance(tree, dict):
        walk(tree)
    return composition


def inject_image_requests(composition: dict, user_prompt: str) -> dict:
    """Ensure AI photo backgrounds use image_requests — never the old bundled JPG."""
    composition = dict(composition)
    strip_bundled_photo_assets(composition)

    # User said no photo / wants gradient — never queue DALL·E, fix AI mistakes.
    if not prompt_wants_photo_background(user_prompt):
        composition["image_requests"] = []
        from .card_template_resolver import (
            prompt_requests_specialized_layout,
            template_id_from_prompt as _card_template,
        )

        if _card_template(user_prompt) or prompt_requests_specialized_layout(user_prompt):
            return sync_accent_from_prompt(composition, user_prompt)
        if prompt_wants_solid_background(user_prompt):
            return enforce_solid_background(composition, user_prompt)
        composition = _replace_bg_photo_with_gradient(composition)
        return enforce_gradient_background(composition, user_prompt)

    requests = [r for r in (composition.get("image_requests") or []) if isinstance(r, dict)]
    if not any(str(r.get("id")) == "img_bg_1" for r in requests):
        requests.append(
            {
                "id": "img_bg_1",
                "role": "background",
                "prompt": extract_image_prompt(user_prompt),
                "size": "1024x1024",
            }
        )
    composition["image_requests"] = requests

    assets = dict(composition.get("assets") or {})
    assets.pop("img_bg_1", None)
    composition["assets"] = assets
    return composition
