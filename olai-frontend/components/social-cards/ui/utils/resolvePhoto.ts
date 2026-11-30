import type { SocialCardEventContext } from "@/lib/social-cards/types";

/**
 * Bundled stock photo removed — backgrounds come from AI image_requests or gradients.
 * @deprecated Do not use for new cards.
 */
export const DEFAULT_NETWORKING_PHOTO = "";

/** Networking cards no longer use a hardcoded crowd photo. */
export function resolveNetworkingPhoto(_event?: SocialCardEventContext): string {
  return "";
}
