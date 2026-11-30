/**
 * Infer Lead column target for a capture field (mirrors backend label/type rules).
 * Returns undefined when the field should stay unmapped (raw_payload only).
 */
export function inferCaptureMapsTo(field: {
  id?: string;
  type?: string;
  label?: string;
}): string | undefined {
  const id = (field.id || "").trim().toLowerCase();
  if (
    id === "name" ||
    id === "full_name" ||
    id === "display_name"
  ) {
    return "display_name";
  }
  if (id === "email" || id === "work_email" || id === "e_mail") return "email";
  if (id === "phone" || id === "mobile") return "phone";
  if (id === "company") return "company";
  if (id === "job_title") return "job_title";
  if (id === "website") return "website";
  if (id === "linkedin" || id === "linkedin_url") return "linkedin_url";
  if (id === "city") return "city";
  if (id === "state") return "state";
  if (id === "country") return "country";
  if (id === "notes") return "notes";
  if (id === "first_name") return "first_name";
  if (id === "last_name") return "last_name";
  if (id === "consent") return "consent";

  const type = (field.type || "text").toLowerCase();
  if (type === "email") return "email";
  if (type === "phone") return "phone";

  const label = (field.label || "").trim();
  if (!label) return undefined;

  const rules: Array<[RegExp, string]> = [
    [/\b(work\s*)?email\b/i, "email"],
    [/\b(e-?mail|mail)\b/i, "email"],
    [/\b(phone|mobile|cell)\b/i, "phone"],
    [/\b(company|organization|organisation|org|employer)\b/i, "company"],
    [/\b(job\s*title|title|role|position)\b/i, "job_title"],
    [/\b(first\s*name|given\s*name)\b/i, "first_name"],
    [/\b(last\s*name|surname|family\s*name)\b/i, "last_name"],
    [/\b(full\s*name|name)\b/i, "display_name"],
    [/\b(city|town)\b/i, "city"],
    [/\b(state|province|region)\b/i, "state"],
    [/\bcountry\b/i, "country"],
    [/\blinkedin\b/i, "linkedin_url"],
    [/\b(website|url|site)\b/i, "website"],
    [/\b(notes|comments|message)\b/i, "notes"],
  ];

  for (const [pattern, target] of rules) {
    if (pattern.test(label)) return target;
  }
  return undefined;
}
