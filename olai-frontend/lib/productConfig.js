/**
 * Olai (individual / solo) product surface.
 * Sibling team app: events.pana.space (frontend/).
 */

export const PRODUCT_ID = "olai";
export const PRODUCT_NAME = "Olai";
export const PLAN_SEGMENT = "individual";

export function teamAppOrigin() {
  const raw =
    process.env.NEXT_PUBLIC_TEAM_APP_URL ||
    process.env.NEXT_PUBLIC_EVENTS_APP_URL ||
    "http://localhost:3000";
  return String(raw).replace(/\/$/, "");
}

export function absoluteTeamUrl(path = "/") {
  const base = teamAppOrigin();
  const suffix = path.startsWith("/") ? path : `/${path}`;
  return `${base}${suffix}`;
}
