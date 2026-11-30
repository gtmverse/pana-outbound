"""Duplicate a workspace form with fresh field ids and draft status."""
import copy
import secrets

from ..models import Form, FormStatus


def _new_field_id() -> str:
    return f"f_{secrets.token_hex(4)}_{secrets.token_hex(3)}"


def _duplicate_form_name(source: Form) -> str:
    base = (source.name or "Form").strip()
    candidate = f"{base} (Copy)"
    if not Form.objects.filter(workspace=source.workspace, name=candidate).exists():
        return candidate
    n = 2
    while True:
        candidate = f"{base} (Copy {n})"
        if not Form.objects.filter(workspace=source.workspace, name=candidate).exists():
            return candidate
        n += 1


def _remap_fields(fields: list) -> tuple[list, dict[str, str]]:
    id_map: dict[str, str] = {}
    new_fields = []
    for field in fields or []:
        if not isinstance(field, dict):
            continue
        old_id = field.get("id")
        new_field = copy.deepcopy(field)
        new_id = _new_field_id()
        new_field["id"] = new_id
        if old_id:
            id_map[str(old_id)] = new_id
        new_fields.append(new_field)
    return new_fields, id_map


def _remap_lead_mapping(mapping: dict, id_map: dict[str, str]) -> dict:
    if not mapping:
        return {}
    return {
        id_map[k]: v
        for k, v in mapping.items()
        if k in id_map and v
    }


def _remap_email_settings(settings: dict, id_map: dict[str, str]) -> dict:
    if not settings:
        return {}
    out = copy.deepcopy(settings)
    reply = (out.get("reply_to_field_id") or "").strip()
    if reply and reply in id_map:
        out["reply_to_field_id"] = id_map[reply]
    return out


def duplicate_form(source: Form, *, created_by=None) -> Form:
    """Create a draft copy of *source* in the same workspace."""
    new_fields, id_map = _remap_fields(source.fields or [])

    return Form.objects.create(
        workspace=source.workspace,
        name=_duplicate_form_name(source),
        description=source.description or "",
        status=FormStatus.DRAFT,
        module=source.module,
        fields=new_fields,
        settings=copy.deepcopy(source.settings or {}),
        lead_mapping=_remap_lead_mapping(source.lead_mapping or {}, id_map),
        email_settings=_remap_email_settings(source.email_settings or {}, id_map),
        view_count=0,
        created_by=created_by,
    )
