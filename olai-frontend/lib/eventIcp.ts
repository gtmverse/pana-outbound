export const TARGET_ICP_FIELD_HINT =
  "Describe who you want to meet at this event (roles, industries, company size, geography). A detailed target ICP helps us score pre-event signals, evaluate lead fit, and improve recommendations for this event. Leave blank to use your workspace default ICP.";

export const TARGET_ICP_PLACEHOLDER =
  "e.g. VP Sales and RevOps leaders at B2B SaaS companies with 200–2,000 employees in North America";

export function normalizeTargetIcp(value: unknown): string {
  if (value == null) return "";
  return String(value).trim();
}

export function targetIcpPayload(value: unknown): string {
  return normalizeTargetIcp(value);
}
