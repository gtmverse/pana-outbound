export type FormShareUtmOptions = {
  formId: string;
  formName?: string | null;
  workspaceSlug?: string | null;
  shareUtm?: {
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    utm_term?: string;
    utm_content?: string;
  } | null;
};

const UTM_KEYS = [
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
] as const;

/** Append UTM params only when explicitly set in form share settings. */
export function appendFormUtmParams(
  url: string,
  opts: FormShareUtmOptions,
): string {
  if (!url) return url;
  const custom = opts.shareUtm || {};
  const hasAny = UTM_KEYS.some((key) => (custom[key] || "").trim());
  if (!hasAny) return url;

  try {
    const u = new URL(url);
    for (const key of UTM_KEYS) {
      const val = (custom[key] || "").trim();
      if (val && !u.searchParams.has(key)) {
        u.searchParams.set(key, val);
      }
    }
    return u.toString();
  } catch {
    return url;
  }
}
