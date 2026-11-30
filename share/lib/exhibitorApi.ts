/**
 * Exhibitor portal API client. Exhibitors sign in with their own account, so
 * requests carry `Authorization: Exhibitor <token>` instead of a Pana session.
 */

import { API_URL } from "@/lib/api";

const TOKEN_KEY = "pana.exhibitor.token";

export function getExhibitorToken(): string | null {
  try {
    return window.localStorage.getItem(TOKEN_KEY);
  } catch {
    return null;
  }
}

export function setExhibitorToken(token: string): void {
  try {
    window.localStorage.setItem(TOKEN_KEY, token);
  } catch {
    // Private mode: the session lasts for this page only.
  }
}

export function clearExhibitorToken(): void {
  try {
    window.localStorage.removeItem(TOKEN_KEY);
  } catch {
    // ignore
  }
}

export class ExhibitorApiError extends Error {
  status: number;
  code?: string;
  data: Record<string, unknown>;

  constructor(message: string, status: number, data: Record<string, unknown>) {
    super(message);
    this.status = status;
    this.code = typeof data.code === "string" ? data.code : undefined;
    this.data = data;
  }
}

function messageFrom(data: Record<string, unknown>, status: number): string {
  if (typeof data.detail === "string") return data.detail;
  for (const value of Object.values(data)) {
    if (Array.isArray(value) && typeof value[0] === "string") return value[0];
    if (typeof value === "string") return value;
  }
  return status === 429 ? "Too many attempts. Please wait a few minutes." : "Something went wrong. Please try again.";
}

export async function exhibitorFetch<T = Record<string, unknown>>(
  path: string,
  init: RequestInit & { json?: unknown; auth?: boolean } = {},
): Promise<T> {
  const { json, auth = true, headers, ...rest } = init;
  const h = new Headers(headers);
  if (json !== undefined) h.set("Content-Type", "application/json");
  const token = auth ? getExhibitorToken() : null;
  if (token) h.set("Authorization", `Exhibitor ${token}`);
  const res = await fetch(`${API_URL}/public/exhibitor${path}`, {
    ...rest,
    headers: h,
    body: json !== undefined ? JSON.stringify(json) : rest.body,
  });
  if (res.status === 204) return null as T;
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) {
    if (res.status === 401 && auth) clearExhibitorToken();
    throw new ExhibitorApiError(messageFrom(data, res.status), res.status, data);
  }
  return data as T;
}

/** Download a CSV from an authenticated endpoint. */
export async function exhibitorDownload(path: string, filename: string): Promise<void> {
  const token = getExhibitorToken();
  const res = await fetch(`${API_URL}/public/exhibitor${path}`, {
    headers: token ? { Authorization: `Exhibitor ${token}` } : {},
  });
  if (!res.ok) throw new ExhibitorApiError("Download failed", res.status, {});
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export type BoothSummary = {
  booth_code: string;
  company_name: string;
  tier: string;
  booth_number: string;
  logo_url: string;
  role: "admin" | "staff";
  event: { name: string; start_date: string | null; end_date: string | null; venue_name: string; city: string };
  organizer_name: string;
};

export type AccountPayload = {
  token?: string;
  account: { id: string; email: string; name: string };
  booths: BoothSummary[];
};

export type Booth = {
  booth_code: string;
  company_name: string;
  tier: string;
  booth_number: string;
  description: string;
  logo_url: string;
  website: string;
  contact_email: string;
  lead_capture_enabled: boolean;
  role: "admin" | "staff";
  event: {
    name: string;
    start_date: string | null;
    end_date: string | null;
    start_time: string | null;
    venue_name: string;
    city: string;
  };
  organizer_name: string;
  stats: { leads: number; hot: number; warm: number; cold: number; team: number };
};

export type BoothLead = {
  id: string;
  display_name: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  company: string;
  job_title: string;
  source: "scan" | "manual";
  rating: "" | "hot" | "warm" | "cold";
  status: "new" | "contacted" | "qualified" | "won" | "lost";
  notes: string;
  captured_by_name: string;
  created_at: string;
};

export type BoothMember = {
  id: string;
  email: string;
  name: string;
  role: "admin" | "staff";
  status: "invited" | "active";
  invite_url?: string;
};

export const TIER_LABELS: Record<string, string> = {
  platinum: "Platinum",
  gold: "Gold",
  silver: "Silver",
  bronze: "Bronze",
  partner: "Partner",
  exhibitor: "Exhibitor",
};

export function formatEventDate(value: string | null): string {
  if (!value) return "";
  const d = new Date(`${value}T00:00:00`);
  if (Number.isNaN(d.getTime())) return "";
  return d.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}
