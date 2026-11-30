export const MAP_LINK_INVALID = "Map link is invalid.";

export function validateMapLinkForSubmit(raw) {
  if (raw == null) return { ok: true, value: "" };
  const trimmed = String(raw).trim();
  if (!trimmed) return { ok: true, value: "" };
  let value = trimmed;
  if (!/^https?:\/\//i.test(value)) value = `https://${value}`;
  let parsed;
  try {
    parsed = new URL(value);
  } catch {
    return { ok: false, message: MAP_LINK_INVALID };
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return { ok: false, message: MAP_LINK_INVALID };
  }
  return { ok: true, value };
}

export function mapLinkErrorFromApiDetails(details) {
  if (!details || typeof details !== "object") return null;
  const v = details.map_link;
  if (v == null) return null;
  return Array.isArray(v) ? v[0] : String(v);
}
