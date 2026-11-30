/**
 * Lead detail GET may return a flat object or a wrapped payload depending on
 * proxies / older clients. Normalize to a single lead-shaped object.
 */
export function normalizeLeadApiResponse(payload: unknown): Record<string, unknown> | null {
  if (payload == null || typeof payload !== "object") return null;

  const o = payload as Record<string, unknown>;

  const looksLikeLead = (x: unknown): x is Record<string, unknown> =>
    !!x &&
    typeof x === "object" &&
    ("first_name" in x || "email" in x || "display_name" in x || "slug" in x);

  if (looksLikeLead(o)) return o;

  const inner = o.data;
  if (looksLikeLead(inner)) return inner;

  const results = o.results;
  if (Array.isArray(results) && results.length > 0 && looksLikeLead(results[0])) {
    return results[0] as Record<string, unknown>;
  }

  return o;
}

/** Merge snake_case API fields with optional camelCase duplicates. */
export function mergeLeadFieldAliases(lead: Record<string, unknown>): Record<string, unknown> {
  const pick = (snake: string, camel: string) => {
    const a = lead[snake];
    const b = lead[camel];
    if (a !== undefined && a !== null && a !== "") return a;
    if (b !== undefined && b !== null && b !== "") return b;
    return a !== undefined ? a : b;
  };

  return {
    ...lead,
    next_follow_up_date: pick("next_follow_up_date", "nextFollowUpDate"),
    state: pick("state", "state"),
    city: pick("city", "city"),
    country: pick("country", "country"),
    preferred_contact_method: pick(
      "preferred_contact_method",
      "preferredContactMethod",
    ),
    annual_revenue: pick("annual_revenue", "annualRevenue"),
    company_size: pick("company_size", "companySize"),
    employee_count: pick("employee_count", "employeeCount"),
    event_interest_level: pick("event_interest_level", "eventInterestLevel"),
  };
}
