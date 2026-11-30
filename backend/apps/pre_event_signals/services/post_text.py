"""Normalize post body text from heterogeneous Apify payloads."""


def normalize_post_text(value) -> str:
    """Coerce Apify/LinkedIn post bodies to a plain string."""
    if value is None:
        return ""
    if isinstance(value, str):
        return value.strip()
    if isinstance(value, dict):
        for key in ("text", "content", "commentary", "value", "body"):
            nested = value.get(key)
            if nested is not None and nested is not value:
                text = normalize_post_text(nested)
                if text:
                    return text
        return ""
    if isinstance(value, list):
        parts = [normalize_post_text(item) for item in value]
        return " ".join(part for part in parts if part).strip()
    return str(value).strip()
