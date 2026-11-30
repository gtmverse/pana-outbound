"""AI-assisted form generation from a natural-language prompt."""
from __future__ import annotations

import json
import logging
import re
import uuid
from typing import Any, Optional

from django.conf import settings

from apps.forms.models import Form, FormModule

logger = logging.getLogger(__name__)

ALLOWED_FIELD_TYPES = frozenset({
    "text",
    "email",
    "phone",
    "whatsapp",
    "number",
    "dropdown",
    "multiselect",
    "checkbox",
    "radio",
    "textarea",
    "date",
    "rating",
    "divider",
    "heading",
})

CHOICE_FIELD_TYPES = frozenset({"dropdown", "multiselect", "radio"})
NON_INPUT_FIELD_TYPES = frozenset({"heading", "divider"})
MAX_FIELDS = 25

LEAD_CANONICAL_FIELDS = frozenset({
    "first_name",
    "last_name",
    "email",
    "phone",
    "company",
    "job_title",
    "city",
    "country",
    "linkedin_url",
    "notes",
    "whatsapp_opt_out",
    "whatsapp_phone",
})

COLOR_NAME_TO_HEX = {
    "black": "#000000",
    "white": "#ffffff",
    "gray": "#6b7280",
    "grey": "#6b7280",
    "red": "#dc2626",
    "orange": "#f97316",
    "amber": "#f59e0b",
    "yellow": "#eab308",
    "green": "#16a34a",
    "emerald": "#10b981",
    "teal": "#14b8a6",
    "cyan": "#06b6d4",
    "blue": "#2563eb",
    "indigo": "#4f46e5",
    "violet": "#7c3aed",
    "purple": "#9333ea",
    "pink": "#ec4899",
    "rose": "#f43f5e",
}

LABEL_TO_LEAD_FIELD = (
    (re.compile(r"\b(work\s*)?email\b", re.I), "email"),
    (re.compile(r"\b(e-?mail|mail)\b", re.I), "email"),
    (re.compile(r"\b(phone|mobile|cell)\b", re.I), "phone"),
    (re.compile(r"\b(company|organization|org)\b", re.I), "company"),
    (re.compile(r"\b(job\s*title|title|role|position)\b", re.I), "job_title"),
    (re.compile(r"\b(first\s*name|given\s*name)\b", re.I), "first_name"),
    (re.compile(r"\b(last\s*name|surname|family\s*name)\b", re.I), "last_name"),
    (re.compile(r"\b(full\s*name|name)\b", re.I), "first_name"),
    (re.compile(r"\b(city|town)\b", re.I), "city"),
    (re.compile(r"\b(country)\b", re.I), "country"),
    (re.compile(r"\blinkedin\b", re.I), "linkedin_url"),
    (re.compile(r"\b(notes|comments|message)\b", re.I), "notes"),
)


def is_ai_available() -> bool:
    return bool((getattr(settings, "OPENAI_API_KEY", "") or "").strip())


def _new_field_id() -> str:
    return f"f_{uuid.uuid4().hex[:10]}"


def _strip_json_fence(text: str) -> str:
    text = text.strip()
    if text.startswith("```"):
        parts = text.split("```")
        if len(parts) >= 2:
            text = parts[1]
            if text.startswith("json"):
                text = text[4:]
    return text.strip()


def _normalize_field(raw: dict, index: int) -> Optional[dict]:
    if not isinstance(raw, dict):
        return None
    ftype = str(raw.get("type") or "text").strip().lower()
    if ftype not in ALLOWED_FIELD_TYPES:
        return None

    label = str(raw.get("label") or "").strip()
    if ftype in NON_INPUT_FIELD_TYPES:
        if ftype == "heading" and not label:
            label = "Section"
    elif not label:
        label = "Field"

    field_id = str(raw.get("id") or "").strip() or _new_field_id()
    normalized: dict[str, Any] = {
        "id": field_id,
        "type": ftype,
        "label": label,
        "required": bool(raw.get("required")) if ftype not in NON_INPUT_FIELD_TYPES else False,
        "width": "full",
    }

    placeholder = raw.get("placeholder")
    if isinstance(placeholder, str) and placeholder.strip():
        normalized["placeholder"] = placeholder.strip()

    help_text = raw.get("help_text")
    if isinstance(help_text, str) and help_text.strip():
        normalized["help_text"] = help_text.strip()

    if ftype == "email" and raw.get("business_email_only"):
        normalized["business_email_only"] = True

    if ftype in CHOICE_FIELD_TYPES:
        options = raw.get("options")
        if isinstance(options, list) and options:
            normalized["options"] = [str(o).strip() for o in options if str(o).strip()][:20]
        else:
            normalized["options"] = ["Option 1", "Option 2", "Option 3"]

    if ftype == "rating":
        normalized["max"] = min(max(int(raw.get("max") or 5), 3), 10)

    return normalized


