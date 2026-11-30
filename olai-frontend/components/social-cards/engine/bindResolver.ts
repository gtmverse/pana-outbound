import type { BindContext } from "@/lib/social-cards/composition-types";
import type { SocialCardEventContext } from "@/lib/social-cards/types";

/** Resolve bind:* props from event/workspace context. */
export function resolveProps(
  rawProps: Record<string, unknown>,
  ctx: BindContext,
): Record<string, unknown> {
  const resolved: Record<string, unknown> = {};
  for (const [key, val] of Object.entries(rawProps)) {
    if (key.startsWith("bind:") && typeof val === "string") {
      const propName = key.replace("bind:", "");
      resolved[propName] = ctx[val as keyof BindContext] ?? "";
    } else {
      resolved[key] = val;
    }
  }
  return resolved;
}

export function buildBindContext(
  event: SocialCardEventContext,
  workspace?: { name?: string },
): BindContext {
  const location = [event.venue, event.city].filter(Boolean).join(", ");
  return {
    "event.name": event.name || "",
    "event.dates": event.dates || "",
    "event.date_raw": "",
    "event.location": location || event.location || "",
    "event.cover_image_url": event.cover_image || event.hero_image || null,
    "event.logo_url": null,
    "event.accent_hex": event.theme_accent || "#7c3aed",
    "event.organizer_name": "",
    "event.website_url": null,
    "event.ticket_url": null,
    "workspace.name": workspace?.name || "",
  };
}
