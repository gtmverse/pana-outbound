#!/usr/bin/env python3
"""Generate Postman collection from OpenAPI schema (no Django required)."""

from __future__ import annotations

import json
import re
from collections import defaultdict
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent
SCHEMA = ROOT / "helpdocs" / "static" / "openapi-schema.yaml"
OUTPUT = ROOT / "postman" / "collections" / "Event_Management_API.postman_collection.json"

PUBLIC_PREFIXES = (
    "/api/public/",
    "/api/auth/signup",
    "/api/auth/login",
    "/api/auth/google",
    "/api/auth/otp/",
    "/api/auth/password-reset/",
    "/api/auth/invite/",
    "/api/auth/token/refresh",
    "/api/auth/signup/eligibility",
    "/health",
    "/healthz",
)

PARAM_VARS = {
    "workspace_id": "{{workspace_id}}",
    "event_id": "{{event_id}}",
    "lead_id": "{{lead_id}}",
    "form_id": "{{form_id}}",
    "card_id": "{{card_id}}",
    "id": "{{id}}",
    "pk": "{{id}}",
    "slug": "{{slug}}",
    "identifier": "{{identifier}}",
    "submission_id": "{{submission_id}}",
    "budget_id": "{{budget_id}}",
    "expense_id": "{{expense_id}}",
    "task_id": "{{task_id}}",
    "asset": "{{asset}}",
}

# OpenAPI schema often omits requestBody for function-based auth views.
MANUAL_BODIES: dict[tuple[str, str], dict] = {
    ("/api/auth/login/", "post"): {
        "email": "user@example.com",
        "password": "password123",
    },
    ("/api/auth/signup/", "post"): {
        "email": "user@example.com",
        "password": "password123",
        "name": "John Doe",
        "workspace_name": "My Company",
    },
    ("/api/auth/signup/eligibility/", "post"): {"email": "user@example.com"},
    ("/api/auth/token/refresh/", "post"): {"refresh": "{{refresh_token}}"},
    ("/api/auth/otp/request/", "post"): {"email": "user@example.com"},
    ("/api/auth/otp/verify/", "post"): {
        "email": "user@example.com",
        "otp": "123456",
    },
    ("/api/auth/password-reset/request/", "post"): {"email": "user@example.com"},
    ("/api/auth/password-reset/confirm/", "post"): {
        "token": "reset-token",
        "password": "newpassword123",
    },
    ("/api/auth/google/", "post"): {"credential": "google-id-token"},
    ("/api/auth/google/mobile/", "post"): {"id_token": "google-id-token"},
}


def postman_path(openapi_path: str) -> str:
    out = openapi_path
    for key, var in PARAM_VARS.items():
        out = out.replace(f"{{{key}}}", var)
    return out


def folder_for(path: str) -> str:
    parts = [p for p in path.strip("/").split("/") if p]
    if parts and parts[0] == "api":
        parts = parts[1:]

    if not parts:
        return "Root"

    if parts[0] in ("health", "healthz"):
        return "Health"

    if parts[0] == "public":
        name = parts[1].replace("-", " ").title() if len(parts) > 1 else "General"
        return f"Public / {name}"

    if parts[0] == "auth":
        return "Authentication"

    if parts[0] == "users":
        return "Users"

    if parts[0] == "business-card":
        return "Business Cards"

    if parts[0] == "v1":
        parts = parts[1:]
        if not parts:
            return "API v1"
        if parts[0] == "workspaces" and (len(parts) == 1 or not parts[1].startswith("{")):
            return "Workspaces (Global)"
        if parts[0] == "billing":
            return "Billing"
        if parts[0] == "onboarding":
            return "Onboarding"
        if parts[0] == "demo-bookings":
            return "Demo Bookings (Global)"
        if parts[0] == "integrations":
            return "Integrations (Global)"
        if parts[0] == "{workspace_id}" and len(parts) >= 2:
            module = parts[1]
            if module == "events" and len(parts) >= 3 and parts[2] == "{event_id}":
                sub = parts[3].replace("-", " ").title() if len(parts) > 3 else "Scoped"
                return f"Events / {sub}"
            return module.replace("-", " ").title()
        return parts[0].replace("-", " ").title()

    return "Other"


