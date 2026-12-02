/** Shared surface tokens for record detail pages (event, lead, expense, etc.). */

import type { NextRouter } from "next/router";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import {
  getListReturnUrl,
  listReturnAsPathToRouterTarget,
} from "@/lib/listReturnUrl";

export const RECORD_DETAIL_BG = "#fbf9f7";
export const RECORD_DETAIL_BORDER = "rgb(242 239 237)";

export const recordDetailBgClass = "bg-record-detail dark:bg-background";

export const recordDetailBorderClass =
  "border-record-detail-border dark:border-border";

export const recordDetailCardClass =
  "rounded-xl border border-record-detail-border bg-white dark:border-border dark:bg-card shadow-xs";

export const recordDetailCardHeaderClass =
  "border-b border-record-detail-border dark:border-border";

export const RECORD_HEADER_BAR =
  "box-border flex h-[55px] w-full shrink-0 border-b border-record-detail-border bg-white dark:border-border dark:bg-card";

export const recordDetailOverviewContentClass = "px-6 py-6";

export const recordDetailEmptyStateClass =
  "rounded-xl border border-dashed border-record-detail-border bg-record-detail/60 dark:border-border/80 dark:bg-card/40";

/** Full-width tab bar — matches lead / event record detail pages. */
export const RECORD_DETAIL_TAB_BAR = cn(
  RECORD_HEADER_BAR,
  "items-end bg-white px-3 pb-2 pt-[7px] dark:bg-card",
);

export const RECORD_DETAIL_TAB_DIVIDER =
  "mx-2.5 mb-2 h-5 w-px shrink-0 bg-record-detail-border dark:bg-border";

export function recordDetailTabButtonClass(isActive: boolean): string {
  return cn(
    "flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors",
    isActive
      ? "bg-primary/10 text-primary dark:bg-primary/15 dark:text-primary font-medium"
      : "text-gray-600 hover:bg-gray-50 hover:text-gray-900 dark:text-gray-400 dark:hover:bg-accent/60 dark:hover:text-gray-100",
  );
}

export function recordDetailTabIconClass(isActive: boolean): string {
  return cn(
    "h-4 w-4 shrink-0",
    isActive
      ? "text-primary dark:text-primary"
      : "text-gray-500 dark:text-gray-400",
  );
}

export function recordDetailTabCountClass(isActive: boolean): string {
  return cn(
    "min-w-[1.375rem] rounded px-1.5 py-0.5 text-center text-xs font-medium tabular-nums",
    isActive
      ? "bg-primary/15 text-primary dark:bg-primary/20 dark:text-primary"
      : "bg-gray-100 text-gray-500 dark:bg-accent dark:text-gray-400",
  );
}

/** Main scroll area padding for record detail tabs. */
export function recordDetailTabContentClass(
  activeTab: string,
  overviewTabId = "overview",
): string {
  return cn(
    "flex-1 overflow-y-auto py-6",
    activeTab === overviewTabId ? "px-6 lg:px-8" : "px-4",
  );
}

const RECORD_DETAIL_PATHS = new Set([
  "/w/[workspaceId]/leads/[id]",
  "/w/[workspaceId]/demo-bookings/[id]",
  "/w/[workspaceId]/autopilot/[id]",
  "/w/[workspaceId]/accounts/[id]",
  "/w/[workspaceId]/email-campaigns/sequences/[id]",
  "/w/[workspaceId]/email-campaigns/broadcasts/[id]",
  "/w/[workspaceId]/linkedin-campaigns/sequences/[id]",
  "/w/[workspaceId]/linkedin-campaigns/sequences/create",
]);

/** List route suffix (after workspace) for each record detail page template. */
const RECORD_DETAIL_BACK_PATHS: Record<string, string> = {
  "/w/[workspaceId]/leads/[id]": "/leads",
  "/w/[workspaceId]/demo-bookings/[id]": "/demo-bookings",
  "/w/[workspaceId]/autopilot/[id]": "/autopilot",
  "/w/[workspaceId]/accounts/[id]": "/accounts",
  "/w/[workspaceId]/email-campaigns/sequences/[id]": "/email-campaigns",
  "/w/[workspaceId]/email-campaigns/broadcasts/[id]": "/email-campaigns",
  "/w/[workspaceId]/linkedin-campaigns/sequences/[id]": "/email-campaigns",
  "/w/[workspaceId]/linkedin-campaigns/sequences/create": "/email-campaigns",
};

export function isRecordDetailPath(pathname: string): boolean {
  return RECORD_DETAIL_PATHS.has(pathname);
}

/** Parent list path for record detail back navigation (not browser history). */
export function getRecordDetailBackPath(pathname: string): string | null {
  return RECORD_DETAIL_BACK_PATHS[pathname] ?? null;
}

export function readWorkspaceIdFromRouter(query: {
  workspaceId?: string | string[];
}): string | null {
  const raw = query.workspaceId;
  if (typeof raw === "string" && raw) return raw;
  if (Array.isArray(raw) && raw[0]) return raw[0];
  return null;
}

