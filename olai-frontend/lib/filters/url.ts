import type { FilterCondition, FilterOperator } from "./types";

const FLT_PARAM = "flt";

/** Encode one condition as field|operator|value (value URI-encoded). */
export function encodeCondition(condition: FilterCondition): string {
  const value =
    condition.operator === "empty" || condition.operator === "not_empty"
      ? "1"
      : condition.value ?? "";
  return `${condition.field}|${condition.operator}|${encodeURIComponent(value)}`;
}

export function decodeConditionToken(
  token: string,
  id: string,
): FilterCondition | null {
  const raw = String(token || "").trim();
  if (!raw) return null;
  const first = raw.indexOf("|");
  const second = first >= 0 ? raw.indexOf("|", first + 1) : -1;
  if (first < 0 || second < 0) return null;
  const field = raw.slice(0, first).trim();
  const operator = raw.slice(first + 1, second).trim() as FilterOperator;
  const valueEnc = raw.slice(second + 1);
  if (!field || !operator) return null;
  let value = "";
  try {
    value = decodeURIComponent(valueEnc);
  } catch {
    value = valueEnc;
  }
  return { id, field, operator, value };
}

function asArray(value: unknown): string[] {
  if (value == null) return [];
  if (Array.isArray(value)) return value.map(String);
  return [String(value)];
}

/** Read `flt` query params into conditions. */
export function parseConditionsFromQuery(
  query: Record<string, unknown>,
): FilterCondition[] {
  const tokens = asArray(query[FLT_PARAM]);
  const out: FilterCondition[] = [];
  tokens.forEach((token, i) => {
    const c = decodeConditionToken(token, `c${i}-${token.slice(0, 12)}`);
    if (c) out.push({ ...c, id: `c${i}` });
  });
  return out;
}

/** Build query patch entries for conditions (only `flt` keys). */
export function conditionsToQueryParams(
  conditions: FilterCondition[],
): Record<string, string | string[]> {
  // Keep draft rows (empty value) so "Add filter" shows a row immediately.
  if (!conditions.length) return { [FLT_PARAM]: [] };
  return { [FLT_PARAM]: conditions.map(encodeCondition) };
}

export { FLT_PARAM };