def normalize_fields(raw_fields: list) -> list[dict]:
    if not isinstance(raw_fields, list):
        return []
    out: list[dict] = []
    for i, raw in enumerate(raw_fields[:MAX_FIELDS]):
        field = _normalize_field(raw, i)
        if field:
            out.append(field)
    return out


def infer_lead_mapping(fields: list[dict], module: str) -> dict[str, str]:
    if module != FormModule.LEADS:
        return {}

    mapping: dict[str, str] = {}
    used_targets: set[str] = set()

    for field in fields:
        fid = field.get("id")
        ftype = field.get("type")
        label = str(field.get("label") or "")
        if not fid or ftype in NON_INPUT_FIELD_TYPES:
            continue

        target: Optional[str] = None
        # The dedicated WhatsApp field maps itself — form creators never
        # have to pick a lead field by hand for it.
        if ftype == "whatsapp":
            target = "whatsapp_phone"
        elif ftype == "email":
            target = "email"
        elif ftype == "phone":
            target = "phone"
        else:
            for pattern, canonical in LABEL_TO_LEAD_FIELD:
                if pattern.search(label):
                    target = canonical
                    break

        if target and target in LEAD_CANONICAL_FIELDS and target not in used_targets:
            mapping[fid] = target
            used_targets.add(target)

    return mapping


def _minimal_fallback_draft(prompt: str, module: str) -> dict:
    name = prompt.strip()[:80] or "New form"
    if len(prompt.strip()) > 80:
        name = name.rstrip() + "…"
    email_id = _new_field_id()
    fields = [
        {
            "id": email_id,
            "type": "email",
            "label": "Email",
            "required": True,
            "width": "full",
        },
    ]
    lead_mapping = {email_id: "email"} if module == FormModule.LEADS else {}
    return {
        "name": name,
        "description": prompt.strip()[:500],
        "module": module,
        "fields": fields,
        "settings": {
            "form_title": name,
            "form_description": prompt.strip()[:300],
            "submit_text": "Submit",
            "success_message": "Thank you for your submission!",
        },
        "lead_mapping": lead_mapping,
    }


def _normalize_hex_color(value: Any) -> str:
    if not isinstance(value, str):
        return ""
    raw = value.strip()
    if not raw:
        return ""
    lowered = raw.lower()
    if lowered in COLOR_NAME_TO_HEX:
        return COLOR_NAME_TO_HEX[lowered]
    if re.fullmatch(r"#[0-9a-fA-F]{3}", raw):
        return "#" + "".join(ch * 2 for ch in raw[1:]).lower()
    if re.fullmatch(r"#[0-9a-fA-F]{6}", raw):
        return raw.lower()
    return raw


def _pick_enum(value: Any, allowed: frozenset[str], default: str) -> str:
    candidate = str(value or "").strip().lower()
    return candidate if candidate in allowed else default


def _pick_bool(value: Any, default: bool) -> bool:
    if isinstance(value, bool):
        return value
    if value is None:
        return default
    if isinstance(value, str):
        lowered = value.strip().lower()
        if lowered in {"true", "1", "yes", "on"}:
            return True
        if lowered in {"false", "0", "no", "off"}:
            return False
    return bool(value)


