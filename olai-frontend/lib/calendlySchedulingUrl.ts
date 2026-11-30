import { defaultProductUtmSource } from "@/lib/productUtmSource";

export type CalendlyAttributionEvent = {
  id: string;
  name?: string | null;
};

function slugifyCampaign(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
}

/**
 * Append UTM params for Calendly scheduling links.
 * Backend reads utm_content=<workspace Event UUID> on sync/webhook.
 */
export function buildCalendlySchedulingUrlWithUtm(
  schedulingUrl: string,
  workspaceEvent: CalendlyAttributionEvent | null,
  options?: {
    utmSource?: string;
    utmMedium?: string;
  },
): string {
  if (!schedulingUrl?.trim()) return "";
  try {
    const u = new URL(schedulingUrl);
    u.searchParams.set("utm_source", options?.utmSource || defaultProductUtmSource());
    u.searchParams.set("utm_medium", options?.utmMedium || "demo_qr");
    if (workspaceEvent?.id) {
      u.searchParams.set("utm_content", String(workspaceEvent.id));
      const slug = slugifyCampaign(workspaceEvent.name || "event");
      if (slug) u.searchParams.set("utm_campaign", slug);
    }
    return u.toString();
  } catch {
    return schedulingUrl;
  }
}