def needs_auth(path: str) -> bool:
    if any(path.startswith(p) for p in PUBLIC_PREFIXES):
        return False
    if path.startswith("/api/public/"):
        return False
    return path.startswith("/api/")


def request_name(method: str, path: str, operation: dict) -> str:
    if operation.get("operationId"):
        return operation["operationId"].replace("_", " ").title()
    if operation.get("summary"):
        return operation["summary"]
    tail = path.rstrip("/").split("/")[-1] or path
    tail = tail.replace("{", "").replace("}", "")
    return f"{method.upper()} {tail or 'root'}"


def resolve_schema(schema: dict, components: dict, seen: set | None = None) -> dict:
    if not isinstance(schema, dict):
        return {}
    seen = seen or set()
    if "$ref" in schema:
        ref = schema["$ref"]
        if ref in seen:
            return {}
        seen = seen | {ref}
        name = ref.rsplit("/", 1)[-1]
        target = (components.get("schemas") or {}).get(name) or {}
        return resolve_schema(target, components, seen)
    merged = dict(schema)
    if "allOf" in schema:
        props: dict = {}
        required: list = []
        for part in schema["allOf"]:
            resolved = resolve_schema(part, components, seen)
            props.update(resolved.get("properties") or {})
            required.extend(resolved.get("required") or [])
        merged["properties"] = props
        merged["required"] = list(dict.fromkeys(required))
    return merged


def example_from_schema(
    schema: dict,
    components: dict,
    *,
    writable_only: bool = True,
    seen: set | None = None,
) -> object:
    schema = resolve_schema(schema, components, seen)
    if not schema:
        return {}

    if "example" in schema:
        return schema["example"]
    if "default" in schema:
        return schema["default"]
    if "enum" in schema and schema["enum"]:
        return schema["enum"][0]

    schema_type = schema.get("type")
    if schema_type == "object" or "properties" in schema:
        result = {}
        props = schema.get("properties") or {}
        required = set(schema.get("required") or [])
        for key, prop in props.items():
            if writable_only and prop.get("readOnly"):
                continue
            result[key] = example_from_schema(
                prop, components, writable_only=writable_only
            )
        return result

    if schema_type == "array":
        items = schema.get("items") or {}
        return [example_from_schema(items, components, writable_only=writable_only)]

    if schema_type == "boolean":
        return False
    if schema_type == "integer":
        return schema.get("minimum", 0)
    if schema_type == "number":
        return schema.get("minimum", 0)

    if schema_type == "string" or schema_type is None:
        fmt = schema.get("format")
        if fmt == "email":
            return "user@example.com"
        if fmt == "uuid":
            return "00000000-0000-0000-0000-000000000000"
        if fmt == "date":
            return "2026-01-01"
        if fmt == "date-time":
            return "2026-01-01T00:00:00Z"
        if fmt == "uri":
            return "https://example.com"
        return "string"

    return {}


def build_body(operation: dict, components: dict, method: str, path: str) -> dict | None:
    method = method.lower()
    manual = MANUAL_BODIES.get((path, method))
    if manual is not None:
        raw = json.dumps(manual, indent=2, ensure_ascii=False)
        return {"mode": "raw", "raw": raw, "options": {"raw": {"language": "json"}}}

    content = (operation.get("requestBody") or {}).get("content") or {}

    media = None
    schema = None
    example = None
    for mime in (
        "application/json",
        "application/x-www-form-urlencoded",
        "multipart/form-data",
    ):
        if mime in content:
            media = content[mime]
            schema = media.get("schema") or {}
            example = media.get("example")
            break

    if schema or example is not None:
        if example is None:
            example = example_from_schema(
                schema,
                components,
                writable_only=method in ("post", "put", "patch"),
            )
        raw = json.dumps(example, indent=2, ensure_ascii=False)
        return {"mode": "raw", "raw": raw, "options": {"raw": {"language": "json"}}}

    if method in ("post", "put", "patch"):
        return {
            "mode": "raw",
            "raw": "{}",
            "options": {"raw": {"language": "json"}},
        }

    return None