def _normalize_settings(
    raw: dict,
    name: str,
    description: str,
    *,
    base: Optional[dict] = None,
) -> dict:
    incoming = raw if isinstance(raw, dict) else {}
    base_settings = dict(base or {})
    has_incoming = bool(incoming)

    form_title = str(
        incoming.get("form_title")
        if "form_title" in incoming
        else base_settings.get("form_title") or name
    ).strip() or name
    form_description = str(
        incoming.get("form_description")
        if "form_description" in incoming
        else base_settings.get("form_description") or description
    ).strip()
    submit_text = str(
        incoming.get("submit_text")
        if "submit_text" in incoming
        else base_settings.get("submit_text") or "Submit"
    ).strip() or "Submit"
    success_message = str(
        incoming.get("success_message")
        if "success_message" in incoming
        else base_settings.get("success_message") or "Thank you for your submission!"
    ).strip() or "Thank you for your submission!"

    def color_key(key: str) -> str:
        if key in incoming:
            return _normalize_hex_color(incoming.get(key))
        return _normalize_hex_color(base_settings.get(key))

    def text_key(key: str, default: str = "") -> str:
        if key in incoming:
            return str(incoming.get(key) or "").strip()
        return str(base_settings.get(key) or default).strip()

    redirect_url = text_key("redirect_url")
    post_submit_action = _pick_enum(
        incoming.get("post_submit_action")
        if "post_submit_action" in incoming
        else base_settings.get("post_submit_action"),
        frozenset({"thank_you", "redirect"}),
        "redirect" if redirect_url else "thank_you",
    )

    normalized = {
        "form_title": form_title,
        "form_description": form_description,
        "submit_text": submit_text,
        "success_message": success_message,
        "success_followup_text": text_key("success_followup_text"),
        "post_submit_action": post_submit_action,
        "redirect_url": redirect_url,
        "redirect_target": _pick_enum(
            incoming.get("redirect_target")
            if "redirect_target" in incoming
            else base_settings.get("redirect_target"),
            frozenset({"same_tab", "new_tab"}),
            "same_tab",
        ),
        "background_color": color_key("background_color"),
        "form_bg_color": color_key("form_bg_color"),
        "label_color": color_key("label_color"),
        "label_font_size": _pick_enum(
            incoming.get("label_font_size")
            if "label_font_size" in incoming
            else base_settings.get("label_font_size"),
            frozenset({"sm", "md", "lg"}),
            "md",
        ),
        "alignment": _pick_enum(
            incoming.get("alignment")
            if "alignment" in incoming
            else base_settings.get("alignment"),
            frozenset({"left", "center"}),
            "left",
        ),
        "input_height": _pick_enum(
            incoming.get("input_height")
            if "input_height" in incoming
            else base_settings.get("input_height"),
            frozenset({"sm", "md", "lg"}),
            "md",
        ),
        "input_border_radius": _pick_enum(
            incoming.get("input_border_radius")
            if "input_border_radius" in incoming
            else base_settings.get("input_border_radius"),
            frozenset({"none", "sm", "md", "lg", "full"}),
            "md",
        ),
        "input_border_color": color_key("input_border_color"),
        "button_color": color_key("button_color"),
        "button_text_color": color_key("button_text_color"),
        "button_width": _pick_enum(
            incoming.get("button_width")
            if "button_width" in incoming
            else base_settings.get("button_width"),
            frozenset({"full", "half"}),
            "full",
        ),
        "button_align": _pick_enum(
            incoming.get("button_align")
            if "button_align" in incoming
            else base_settings.get("button_align"),
            frozenset({"left", "center", "right"}),
            "left",
        ),
        "vertical_position": _pick_enum(
            incoming.get("vertical_position")
            if "vertical_position" in incoming
            else base_settings.get("vertical_position"),
            frozenset({"top", "center"}),
            "top",
        ),
        "form_box_width": _pick_enum(
            incoming.get("form_box_width")
            if "form_box_width" in incoming
            else base_settings.get("form_box_width"),
            frozenset({"default", "medium", "large", "xl", "full"}),
            "default",
        ),
        "default_event_id": (
            incoming.get("default_event_id")
            if "default_event_id" in incoming
            else base_settings.get("default_event_id")
        ),
        "default_lead_status": (
            incoming.get("default_lead_status")
            if "default_lead_status" in incoming
            else base_settings.get("default_lead_status")
        ),
        "auto_convert_to_lead": _pick_bool(
            incoming.get("auto_convert_to_lead")
            if "auto_convert_to_lead" in incoming
            else base_settings.get("auto_convert_to_lead"),
            False,
        ),
        "confetti_enabled": _pick_bool(
            incoming.get("confetti_enabled")
            if "confetti_enabled" in incoming
            else base_settings.get("confetti_enabled"),
            True,
        ),
    }

    if not has_incoming and base_settings:
        for key, value in base_settings.items():
            if key not in normalized:
                normalized[key] = value

    return normalized


def _extract_color_from_instruction(instruction: str) -> Optional[str]:
    text = instruction.lower()
    for name, hex_value in COLOR_NAME_TO_HEX.items():
        if re.search(rf"\b{re.escape(name)}\b", text):
            return hex_value
    hex_match = re.search(r"(#[0-9a-fA-F]{3,6})\b", instruction)
    if hex_match:
        return _normalize_hex_color(hex_match.group(1))
    return None


