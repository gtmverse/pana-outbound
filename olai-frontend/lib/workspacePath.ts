/**
 * All authenticated workspace routes live under `/events/{workspaceId}/…`.
 * Event catalog list: `/events/{id}/events`. Calendar, create, detail: `/events/{id}/calendar`, etc.
 */

export function workspacePath(
  workspaceId: string | null | undefined,
  /** Absolute app path after workspace segment, e.g. "/dashboard", "/leads/create" */
  path: string,
): string {
  const normalized =
    path === "" || path === "/"
      ? ""
      : path.startsWith("/")
        ? path
        : `/${path}`;
  if (!workspaceId) {
    if (!normalized) return "/events";
    return normalized.startsWith("/events") ? normalized : `/events${normalized}`;
  }
  if (!normalized) {
    return `/events/${workspaceId}`;
  }
  return `/events/${workspaceId}${normalized}`;
}

/**
 * @deprecated Use {@link workspacePath}; it now always prefixes `/events/{workspaceId}`.
 * For the events catalog list use `workspacePath(ws, "/events")`.
 */
export function eventsWorkspacePath(
  workspaceId: string | null | undefined,
  /** e.g. `"/events"`, `/calendar`, `/create`, `/uuid`, `/uuid/edit` */
  path: string,
): string {
  return workspacePath(workspaceId, path);
}

type RouterQueryVals = Record<string, string | string[] | undefined>;

/**
 * When calling `router.push({ pathname: router.pathname, query })`, `pathname` is a
 * template such as `/events/[workspaceId]/leads`. Next.js requires every `[param]` in
 * `query`, or it throws "href interpolation failed". Use this to carry path params from
 * the current URL and merge shallow filter params on top.
 */
export function mergeShallowQuery(
  pathname: string,
  currentQuery: RouterQueryVals,
  patch: RouterQueryVals,
): RouterQueryVals {
  const names = [...pathname.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]);
  const base: RouterQueryVals = {};
  for (const name of names) {
    const v = currentQuery[name];
    if (v !== undefined) base[name] = v;
  }
  return { ...base, ...patch };
}

/** Filter params currently in the URL (excludes dynamic route segments). */
export function currentShallowFilterQuery(
  pathname: string,
  currentQuery: RouterQueryVals,
): Record<string, string> {
  const pathKeys = new Set(
    [...pathname.matchAll(/\[([^\]]+)\]/g)].map((m) => m[1]),
  );
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(currentQuery)) {
    if (pathKeys.has(key) || value === undefined) continue;
    out[key] = Array.isArray(value) ? value[0] : String(value);
  }
  return out;
}

export function shallowFilterQueriesEqual(
  a: Record<string, string>,
  b: Record<string, string>,
): boolean {
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  for (const key of keys) {
    if ((a[key] ?? "") !== (b[key] ?? "")) return false;
  }
  return true;
}

/** router.pathname templates for workspace-scoped app pages */
export const WS = "/events/[workspaceId]" as const;

/** Path + query suffix after `/events/{workspaceId}` from a full asPath. */
export function workspaceSuffixFromAsPath(asPath: string): string {
  const qIdx = asPath.indexOf("?");
  const pathPart = qIdx >= 0 ? asPath.slice(0, qIdx) : asPath;
  const segments = pathPart.split("/").filter(Boolean);
  if (segments[0] === "events" && segments[1] != null && segments.length > 2) {
    return `/${segments.slice(2).join("/")}`;
  }
  return "/dashboard";
}

export function queryStringFromAsPath(asPath: string): string {
  const qIdx = asPath.indexOf("?");
  return qIdx >= 0 ? asPath.slice(qIdx) : "";
}
