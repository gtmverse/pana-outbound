/**
 * Workspace custom public hostnames (forms, events, business cards).
 */

import {
  getAppOrigin,
  getSharePlatformOrigin,
  getWorkspaceSubdomainBase,
  isWorkspaceSubdomainRoutingAvailable,
} from "./publicBaseDomain";

export type PublicHostServiceType =
  | "share"
  | "forms"
  | "events"
  | "business_cards";

export type WorkspacePublicHost = {
  id: string;
  hostname: string;
  service_type: PublicHostServiceType;
  service_type_label?: string;
  is_primary: boolean;
  status: string;
  status_label?: string;
  verified_at?: string | null;
  provider?: string;
  last_error?: string;
  dns?: {
    hostname: string;
    cname_host: string;
    cname_target: string;
    txt_host: string;
    txt_value: string;
    vercel_note?: string;
  } | null;
  created_at?: string;
  updated_at?: string;
};

export const PUBLIC_HOST_SERVICE_OPTIONS: Array<{
  value: PublicHostServiceType;
  label: string;
  description: string;
  resourceLabel: string;
}> = [
  {
    value: "share",
    label: "All public pages",
    description: "Forms, event landings, and business cards on one domain.",
    resourceLabel: "Share",
  },
  {
    value: "forms",
    label: "Forms",
    description: "Registration and lead capture forms only.",
    resourceLabel: "Forms",
  },
  {
    value: "events",
    label: "Events & landing pages",
    description: "Event landing pages and public event URLs.",
    resourceLabel: "Events",
  },
  {
    value: "business_cards",
    label: "Business cards",
    description: "Digital business card profiles.",
    resourceLabel: "Business cards",
  },
];

const RESOURCE_TO_SERVICE: Record<string, PublicHostServiceType> = {
  form: "forms",
  event: "events",
  bc: "business_cards",
  lp: "events",
};

export function serviceTypeForResource(
  type: "form" | "event" | "bc" | "lp",
): PublicHostServiceType {
  return RESOURCE_TO_SERVICE[type] || "share";
}

function pickActiveHost(
  hosts: WorkspacePublicHost[],
  serviceType: PublicHostServiceType,
): WorkspacePublicHost | undefined {
  const active = hosts.filter((h) => h.status === "active");
  const pick = (st: PublicHostServiceType) =>
    active.find((h) => h.service_type === st && h.is_primary) ||
    active.find((h) => h.service_type === st);

  return pick(serviceType) || pick("share");
}

export function getWorkspacePublicOriginFromHosts(
  slug: string | null | undefined,
  subdomainEnabled: boolean | undefined,
  hosts: WorkspacePublicHost[] | null | undefined,
  serviceType: PublicHostServiceType = "share",
): string {
  const host = pickActiveHost(hosts || [], serviceType);
  if (host) {
    return `https://${host.hostname}`;
  }

  const subdomainBase = getWorkspaceSubdomainBase();
  const s = (slug || "").trim();
  if (
    subdomainEnabled !== false &&
    isWorkspaceSubdomainRoutingAvailable() &&
    subdomainBase &&
    s
  ) {
    return `https://${s}.${subdomainBase}`;
  }

  const shareOrigin = getSharePlatformOrigin();
  if (shareOrigin) {
    return shareOrigin;
  }

  // Backup: main app origin (must include scheme for camera QR scans).
  const appOrigin = getAppOrigin();
  if (appOrigin) {
    return appOrigin;
  }

  // Public share routes (/qr/, /e/, /f/, /bc/) live on the share app locally.
  return "http://localhost:3001";
}

export function statusBadgeClass(status: string): string {
  switch (status) {
    case "active":
      return "bg-emerald-50 text-emerald-800 border-emerald-200";
    case "pending_dns":
      return "bg-amber-50 text-amber-900 border-amber-200";
    case "verifying":
      return "bg-blue-50 text-blue-800 border-blue-200";
    case "failed":
      return "bg-red-50 text-red-800 border-red-200";
    default:
      return "bg-gray-50 text-gray-700 border-gray-200";
  }
}
