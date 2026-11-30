/**
 * Public cards render with the same code as the editor they were made in:
 * team (Pana Outbound) cards use frontend's renderer, individual (Pana Olai) cards
 * use olai-frontend's. Both are vendored into card-render/ by
 * scripts/sync-card-render.sh, so a saved card looks exactly like its editor preview.
 */
import EventsBusinessCardPreview from "@/card-render/events/components/business-cards/BusinessCardPreview";
import { resolveBusinessCardTemplate as resolveEventsTemplate } from "@/card-render/events/components/business-cards/templates-config";
import { DEFAULT_COLORS as EVENTS_DEFAULT_COLORS } from "@/card-render/events/components/business-cards/color-palettes";
import OlaiBusinessCardPreview from "@/card-render/olai/components/business-cards/BusinessCardPreview";
import { resolveBusinessCardTemplate as resolveOlaiTemplate } from "@/card-render/olai/components/business-cards/templates-config";
import { DEFAULT_COLORS as OLAI_DEFAULT_COLORS } from "@/card-render/olai/components/business-cards/color-palettes";

export const EVENTS_CARD_RENDERER = {
  BusinessCardPreview: EventsBusinessCardPreview,
  resolveBusinessCardTemplate: resolveEventsTemplate,
  DEFAULT_COLORS: EVENTS_DEFAULT_COLORS,
};

export const OLAI_CARD_RENDERER = {
  BusinessCardPreview: OlaiBusinessCardPreview,
  resolveBusinessCardTemplate: resolveOlaiTemplate,
  DEFAULT_COLORS: OLAI_DEFAULT_COLORS,
};
