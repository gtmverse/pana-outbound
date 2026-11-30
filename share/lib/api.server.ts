import "server-only";

import { headers } from "next/headers";
import { getApiBaseUrl, getShareOrigin } from "@/lib/api";
import { isShareAppHost } from "@/lib/publicBaseDomain";

const PUBLIC_FETCH_OPTIONS: RequestInit = { cache: "no-store" };

/**
 * Forward the real visitor IP and User-Agent when the share app server-calls Django.
 * Without this, scans record Vercel/Railway edge IP (e.g. Ashburn) and "desktop".
 */
export function getVisitorForwardHeaders(req: Request): HeadersInit {
  const headers: Record<string, string> = {};

  const userAgent = req.headers.get("user-agent");
  if (userAgent) {
    headers["User-Agent"] = userAgent;
  }

  const visitorIp =
    req.headers.get("x-vercel-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() ||
    req.headers.get("x-real-ip")?.trim() ||
    null;

  if (visitorIp) {
    headers["X-Forwarded-For"] = visitorIp;
  }

  return headers;
}

export type PublicFetchFailure = "not_found" | "api_unreachable";

export type PublicFetchResult<T> =
  | { ok: true; data: T }
  | { ok: false; reason: PublicFetchFailure };

/** Resolve share origin on the server from env or incoming request headers. */
export async function getShareOriginFromRequest(): Promise<string> {
  const h = await headers();
  const host = (h.get("host") || "").split(":")[0];
  if (host && isShareAppHost(host)) {
    const proto =
      h.get("x-forwarded-proto") ??
      (host.includes("localhost") ? "http" : "https");
    return `${proto}://${host}`.replace(/\/$/, "");
  }

  const fromEnv = getShareOrigin();
  if (fromEnv) return fromEnv;

  if (!host) return "";

  const proto =
    h.get("x-forwarded-proto") ??
    (host.includes("localhost") ? "http" : "https");
  return `${proto}://${host}`.replace(/\/$/, "");
}

async function fetchPublicJson<T>(path: string): Promise<PublicFetchResult<T>> {
  const apiBase = getApiBaseUrl();
  const url = `${apiBase}${path}`;

  if (
    process.env.NODE_ENV === "production" &&
    /localhost|127\.0\.0\.1/.test(apiBase)
  ) {
    console.error(
      "[share] NEXT_PUBLIC_API_URL (or API_URL) is unset — server fetch defaults to localhost.",
    );
  }

  try {
    const res = await fetch(url, PUBLIC_FETCH_OPTIONS);
    if (res.status === 404) {
      return { ok: false, reason: "not_found" };
    }
    if (!res.ok) {
      console.error(`[share] API ${res.status} for ${url}`);
      return { ok: false, reason: "api_unreachable" };
    }
    return { ok: true, data: (await res.json()) as T };
  } catch (error) {
    console.error(`[share] API fetch failed for ${url}`, error);
    return { ok: false, reason: "api_unreachable" };
  }
}

export function fetchPublicEvent(id: string) {
  return fetchPublicJson<Record<string, unknown>>(`/public/events/${id}/`);
}

export function fetchPublicForm(id: string) {
  return fetchPublicJson<Record<string, unknown>>(`/public/forms/${id}/`);
}

export function fetchPublicBusinessCard(id: string) {
  return fetchPublicJson<Record<string, unknown>>(
    `/public/business-cards/${id}/`,
  );
}

export function fetchPublicBadge(eventId: string, slug: string) {
  return fetchPublicJson<Record<string, unknown>>(
    `/public/badges/${encodeURIComponent(eventId)}/${encodeURIComponent(slug)}/`,
  );
}

export function fetchAttendeePortal(code: string) {
  return fetchPublicJson<Record<string, unknown>>(
    `/public/attendee/${encodeURIComponent(code)}/`,
  );
}

export function fetchPublicLandingPage(id: string) {
  return fetchPublicJson<Record<string, unknown>>(
    `/public/landing-pages/${encodeURIComponent(id)}/`,
  );
}
