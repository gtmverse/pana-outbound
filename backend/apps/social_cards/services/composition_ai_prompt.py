"""AI system prompt for Composition JSON v1 output."""

from __future__ import annotations

import json
from pathlib import Path

from .composition_validator import VALID_COMPONENT_IDS, validate_composition
from .golden_examples import format_golden_examples_for_prompt

_MANIFEST_PATH = Path(__file__).resolve().parents[1] / "data" / "manifest-llm.json"


def load_manifest_llm() -> dict:
    with open(_MANIFEST_PATH, encoding="utf-8") as f:
        return json.load(f)


def catalog_component_ids() -> frozenset[str]:
    manifest = load_manifest_llm()
    return frozenset(c["id"] for c in manifest.get("components", []))


# Back-compat alias
wave1_component_ids = catalog_component_ids


def _format_component_catalog(manifest: dict) -> str:
    """Group components by section for the system prompt."""
    sections = manifest.get("sections") if isinstance(manifest.get("sections"), dict) else {}
    by_id = {c["id"]: c for c in manifest.get("components", []) if isinstance(c, dict) and c.get("id")}
    lines: list[str] = []
    for section_name, ids in sections.items():
        lines.append(f"\n[{section_name}]")
        for cid in ids:
            comp = by_id.get(cid)
            if not comp:
                continue
            line = f'- {comp["id"]}: props {comp.get("props", [])}'
            if comp.get("note"):
                line += f" — {comp['note']}"
            lines.append(line)
    if not lines:
        for comp in manifest.get("components", []):
            line = f'- {comp["id"]}: props {comp.get("props", [])}'
            if comp.get("note"):
                line += f" — {comp['note']}"
            lines.append(line)
    return "\n".join(lines)


def composition_system_prompt() -> str:
    manifest = load_manifest_llm()
    component_lines = _format_component_catalog(manifest)
    template_ids = manifest.get("template_ids") or [
        "custom",
        "countdown",
        "speakers_lineup",
        "event_announcement",
        "agenda_overview",
        "venue_spotlight",
        "social_proof",
        "last_call",
        "workshop",
    ]
    golden_block = format_golden_examples_for_prompt(compact=True)
    return f"""You design social media promo cards as Composition JSON v1.
Return ONLY valid JSON:
{{
  "composition": {{
    "version": 1,
    "canvas": {{ "size": "1080x1080", "radius": 24, "backgroundColor": "#ffffff" }},
    "theme": {{ "accent": "#7c3aed", "fontFamily": "ui-sans-serif, system-ui, sans-serif" }},
    "assets": {{}},
    "image_requests": [],
    "tree": {{ "id": "root", "type": "Layer", "props": {{ "fill": true }}, "children": [] }}
  }},
  "content": {{
    "headline": "string",
    "subheadline": "string",
    "cta_label": "string"
  }},
  "template_id": "custom",
  "variant": "light"
}}

Allowed layout primitives: Stack, Layer, Spacer, Grid (use "type", never mix with "component" on same node).
Allowed template_id values: {template_ids}

Full component catalog ({manifest.get("total", len(manifest.get("components", [])))} components):
{component_lines}

Canvas sizes: {manifest.get("canvas_sizes", [])}

Rules:
- When the user request matches a template, follow the corresponding golden example structure closely.
- Build a full tree with backgrounds IN the tree (Bg* / Frame* inside Layer root), not just text.
- Use unique string "id" on every node.
- fontSize: 12–120 only.
- Pick components that match the user request — use StatPillRow, BgMeshGradient, CtaUrgentOrange, ConfettiOverlay, ProgressBar, TicketTierCard, FaqList, SponsorLogoGrid, etc. when asked.
- NEVER use networking-default.jpg or hardcoded stock URLs. For AI photos: image_requests + src "$asset:img_bg_1" on BgPhotoFullBleed.
- BgAccentGradient variant "bold" for visible accent washes. BgMeshGradient for mesh/social proof. BgAuroraGradient for aurora effects.
- Photo hero: Layer > BgPhotoFullBleed + BgGradientBottomDark + content Stack (see custom_photo golden).
- Use bind: keys: bind:eventName, bind:event.dates, bind:event.location, bind:accent.
- Headlines max ~80 chars. CTA action-oriented.
- Do NOT use component ids outside the catalog above.
- Return content.headline/subheadline/cta_label matching visible text in the tree.

{golden_block}
"""


