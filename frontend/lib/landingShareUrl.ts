import { defaultProductUtmSource } from "@/lib/productUtmSource";

export type LandingShareUtmOptions = {
  eventId: string;
  eventName?: string | null;
  workspaceSlug?: string | null;
  shareUtm?: {
    utm_source?: string;
    utm_medium?: string;
    utm_campaign?: string;
    utm_term?: string;
    utm_content?: string;
  } | null;
};

function slugifyCampaign(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 48);
}

/** Append default UTM params to event landing page share URLs (/e/…). */
export function appendLandingShareUtmParams(
  url: string,
  opts: LandingShareUtmOptions,
): string {
  if (!url) return url;
  try {
    const u = new URL(url);
    const custom = opts.shareUtm || {};
    const campaign =
      (custom.utm_campaign || "").trim() ||
      slugifyCampaign(opts.eventName || "") ||
      opts.eventId;

    const defaults: Record<string, string> = {
      utm_source: (custom.utm_source || defaultProductUtmSource()).trim(),
      utm_medium: (custom.utm_medium || "landing").trim(),
      utm_campaign: campaign,
    };

    if ((custom.utm_term || "").trim()) {
      defaults.utm_term = custom.utm_term!.trim();
    }
    if ((custom.utm_content || "").trim()) {
      defaults.utm_content = custom.utm_content!.trim();
    } else if ((opts.workspaceSlug || "").trim()) {
      defaults.utm_content = opts.workspaceSlug!.trim();
    }

    for (const [key, val] of Object.entries(defaults)) {
      if (val && !u.searchParams.has(key)) {
        u.searchParams.set(key, val);
      }
    }
    return u.toString();
  } catch {
    return url;
  }
}

export function resolveEventShareUtm(
  event: {
    landing_page?: Record<string, unknown> | null;
    landing_document?: Record<string, unknown> | null;
  } | null | undefined,
): LandingShareUtmOptions["shareUtm"] | null {
  if (!event) return null;
  const fromSettings = event.landing_page?.share_utm;
  if (fromSettings && typeof fromSettings === "object") {
    return fromSettings as LandingShareUtmOptions["shareUtm"];
  }
  const fromDoc = event.landing_document?.share_utm;
  if (fromDoc && typeof fromDoc === "object") {
    return fromDoc as LandingShareUtmOptions["shareUtm"];
  }
  return null;
}
