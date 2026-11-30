/**
 * Persist the last list URL (including query: page, filters, etc.) so record
 * detail "back" can restore pagination instead of resetting to page 1.
 */

import { workspacePath } from "@/lib/workspacePath";

const STORAGE_PREFIX = "list-return:";

function storageKey(workspaceId: string, listPath: string): string {
  return `${STORAGE_PREFIX}${workspaceId}:${listPath}`;
}

function canUseStorage(): boolean {
  return typeof window !== "undefined" && typeof sessionStorage !== "undefined";
}

/** True when asPath is this workspace's list route (query allowed). */
export function isListReturnAsPath(
  asPath: string,
  workspaceId: string,
  listPath: string,
): boolean {
  if (!asPath || !workspaceId || !listPath) return false;
  const expected = workspacePath(workspaceId, listPath).split("?")[0];
  const pathOnly = asPath.split("?")[0];
  return pathOnly === expected;
}

export function saveListReturnUrl(
  workspaceId: string | null | undefined,
  listPath: string,
  asPath: string,
): void {
  if (!workspaceId || !listPath || !asPath || !canUseStorage()) return;
  if (!isListReturnAsPath(asPath, workspaceId, listPath)) return;
  try {
    sessionStorage.setItem(storageKey(workspaceId, listPath), asPath);
  } catch {
    // Ignore quota / private mode errors.
  }
}

export function getListReturnUrl(
  workspaceId: string | null | undefined,
  listPath: string,
): string | null {
  if (!workspaceId || !listPath || !canUseStorage()) return null;
  try {
    const raw = sessionStorage.getItem(storageKey(workspaceId, listPath));
    if (!raw || typeof raw !== "string") return null;
    if (!isListReturnAsPath(raw, workspaceId, listPath)) return null;
    return raw;
  } catch {
    return null;
  }
}

/** Prefer the saved list URL with query; fall back to a clean list path. */
export function resolveListReturnUrl(
  workspaceId: string | null | undefined,
  listPath: string,
): string {
  const saved = getListReturnUrl(workspaceId, listPath);
  if (saved) return saved;
  return workspacePath(workspaceId, listPath);
}

/**
 * Build a Next.js router.replace/push target from a saved asPath.
 * Returns null if asPath is missing/invalid.
 */
export function listReturnAsPathToRouterTarget(
  asPath: string,
  listPathname: string,
  workspaceId: string,
  listPath: string,
): { pathname: string; query: Record<string, string> } | null {
  if (!isListReturnAsPath(asPath, workspaceId, listPath)) return null;
  const search = asPath.includes("?") ? asPath.slice(asPath.indexOf("?") + 1) : "";
  const params = new URLSearchParams(search);
  const query: Record<string, string> = { workspaceId };
  params.forEach((value, key) => {
    if (key === "workspaceId") return;
    query[key] = value;
  });
  return { pathname: listPathname, query };
}
