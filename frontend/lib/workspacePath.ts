/**
 * All authenticated workspace routes live under `/w/{workspaceId}/…`.
 */

export function workspacePath(
  workspaceId: string | null | undefined,
  /** Absolute app path after workspace segment, e.g. "/home", "/leads/create" */
  path: string,
): string {
  const normalized =
    path === "" || path === "/"
      ? ""
      : path.startsWith("/")
        ? path
        : `/${path}`;
  if (!workspaceId) {
    if (!normalized) return "/";
    return normalized;
  }
  if (!normalized) {
    return `/w/${workspaceId}`;
  }
  return `/w/${workspaceId}${normalized}`;
}

/**
 * @deprecated Use {@link workspacePath}.
 */
export function eventsWorkspacePath(
  workspaceId: string | null | undefined,
  path: string,
): string {
  return workspacePath(workspaceId, path);
}

type RouterQueryVals = Record<string, string | string[] | undefined>;

/**
 * When calling `router.push({ pathname: router.pathname, query })`, `pathname` is a
 * template such as `/w/[workspaceId]/leads`. Next.js requires every `[param]` in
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
export const WS = "/w/[workspaceId]" as const;

/** Path + query suffix after `/w/{workspaceId}` from a full asPath. */
export function workspaceSuffixFromAsPath(asPath: string): string {
  const qIdx = asPath.indexOf("?");
  const pathPart = qIdx >= 0 ? asPath.slice(0, qIdx) : asPath;
  const segments = pathPart.split("/").filter(Boolean);
  if (segments[0] === "w" && segments[1] != null && segments.length > 2) {
    return `/${segments.slice(2).join("/")}`;
  }
  return "/home";
}

export function queryStringFromAsPath(asPath: string): string {
  const qIdx = asPath.indexOf("?");
  return qIdx >= 0 ? asPath.slice(qIdx) : "";
}