def _apply_instruction_design_hints(instruction: str, settings: dict) -> dict:
    """Patch common design-only requests when the model omits settings keys."""
    color = _extract_color_from_instruction(instruction)
    if not color:
        return settings

    text = instruction.lower()
    out = dict(settings)
    targets: list[str] = []

    if re.search(r"\b(submit|button)\b", text):
        if re.search(r"\b(submit\s*button|button)\b", text) or "submit" in text:
            targets.append("button_color")
    if re.search(r"\b(page|canvas)\s+background\b|\bbackground\s+color\b", text):
        targets.append("background_color")
    elif re.search(r"\b(form|card)\s+background\b", text):
        targets.append("form_bg_color")
    elif "background" in text and not targets:
        targets.append("background_color")

    if re.search(r"\blabel(s)?\b", text) and re.search(
        r"\b(color|colour)\b", text
    ):
        targets.append("label_color")
    if re.search(r"\binput(s)?\b", text) and re.search(
        r"\b(border|outline)\b", text
    ):
        targets.append("input_border_color")

    if not targets and re.search(r"\b(button|submit)\b", text):
        targets.append("button_color")

    for key in targets:
        out[key] = color
    return out


def normalize_draft(
    raw: dict,
    *,
    prompt: str,
    module: str,
    base_settings: Optional[dict] = None,
    base_name: Optional[str] = None,
    base_description: Optional[str] = None,
    existing_fields: Optional[list] = None,
    existing_lead_mapping: Optional[dict] = None,
) -> dict:
    name = (
        str(raw.get("name") or "").strip()
        or (base_name or "").strip()
        or prompt.strip()[:80]
        or "New form"
    )
    description = str(raw.get("description") or base_description or prompt).strip()
    fields = normalize_fields(raw.get("fields") or [])
    if not fields and existing_fields:
        fields = normalize_fields(existing_fields)
    if not fields:
        return _minimal_fallback_draft(prompt, module)

    settings = _normalize_settings(
        raw.get("settings") or {},
        name,
        description,
        base=base_settings,
    )
    settings = _apply_instruction_design_hints(prompt, settings)
    lead_mapping = raw.get("lead_mapping") if isinstance(raw.get("lead_mapping"), dict) else {}
    if existing_lead_mapping:
        merged_mapping = dict(existing_lead_mapping)
        merged_mapping.update(lead_mapping)
        lead_mapping = merged_mapping
    if module == FormModule.LEADS:
        inferred = infer_lead_mapping(fields, module)
        for fid, target in inferred.items():
            if fid not in lead_mapping and target in LEAD_CANONICAL_FIELDS:
                lead_mapping[fid] = target
        # Validate mapping values
        lead_mapping = {
            str(k): str(v)
            for k, v in lead_mapping.items()
            if str(v) in LEAD_CANONICAL_FIELDS
        }
    else:
        lead_mapping = {}

    return {
        "name": name[:200],
        "description": description[:2000],
        "module": module,
        "fields": fields,
        "settings": settings,
        "lead_mapping": lead_mapping,
    }


def _module_context(module: str) -> str:
    if module == FormModule.LEADS:
        return "Lead capture form — submissions route to CRM leads. Include email when appropriate."
    if module == FormModule.EVENTS:
        return "Event registration or signup form — submissions route to events."
    if module == FormModule.DEMO_BOOKINGS:
        return "Demo booking request form — capture contact details and scheduling preferences."
    return "General form."


def _system_prompt(module: str) -> str:
    allowed_types = ", ".join(sorted(ALLOWED_FIELD_TYPES))
    return f"""You generate JSON for a web form builder.
Allowed field types: {allowed_types}.
Do not use embed fields.
Return ONLY valid JSON with keys: name, description, fields, settings, lead_mapping.
Each field must have: type, label; optional: id, required, placeholder, help_text, options (for dropdown/multiselect/radio).
When editing an existing form, preserve field ids unless removing those fields.
Always return the complete fields array and settings object after changes.

settings keys (use hex colors like #2563eb, or color names like blue):
- Content: form_title, form_description, submit_text, success_message, success_followup_text
- After submit: post_submit_action ("thank_you" | "redirect"), redirect_url, redirect_target ("same_tab" | "new_tab")
- Page/card: background_color (page), form_bg_color (card)
- Typography: label_color, label_font_size ("sm" | "md" | "lg"), alignment ("left" | "center")
- Inputs: input_height ("sm" | "md" | "lg"), input_border_radius ("none" | "sm" | "md" | "lg" | "full"), input_border_color
- Button: button_color, button_text_color, button_width ("full" | "half"), button_align ("left" | "center" | "right")
- Layout: vertical_position ("top" | "center"), form_box_width ("default" | "medium" | "large" | "xl" | "full")
- Leads module: default_event_id, default_lead_status, auto_convert_to_lead (boolean), confetti_enabled (boolean)

For design-only instructions (colors, alignment, button style), update settings and keep fields unchanged.
lead_mapping maps field id to lead field: first_name, last_name, email, phone, company, job_title, city, country, linkedin_url, notes.
{_module_context(module)}"""


