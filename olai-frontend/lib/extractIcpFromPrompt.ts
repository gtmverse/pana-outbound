/**
 * Extract Ideal Customer Profile signals from a Discover search prompt
 * and produce a partial WorkspaceICPConfig patch payload.
 */

export type ExtractedIcpPatch = {
  primary_industry?: string;
  preferred_regions?: string[];
  preferred_event_categories?: string[];
  target_industry_verticals?: string[];
  target_job_titles?: string[];
  company_size_range?: { min?: number; max?: number; label?: string };
  per_event_budget_ceiling?: number;
};

const INDUSTRY_PATTERNS: Array<{ re: RegExp; value: string }> = [
  { re: /\b(saas|b2b\s*saas)\b/i, value: "SaaS" },
  { re: /\b(fintech|fin\s*tech)\b/i, value: "FinTech" },
  { re: /\b(healthtech|health\s*tech|healthcare)\b/i, value: "HealthTech" },
  { re: /\b(e-?commerce|ecommerce)\b/i, value: "E-Commerce" },
  { re: /\b(martech|marketing\s*tech)\b/i, value: "MarTech" },
  { re: /\b(cybersecurity|cyber\s*security|info\s*sec)\b/i, value: "Cybersecurity" },
  { re: /\b(ai\b|machine\s*learning|\bml\b)\b/i, value: "AI / ML" },
  { re: /\b(devtools|dev\s*tools|developer\s*tools)\b/i, value: "DevTools" },
  { re: /\b(telecom|telecommunications)\b/i, value: "Other" },
  { re: /\bfashion\b/i, value: "Other" },
];

const REGION_PATTERNS: Array<{ re: RegExp; value: string }> = [
  {
    re: /\b(north\s*america|united\s*states|\busa\b|\bus\b|canada)\b/i,
    value: "US",
  },
  {
    re: /\b(europe|eu\b|uk\b|united\s*kingdom|germany|france|spain|netherlands)\b/i,
    value: "Europe",
  },
  {
    re: /\b(global|worldwide|international)\b/i,
    value: "Global",
  },
  {
    re: /\b(apac|asia|singapore|india|japan|australia)\b/i,
    value: "Global",
  },
];

const ROLE_PATTERNS: Array<{ re: RegExp; value: string }> = [
  { re: /\b(founder|ceo|chief\s*executive)\b/i, value: "Founder / CEO" },
  {
    re: /\b(cto|vp\s*engineering|engineering\s*leader|engineering\s*leaders)\b/i,
    value: "CTO / VP Engineering",
  },
  { re: /\b(ciso|head\s*of\s*it|cio)\b/i, value: "Head of IT" },
  {
    re: /\b(marketing\s*leader|cmo|vp\s*marketing|head\s*of\s*marketing)\b/i,
    value: "Marketing Leader",
  },
  {
    re: /\b(sales\s*leader|vp\s*sales|cro|head\s*of\s*sales|revops)\b/i,
    value: "Sales Leader",
  },
  {
    re: /\b(product\s*leader|cpo|vp\s*product|head\s*of\s*product)\b/i,
    value: "Product Leader",
  },
  { re: /\b(hr\s*directors?|chro|people\s*ops)\b/i, value: "Other" },
];

function parseBudgetCeiling(text: string): number | undefined {
  const m = text.match(
    /(?:under|below|max(?:imum)?|budget(?:\s+of)?|up\s+to)\s*[€$£]?\s*([\d.,]+)\s*([kKmM])?\b|[€$£]\s*([\d.,]+)\s*([kKmM])?\b/,
  );
  if (!m) return undefined;
  const raw = (m[1] || m[3] || "").replace(/,/g, "");
  const suffix = (m[2] || m[4] || "").toLowerCase();
  let n = Number(raw);
  if (!Number.isFinite(n) || n <= 0) return undefined;
  if (suffix === "k") n *= 1000;
  if (suffix === "m") n *= 1_000_000;
  return Math.round(n);
}