const RECORD_DETAIL_LIST_PATHNAMES: Record<string, string> = {
  "/w/[workspaceId]/leads/[id]": "/w/[workspaceId]/leads",
  "/w/[workspaceId]/demo-bookings/[id]":
    "/w/[workspaceId]/demo-bookings",
  "/w/[workspaceId]/autopilot/[id]": "/w/[workspaceId]/autopilot",
  "/w/[workspaceId]/accounts/[id]": "/w/[workspaceId]/accounts",
  "/w/[workspaceId]/email-campaigns/sequences/[id]":
    "/w/[workspaceId]/email-campaigns",
  "/w/[workspaceId]/email-campaigns/broadcasts/[id]":
    "/w/[workspaceId]/email-campaigns",
  "/w/[workspaceId]/linkedin-campaigns/sequences/[id]":
    "/w/[workspaceId]/email-campaigns",
  "/w/[workspaceId]/linkedin-campaigns/sequences/create":
    "/w/[workspaceId]/email-campaigns",
};

/** Next.js client router can leave the detail page mounted after list navigation. */
export const RECORD_DETAIL_FORCE_FULL_NAV = new Set([
  "/w/[workspaceId]/demo-bookings/[id]",
]);

function readWorkspaceIdFromRouterContext(
  router: Pick<NextRouter, "query" | "asPath">,
): string | null {
  return (
    readWorkspaceIdFromRouter(router.query) ??
    router.asPath.match(/^\/w\/([^/?]+)/)?.[1] ??
    null
  );
}

/** True when URL is the list page but Next.js still has a detail page mounted. */
export function isRecordDetailListUrl(
  router: Pick<NextRouter, "pathname" | "asPath" | "query">,
): boolean {
  if (!isRecordDetailPath(router.pathname)) return false;
  const listPath = getRecordDetailBackPath(router.pathname);
  const workspaceId = readWorkspaceIdFromRouterContext(router);
  if (!listPath || !workspaceId) return false;
  const listUrl = workspacePath(workspaceId, listPath).split("?")[0];
  return router.asPath.split("?")[0] === listUrl;
}

/**
 * Detail pages opened from somewhere other than their list (e.g. a campaign's
 * prospect table) carry `?returnTo=<asPath>`. Only same-origin app paths are allowed.
 */
export function readSafeReturnTo(
  query: NextRouter["query"] | undefined,
): string | null {
  const raw = query?.returnTo;
  const value = Array.isArray(raw) ? raw[0] : raw;
  if (typeof value !== "string") return null;
  if (!value.startsWith("/w/") || value.startsWith("//") || value.includes("\\")) {
    return null;
  }
  return value;
}

/** Carry a validated `returnTo` onto another URL (detail → edit → detail). */
export function withReturnTo(href: string, returnTo: string | null): string {
  if (!returnTo) return href;
  const sep = href.includes("?") ? "&" : "?";
  return `${href}${sep}returnTo=${encodeURIComponent(returnTo)}`;
}

/** Navigate from a record detail page to its list (same pattern as leads back). */
export function navigateToRecordList(
  router: NextRouter,
  detailPathname = router.pathname,
): void {
  const returnTo = readSafeReturnTo(router.query);
  if (returnTo) {
    void router.push(returnTo);
    return;
  }

  const listPathname = RECORD_DETAIL_LIST_PATHNAMES[detailPathname];
  const listPath = getRecordDetailBackPath(detailPathname);
  const workspaceId = readWorkspaceIdFromRouterContext(router);
  if (!listPathname || !listPath || !workspaceId) {
    router.back();
    return;
  }

  const saved = getListReturnUrl(workspaceId, listPath);
  const targetAsPath =
    saved || workspacePath(workspaceId, listPath);

  // Demo bookings: client router.replace often updates the URL but keeps
  // the detail page mounted. Full navigation is the reliable fix (same as manual reload).
  if (RECORD_DETAIL_FORCE_FULL_NAV.has(detailPathname)) {
    window.location.assign(targetAsPath);
    return;
  }

  const routerTarget = saved
    ? listReturnAsPathToRouterTarget(
        saved,
        listPathname,
        workspaceId,
        listPath,
      )
    : null;

  void router.replace(
    routerTarget || {
      pathname: listPathname,
      query: (listPathname === "/w/[workspaceId]/email-campaigns" && detailPathname.includes("linkedin-campaigns"))
        ? { workspaceId, tab: "linkedin" }
        : { workspaceId },
    },
  );
}

export function navigateToDemoBookingDetail(
  router: NextRouter,
  workspaceId: string,
  bookingId: string,
): void {
  void router.push({
    pathname: "/w/[workspaceId]/demo-bookings/[id]",
    query: { workspaceId, id: bookingId },
  });
}

/** Full page navigation when client routing cannot leave a detail page. Returns true if handled. */
export function tryLeaveRecordDetailToPath(
  router: NextRouter,
  workspaceId: string,
  path: string,
): boolean {
  const href = path.startsWith("/w/")
    ? path
    : workspacePath(workspaceId, path);
  const listPath = getRecordDetailBackPath(router.pathname);
  const leavingForcedDetail =
    listPath &&
    RECORD_DETAIL_FORCE_FULL_NAV.has(router.pathname) &&
    href.split("?")[0] === workspacePath(workspaceId, listPath).split("?")[0];

  if (leavingForcedDetail) {
    const restored =
      listPath != null ? getListReturnUrl(workspaceId, listPath) : null;
    window.location.assign(restored || href);
    return true;
  }

  return false;
}