def normalize_composition_draft(raw: dict, *, export_size: str = "1080x1080") -> dict | None:
    if not isinstance(raw, dict):
        return None
    comp = raw.get("composition")
    if not isinstance(comp, dict):
        return None
    comp = dict(comp)
    comp["version"] = 1
    canvas = comp.get("canvas") if isinstance(comp.get("canvas"), dict) else {}
    canvas["size"] = export_size if export_size in {
        "1080x1080",
        "1080x1920",
        "1920x1080",
        "1200x628",
    } else canvas.get("size", "1080x1080")
    comp["canvas"] = canvas
    if not isinstance(comp.get("tree"), dict):
        return None
    if not isinstance(comp.get("assets"), dict):
        comp["assets"] = {}
    if not isinstance(comp.get("image_requests"), list):
        comp["image_requests"] = []

    allowed = catalog_component_ids()

    def walk(node: dict) -> None:
        comp_id = node.get("component")
        if comp_id and comp_id not in allowed and comp_id not in VALID_COMPONENT_IDS:
            node["component"] = "HeadlineHeroLight"
        props = node.get("props")
        if isinstance(props, dict) and props.get("fontSize") is not None:
            try:
                fs = float(props["fontSize"])
                props["fontSize"] = max(12, min(120, fs))
            except (TypeError, ValueError):
                props.pop("fontSize", None)
        for child in node.get("children") or []:
            if isinstance(child, dict):
                walk(child)

    walk(comp["tree"])
    errors = validate_composition(comp)
    if errors:
        return None

    content = raw.get("content") if isinstance(raw.get("content"), dict) else {}
    template_id = raw.get("template_id") or "custom"
    variant = raw.get("variant") if raw.get("variant") in ("dark", "light") else "light"
    accent = "#7c3aed"
    theme = comp.get("theme")
    if isinstance(theme, dict) and isinstance(theme.get("accent"), str) and theme["accent"].startswith("#"):
        accent = theme["accent"]
    return {
        "composition": comp,
        "content": {
            "headline": str(content.get("headline") or "Join us"),
            "subheadline": str(content.get("subheadline") or ""),
            "cta_label": str(content.get("cta_label") or "Register Now"),
        },
        "template_id": template_id,
        "variant": variant,
        "branding": {
            "accent": accent,
        },
    }


def try_generate_composition(
    *,
    event_context: dict,
    prompt: str,
    provider: str,
    export_size: str = "1080x1080",
    current_composition: dict | None = None,
) -> dict | None:
    from common.llm_json import llm_json_chat

    user_parts = [
        f"Event context:\n{json.dumps(event_context, ensure_ascii=False)}",
        f"User request: {prompt.strip()}",
    ]
    if current_composition:
        user_parts.insert(
            1,
            f"Current composition:\n{json.dumps(current_composition, ensure_ascii=False)}",
        )
    user_msg = "\n\n".join(user_parts)

    try:
        from apps.billing.services.credits.context import credits_scope

        workspace_id = (event_context or {}).get("workspace_id")
        event_id = (event_context or {}).get("event_id") or (event_context or {}).get("id")
        with credits_scope(
            workspace_id=workspace_id,
            feature="social_card",
            reference_type="event" if event_id else "",
            reference_id=str(event_id or ""),
        ):
            raw = llm_json_chat(
                system=composition_system_prompt(),
                user=user_msg,
                provider=provider,
            )
        return normalize_composition_draft(raw, export_size=export_size)
    except Exception:
        return None