def _openai_json_chat(*, system: str, user: str) -> dict:
    from common.openai_json import openai_json_chat

    return openai_json_chat(system=system, user=user)


def _call_openai(prompt: str, module: str) -> dict:
    return _openai_json_chat(
        system=_system_prompt(module),
        user=f"Create a form for: {prompt}",
    )


def _call_openai_refine(form: Form, instruction: str) -> dict:
    current = {
        "name": form.name,
        "description": form.description,
        "module": form.module,
        "fields": form.fields or [],
        "settings": form.settings or {},
        "lead_mapping": form.lead_mapping or {},
    }
    return _openai_json_chat(
        system=_system_prompt(form.module),
        user=(
            "Update this existing form based on the instruction. "
            "Return the full updated form JSON.\n\n"
            f"Current form:\n{json.dumps(current)}\n\n"
            f"Instruction: {instruction}"
        ),
    )


def generate_draft_from_prompt(prompt: str, module: str) -> dict:
    """Return normalized form draft dict (does not persist)."""
    last_error: Optional[Exception] = None
    for attempt in range(2):
        try:
            raw = _call_openai(prompt, module)
            return normalize_draft(raw, prompt=prompt, module=module)
        except (json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
            last_error = exc
            logger.warning("Form AI parse attempt %s failed: %s", attempt + 1, exc)
        except Exception as exc:
            raise

    logger.error("Form AI generation failed after retries: %s", last_error)
    return _minimal_fallback_draft(prompt, module)


def generate_form_from_prompt(
    *,
    workspace,
    prompt: str,
    module: str,
    created_by=None,
) -> Form:
    """Generate form draft via AI and persist as draft."""
    from apps.billing.services.credits.context import credits_scope

    with credits_scope(
        workspace_id=getattr(workspace, "id", None),
        user_id=getattr(created_by, "id", None),
        feature="form_ai",
        reference_type="workspace",
        reference_id=str(getattr(workspace, "id", "") or ""),
    ):
        draft = generate_draft_from_prompt(prompt.strip(), module)
    return Form.objects.create(
        workspace=workspace,
        name=draft["name"],
        description=draft.get("description", ""),
        module=draft.get("module", module),
        fields=draft.get("fields", []),
        settings=draft.get("settings", {}),
        lead_mapping=draft.get("lead_mapping", {}),
        created_by=created_by,
    )


def refine_form_from_prompt(*, form: Form, prompt: str) -> Form:
    """Apply an AI edit instruction to an existing form."""
    from apps.billing.services.credits.context import credits_scope

    instruction = prompt.strip()
    last_error: Optional[Exception] = None
    draft: Optional[dict] = None

    for attempt in range(2):
        try:
            with credits_scope(
                workspace_id=getattr(form, "workspace_id", None),
                feature="form_ai",
                reference_type="form",
                reference_id=str(form.id),
            ):
                raw = _call_openai_refine(form, instruction)
            draft = normalize_draft(
                raw,
                prompt=instruction,
                module=form.module,
                base_settings=form.settings or {},
                base_name=form.name,
                base_description=form.description,
                existing_fields=form.fields or [],
                existing_lead_mapping=form.lead_mapping or {},
            )
            break
        except (json.JSONDecodeError, KeyError, TypeError, ValueError) as exc:
            last_error = exc
            logger.warning("Form AI refine attempt %s failed: %s", attempt + 1, exc)

    if draft is None:
        logger.error("Form AI refine failed after retries: %s", last_error)
        raise ValueError("Could not apply AI changes to this form.")

    form.name = draft["name"]
    form.description = draft.get("description", "")
    form.fields = draft.get("fields", [])
    form.settings = draft.get("settings", {})
    form.lead_mapping = draft.get("lead_mapping", {})
    form.save(
        update_fields=[
            "name",
            "description",
            "fields",
            "settings",
            "lead_mapping",
            "updated_at",
        ]
    )
    return form
