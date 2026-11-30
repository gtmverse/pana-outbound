// Vendored from olai-frontend/lib/get-name-initial.ts by scripts/sync-card-render.sh — do not edit here.
function coerceDisplayText(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value);
  }
  return "";
}

function initialsFromWords(parts: string[]): string {
  const cleaned = parts.map((p) => p.trim()).filter(Boolean);
  if (cleaned.length >= 2) {
    const first = cleaned[0].charAt(0);
    const last = cleaned[cleaned.length - 1].charAt(0);
    if (first && last) {
      return `${first}${last}`.toLocaleUpperCase();
    }
  }

  const word = cleaned[0] ?? "";
  if (word.length >= 2) {
    return word.slice(0, 2).toLocaleUpperCase();
  }
  if (word.length === 1) {
    return word.charAt(0).toLocaleUpperCase();
  }
  return "";
}

function initialsFromDisplayName(displayName: unknown): string {
  const trimmed = coerceDisplayText(displayName).trim();
  if (!trimmed) return "";
  return initialsFromWords(trimmed.split(/\s+/));
}

function initialsFromEmailLocal(email: unknown): string {
  const trimmed = coerceDisplayText(email).trim();
  if (!trimmed) return "";

  const local = trimmed.includes("@")
    ? (trimmed.split("@")[0] ?? "").trim()
    : trimmed;
  if (!local) return "";

  const dotted = local.split(/[._-]+/);
  if (dotted.length >= 2) {
    return initialsFromWords(dotted);
  }

  if (local.length >= 2) {
    return local.slice(0, 2).toLocaleUpperCase();
  }
  return local.charAt(0).toLocaleUpperCase();
}

/**
 * Up to two-letter avatar initials:
 * - "John Doe" → JD
 * - "Gowtham" → GO
 * Falls back to email local-part, then legacy seed, then "U".
 */
export function getNameInitial(
  displayName: unknown,
  emailOrFallback?: unknown,
  legacySeed?: unknown,
): string {
  const fromName = initialsFromDisplayName(displayName);
  if (fromName) return fromName;

  const fromEmail = initialsFromEmailLocal(emailOrFallback);
  if (fromEmail) return fromEmail;

  const fromSeed = initialsFromDisplayName(legacySeed);
  if (fromSeed) return fromSeed;

  return "U";
}