function parseCompanySize(
  text: string,
): { min?: number; max?: number; label?: string } | undefined {
  if (/\b(smb|startup|1[\s-–]*50|small\s*business)\b/i.test(text)) {
    return { min: 1, max: 50, label: "SMB" };
  }
  if (/\b(mid[\s-]?market|51[\s-–]*500|200[\s-–]*2,?000)\b/i.test(text)) {
    const rangeMatch = text.match(
      /(\d[\d,]*)\s*[–\-to]+\s*(\d[\d,]*)\s*employees?/i,
    );
    if (rangeMatch) {
      return {
        min: Number(rangeMatch[1].replace(/,/g, "")),
        max: Number(rangeMatch[2].replace(/,/g, "")),
        label: "Mid-market",
      };
    }
    return { min: 51, max: 500, label: "Mid-market" };
  }
  if (/\b(enterprises?|500\+|1000\+|fortune\s*500)\b/i.test(text)) {
    return { min: 500, label: "Enterprise" };
  }
  return undefined;
}

/** Pull ICP-shaped fields from free-text Discover prompts. */
export function extractIcpFromPrompt(prompt: string): ExtractedIcpPatch {
  const text = String(prompt || "").trim();
  if (!text) return {};

  const patch: ExtractedIcpPatch = {};

  const industry = INDUSTRY_PATTERNS.find((p) => p.re.test(text))?.value;
  if (industry) {
    patch.primary_industry = industry;
    patch.preferred_event_categories = [industry];
    patch.target_industry_verticals = [industry];
  }

  const regions = REGION_PATTERNS.filter((p) => p.re.test(text)).map(
    (p) => p.value,
  );
  if (regions.length) {
    patch.preferred_regions = [...new Set(regions)];
  }

  const roles = ROLE_PATTERNS.filter((p) => p.re.test(text)).map((p) => p.value);
  if (roles.length) {
    patch.target_job_titles = [...new Set(roles)];
  }

  const size = parseCompanySize(text);
  if (size) patch.company_size_range = size;

  const budget = parseBudgetCeiling(text);
  if (budget != null) patch.per_event_budget_ceiling = budget;

  return patch;
}

function isBlankString(v: unknown) {
  return v == null || String(v).trim() === "";
}

function isBlankArray(v: unknown) {
  return !Array.isArray(v) || v.length === 0;
}

function isBlankCompanySize(v: unknown) {
  if (!v || typeof v !== "object") return true;
  const o = v as Record<string, unknown>;
  return o.min == null && o.max == null && isBlankString(o.label);
}

/**
 * Only fill empty ICP fields from extracted prompt signals.
 * Never overwrites values already set in Settings → ICP.
 */
export function mergeIcpFillEmpty(
  existing: Record<string, any> | null | undefined,
  extracted: ExtractedIcpPatch,
): Record<string, any> {
  const cur = existing || {};
  const patch: Record<string, any> = {};

  if (extracted.primary_industry && isBlankString(cur.primary_industry)) {
    patch.primary_industry = extracted.primary_industry;
  }
  if (
    extracted.preferred_regions?.length &&
    isBlankArray(cur.preferred_regions)
  ) {
    patch.preferred_regions = extracted.preferred_regions;
  }
  if (
    extracted.preferred_event_categories?.length &&
    isBlankArray(cur.preferred_event_categories)
  ) {
    patch.preferred_event_categories = extracted.preferred_event_categories;
  }
  if (
    extracted.target_industry_verticals?.length &&
    isBlankArray(cur.target_industry_verticals)
  ) {
    patch.target_industry_verticals = extracted.target_industry_verticals;
  }
  if (
    extracted.target_job_titles?.length &&
    isBlankArray(cur.target_job_titles)
  ) {
    patch.target_job_titles = extracted.target_job_titles;
  }
  if (
    extracted.company_size_range &&
    isBlankCompanySize(cur.company_size_range)
  ) {
    patch.company_size_range = extracted.company_size_range;
  }
  if (
    extracted.per_event_budget_ceiling != null &&
    (cur.per_event_budget_ceiling == null ||
      cur.per_event_budget_ceiling === "")
  ) {
    patch.per_event_budget_ceiling = extracted.per_event_budget_ceiling;
  }

  return patch;
}

export function hasIcpPatchFields(patch: Record<string, any>) {
  return Object.keys(patch || {}).length > 0;
}