def make_request(method: str, path: str, operation: dict, components: dict) -> dict:
    url_path = postman_path(path).lstrip("/")
    req: dict = {
        "name": request_name(method, path, operation),
        "request": {
            "method": method.upper(),
            "header": [],
            "url": {
                "raw": f"{{{{base_url}}}}/{url_path}",
                "host": ["{{base_url}}"],
                "path": [p for p in url_path.split("/") if p],
            },
            "description": operation.get("description") or operation.get("summary") or "",
        },
    }

    body = build_body(operation, components, method, path)
    if body:
        req["request"]["header"].append(
            {"key": "Content-Type", "value": "application/json"}
        )
        req["request"]["body"] = body

    if needs_auth(path):
        req["request"]["header"].append(
            {"key": "Authorization", "value": "Bearer {{access_token}}"}
        )

    if path == "/api/auth/login/" and method.lower() == "post":
        req["event"] = [
            {
                "listen": "test",
                "script": {
                    "exec": [
                        "if (pm.response.code === 200) {",
                        "  const jsonData = pm.response.json();",
                        "  if (jsonData.access) {",
                        "    pm.collectionVariables.set('access_token', jsonData.access);",
                        "  }",
                        "  if (jsonData.refresh) {",
                        "    pm.collectionVariables.set('refresh_token', jsonData.refresh);",
                        "  }",
                        "}",
                    ],
                    "type": "text/javascript",
                },
            }
        ]

    return req


def nest_folders(flat: dict[str, list]) -> list:
    items = []
    for folder in sorted(flat.keys(), key=str.lower):
        sub = flat[folder]
        items.append(
            {
                "name": folder,
                "item": sorted(sub, key=lambda x: (x["request"]["method"], x["name"])),
            }
        )
    return items


def main() -> None:
    with SCHEMA.open(encoding="utf-8") as f:
        spec = yaml.safe_load(f)

    grouped: dict[str, list] = defaultdict(list)
    paths = spec.get("paths") or {}
    components = spec.get("components") or {}

    for path, path_item in sorted(paths.items()):
        if not isinstance(path_item, dict):
            continue
        for method, operation in path_item.items():
            if method.lower() not in {"get", "post", "put", "patch", "delete", "head", "options"}:
                continue
            if not isinstance(operation, dict):
                continue
            folder = folder_for(path)
            grouped[folder].append(make_request(method, path, operation, components))

    # Health endpoints not always in OpenAPI
    for health_path in ("/health/", "/health/ready/", "/healthz/"):
        grouped["Health"].append(
            {
                "name": f"GET {health_path.strip('/').replace('/', ' ')}",
                "request": {
                    "method": "GET",
                    "header": [],
                    "url": {
                        "raw": f"{{{{base_url}}}}{health_path}",
                        "host": ["{{base_url}}"],
                        "path": [p for p in health_path.strip("/").split("/") if p],
                    },
                },
            }
        )

    # Endpoints not yet in OpenAPI schema
    extra_ops = [
        (
            "Forms",
            "get",
            "/api/v1/{workspace_id}/forms/{id}/preview/",
            {
                "summary": "Form preview (authenticated)",
                "description": "Preview draft or published forms for workspace editors.",
            },
        ),
    ]
    for folder, method, path, operation in extra_ops:
        grouped[folder].append(make_request(method, path, operation, components))

    collection = {
        "info": {
            "name": "Event Management API",
            "description": (
                "Auto-generated from helpdocs/static/openapi-schema.yaml. "
                "Run Authentication > POST auth login first, then use workspace-scoped routes."
            ),
            "schema": "https://schema.getpostman.com/json/collection/v2.1.0/collection.json",
        },
        "variable": [
            {"key": "base_url", "value": "http://localhost:8000", "type": "string"},
            {"key": "access_token", "value": "", "type": "string"},
            {"key": "refresh_token", "value": "", "type": "string"},
            {"key": "workspace_id", "value": "", "type": "string"},
            {"key": "event_id", "value": "", "type": "string"},
            {"key": "lead_id", "value": "", "type": "string"},
            {"key": "form_id", "value": "", "type": "string"},
            {"key": "card_id", "value": "", "type": "string"},
            {"key": "id", "value": "", "type": "string"},
            {"key": "slug", "value": "", "type": "string"},
        ],
        "item": nest_folders(grouped),
    }

    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    with OUTPUT.open("w", encoding="utf-8") as f:
        json.dump(collection, f, indent=2, ensure_ascii=False)
        f.write("\n")

    total = sum(len(v) for v in grouped.values())
    print(f"Wrote {total} requests in {len(grouped)} folders -> {OUTPUT}")


if __name__ == "__main__":
    main()
