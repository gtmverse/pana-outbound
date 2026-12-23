import type { NextRouter } from "next/router";
import type { UrlObject } from "url";

/**
 * Settings open as a popup over the page the user is on, addressed by
 * `?settings=<section>` on that page's URL (section = the path after
 * `/settings/`, e.g. "agent", "team", "integrations/chili-piper").
 *
 * The old `/w/<id>/settings/<section>` routes still work: they reopen the
 * popup over the last app page the user was on (see SettingsLayout).
 */
export const SETTINGS_QUERY_KEY = "settings";
export const DEFAULT_SETTINGS_SECTION = "agent";

const LAST_APP_PATH_KEY = "pana_last_app_path";
const BASE_QUERY_KEYS_KEY = "pana_settings_base_query_keys";

const SECTION_ALIASES: Record<string, string> = {
  "": DEFAULT_SETTINGS_SECTION,
  index: DEFAULT_SETTINGS_SECTION,
  billing: "plans",
};

const SETTINGS_ROUTE = /^\/w\/([^/?#]+)\/settings(?:\/([^?#]*))?\/?$/;

export function normalizeSettingsSection(section: string | null | undefined): string {
  const s = String(section ?? "")
    .trim()
    .replace(/^\/+|\/+$/g, "")
    .replace(/\/index$/, "");
  return SECTION_ALIASES[s] ?? s;
}

/** "/settings/team" or "/w/<id>/settings/team" -> "team". */
export function settingsSectionFromPath(path: string): string {
  const clean = path.split(/[?#]/)[0];
  const ws = clean.match(SETTINGS_ROUTE);
  if (ws) return normalizeSettingsSection(ws[2]);
  const rel = clean.match(/^\/settings(?:\/(.*))?$/);
  return normalizeSettingsSection(rel ? rel[1] : "");
}

/** Parses an in-app href that points at a settings route. */
export function parseSettingsHref(
  href: string,
): { workspaceId: string; section: string; query: Record<string, string> } | null {
  let url: URL;
  try {
    url = new URL(href, "http://app.local");
  } catch {
    return null;
  }
  if (typeof window !== "undefined" && url.host !== "app.local" && url.origin !== window.location.origin) {
    return null;
  }
  const m = url.pathname.match(SETTINGS_ROUTE);
  if (!m) return null;
  const query: Record<string, string> = {};
  url.searchParams.forEach((v, k) => {
    query[k] = v;
  });
  return { workspaceId: m[1], section: normalizeSettingsSection(m[2]), query };
}

export function currentSettingsSection(router: NextRouter): string | null {
  const raw = router.query[SETTINGS_QUERY_KEY];
  const v = Array.isArray(raw) ? raw[0] : raw;
  return typeof v === "string" && v !== "" ? normalizeSettingsSection(v) : null;
}

/** Route params of a pathname template, e.g. workspaceId and id for /w/[workspaceId]/leads/[id]. */
function routeParamKeys(pathname: string): string[] {
  return Array.from(pathname.matchAll(/\[\[?\.{0,3}([^\]]+)\]\]?/g), (m) => m[1]);
}

function readBaseKeys(): string[] | null {
  try {
    const raw = sessionStorage.getItem(BASE_QUERY_KEYS_KEY);
    return raw ? (JSON.parse(raw) as string[]) : null;
  } catch {
    return null;
  }
}

function writeBaseKeys(keys: string[]) {
  try {
    sessionStorage.setItem(BASE_QUERY_KEYS_KEY, JSON.stringify(keys));
  } catch {
    /* storage unavailable */
  }
}

/**
 * The query the page had before settings opened: its route params plus the
 * keys it had then. Anything else (a settings page's own `?tab=`, an OAuth
 * `?mailbox=connected`) belongs to settings and goes when it closes.
 */
function baseQuery(router: NextRouter): Record<string, string | string[] | undefined> {
  const keep = new Set([...routeParamKeys(router.pathname), ...(readBaseKeys() ?? [])]);
  const out: Record<string, string | string[] | undefined> = {};
  for (const [k, v] of Object.entries(router.query)) {
    if (k !== SETTINGS_QUERY_KEY && keep.has(k)) out[k] = v;
  }
  return out;
}

/** URL of the current page with settings open at `section`. */
export function settingsModalUrl(
  router: NextRouter,
  section: string,
  extraQuery: Record<string, string> = {},
): UrlObject {
  const open = currentSettingsSection(router) != null;
  const query = open ? baseQuery(router) : { ...router.query };
  delete query[SETTINGS_QUERY_KEY];
  return {
    pathname: router.pathname,
    query: { ...query, ...extraQuery, [SETTINGS_QUERY_KEY]: normalizeSettingsSection(section) },
  };
}

/** Opens (or switches) the settings popup over the current page. */
export function openSettings(
  router: NextRouter,
  section: string = DEFAULT_SETTINGS_SECTION,
  extraQuery: Record<string, string> = {},
) {
  if (currentSettingsSection(router) == null) {
    writeBaseKeys(Object.keys(router.query).filter((k) => k !== SETTINGS_QUERY_KEY));
  }
  return router.push(settingsModalUrl(router, section, extraQuery), undefined, {
    shallow: true,
    scroll: false,
  });
}

export function closeSettings(router: NextRouter) {
  const query = baseQuery(router);
  try {
    sessionStorage.removeItem(BASE_QUERY_KEYS_KEY);
  } catch {
    /* storage unavailable */
  }
  return router.push({ pathname: router.pathname, query }, undefined, { shallow: true, scroll: false });
}

/**
 * Where a settings page should send the user to drop its own query params
 * (e.g. after reading an OAuth result): the popup as it is, or the plain
 * settings route outside it.
 */
export function settingsCleanUrl(router: NextRouter, settingsRoute: string): string | UrlObject {
  const section = currentSettingsSection(router);
  if (section == null) return settingsRoute;
  return settingsModalUrl(router, section);
}

/** Remembers the last app page outside settings, so a settings URL can reopen over it. */
export function rememberAppPath(asPath: string) {
  if (!asPath.startsWith("/w/") || SETTINGS_ROUTE.test(asPath.split(/[?#]/)[0])) return;
  try {
    const url = new URL(asPath, "http://app.local");
    url.searchParams.delete(SETTINGS_QUERY_KEY);
    sessionStorage.setItem(LAST_APP_PATH_KEY, url.pathname + url.search);
  } catch {
    /* storage unavailable */
  }
}

/**
 * The URL a direct settings route turns into: the last app page in the same
 * workspace (home if none) with the popup open at that section, keeping the
 * settings route's own query (OAuth results, tabs).
 */
export function settingsRouteToModalUrl(
  workspaceId: string,
  section: string,
  routeQuery: Record<string, string | string[] | undefined>,
): string {
  let background = `/w/${workspaceId}/home`;
  try {
    const last = sessionStorage.getItem(LAST_APP_PATH_KEY);
    if (last && last.startsWith(`/w/${workspaceId}/`)) background = last;
  } catch {
    /* storage unavailable */
  }
  const url = new URL(background, "http://app.local");
  writeBaseKeys(Array.from(url.searchParams.keys()));
  for (const [k, v] of Object.entries(routeQuery)) {
    if (k === "workspaceId" || v == null) continue;
    url.searchParams.set(k, Array.isArray(v) ? v[0] : v);
  }
  url.searchParams.set(SETTINGS_QUERY_KEY, normalizeSettingsSection(section));
  return url.pathname + url.search;
}
