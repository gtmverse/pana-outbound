/**
 * Team / Events product surface (events.pana.space).
 * Sibling solo app: olai.pana.space (olai-frontend/).
 */

export const PRODUCT_ID = "events";
export const PRODUCT_NAME = "Pana Outbound";
export const PLAN_SEGMENT = "team";

export function olaiAppOrigin() {
  const raw =
    process.env.NEXT_PUBLIC_OLAI_URL ||
    process.env.NEXT_PUBLIC_INDIVIDUAL_APP_URL ||
    "http://localhost:3002";
  return String(raw).replace(/\/$/, "");
}

export function absoluteOlaiUrl(path = "/") {
  const base = olaiAppOrigin();
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${base}${suffix}`;
}
