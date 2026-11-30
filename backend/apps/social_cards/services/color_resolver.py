"""Resolve accent colors from user prompts (not hardcoded to purple)."""

from __future__ import annotations

import re

# Named colors users commonly ask for in social card prompts.
NAMED_ACCENT_COLORS: dict[str, str] = {
    "red": "#ef4444",
    "crimson": "#dc2626",
    "scarlet": "#e11d48",
    "orange": "#f97316",
    "amber": "#f59e0b",
    "yellow": "#eab308",
    "green": "#22c55e",
    "teal": "#14b8a6",
    "blue": "#2563eb",
    "navy": "#1e3a8a",
    "purple": "#7c3aed",
    "violet": "#7c3aed",
    "pink": "#ec4899",
    "magenta": "#d946ef",
    "rose": "#f43f5e",
}

_COLOR_NAMES = tuple(sorted(NAMED_ACCENT_COLORS.keys(), key=len, reverse=True))
_COLOR_PATTERN = "|".join(re.escape(name) for name in _COLOR_NAMES)


def _hex_from_prompt(prompt: str) -> str | None:
    match = re.search(r"#[0-9a-fA-F]{6}\b", prompt)
    if match:
        return match.group(0).lower()
    return None


def _named_colors_in_text(text: str) -> list[str]:
    found: list[str] = []
    for name in _COLOR_NAMES:
        if re.search(rf"\b{re.escape(name)}\b", text):
            found.append(name)
    return found


def _target_color_from_transition(text: str) -> str | None:
    """e.g. 'purple to red', 'change purple to red', 'gradient from purple to red'."""
    transition = re.search(
        rf"\b(?:from\s+)?({_COLOR_PATTERN})\s+to\s+({_COLOR_PATTERN})\b",
        text,
        re.I,
    )
    if transition:
        return NAMED_ACCENT_COLORS.get(transition.group(2).lower())

    to_only = re.search(rf"\bto\s+({_COLOR_PATTERN})\b", text, re.I)
    if to_only:
        return NAMED_ACCENT_COLORS.get(to_only.group(1).lower())

    change_to = re.search(
        rf"\b(?:change|switch|make)\b[^.]*?\bto\s+({_COLOR_PATTERN})\b",
        text,
        re.I,
    )
    if change_to:
        return NAMED_ACCENT_COLORS.get(change_to.group(1).lower())

    return None


def resolve_accent_color(
    prompt: str,
    *,
    composition: dict | None = None,
    branding_accent: str | None = None,
    default: str = "#7c3aed",
) -> str:
    """
  Pick accent from prompt when the user names a color; otherwise branding / theme / default.
  'purple to red' → red (target wins over source).
    """
    text = (prompt or "").strip()
    if not text:
        pass
    else:
        hex_color = _hex_from_prompt(text)
        if hex_color:
            return hex_color

        target = _target_color_from_transition(text.lower())
        if target:
            return target

        named = _named_colors_in_text(text.lower())
        if named:
            return NAMED_ACCENT_COLORS[named[-1]]

    if isinstance(branding_accent, str) and branding_accent.startswith("#"):
        return branding_accent

    if isinstance(composition, dict):
        theme = composition.get("theme")
        if isinstance(theme, dict):
            accent = theme.get("accent")
            if isinstance(accent, str) and accent.startswith("#"):
                return accent

    return default


def prompt_mentions_color(prompt: str) -> bool:
    text = (prompt or "").lower()
    if _hex_from_prompt(prompt or ""):
        return True
    return bool(_named_colors_in_text(text))


def resolve_solid_background_color(
    prompt: str,
    *,
    composition: dict | None = None,
    default: str = "#ffffff",
) -> str:
    """Background fill for solid-color prompts (white, red, hex, etc.)."""
    text = (prompt or "").lower()
    if re.search(r"\bsolid\s+white\b", text) or "solid white" in text:
        return "#ffffff"
    if re.search(r"\bwhite\b", text) and re.search(r"\bsolid\b", text):
        return "#ffffff"

    hex_color = _hex_from_prompt(prompt or "")
    if hex_color and re.search(r"\bsolid\b", text):
        return hex_color

    if re.search(r"\bsolid\b", text) and prompt_mentions_color(prompt):
        return resolve_accent_color(prompt, composition=composition, default=default)

    if hex_color:
        return hex_color

    return default

