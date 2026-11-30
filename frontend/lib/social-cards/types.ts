import type { Composition, SocialCardStatus } from "@/lib/social-cards/composition-types";

export type SocialCardVariant = "dark" | "light";

export type SocialCardContent = {
  headline: string;
  subheadline?: string;
  body?: string;
  cta_label?: string;
  bullets?: string[];
  stat_line?: string;
  countdown_label?: string;
  countdown_days?: string;
  countdown_hours?: string;
  countdown_mins?: string;
  countdown_secs?: string;
  quote?: string;
  quote_author?: string;
  quote_role?: string;
  items?: { title?: string; subtitle?: string; image?: string }[];
  footer_note?: string;
  /** Composer recipe reference — AI picks id; engine resolves layout */
  recipe?: { id: string };
  /** @deprecated use recipe.id — kept for backward compat */
  layout_align?: "left" | "center";
  /** @deprecated use recipe.id */
  background_style?: "photo" | "solid" | "gradient";
};

export type SocialCardBranding = {
  accent?: string;
};

export type SocialCardExportSize = "1080x1080" | "1080x1920" | "1920x1080" | "1200x628";

export type SocialCardRecord = {
  id: string;
  event_id: string;
  composition?: Composition;
  status?: SocialCardStatus;
  error_message?: string;
  template_id: string;
  variant: SocialCardVariant;
  content: SocialCardContent;
  branding: SocialCardBranding;
  export_size: SocialCardExportSize;
  prompt?: string;
  ai_provider?: string;
  ai_chat_history?: { role: string; content: string }[];
  preview_image_url?: string | null;
  created_at: string;
  updated_at: string;
};

export type SocialCardEventContext = {
  name?: string;
  description?: string;
  dates?: string;
  location?: string;
  city?: string;
  venue?: string;
  cover_image?: string;
  hero_image?: string;
  og_image?: string;
  speakers?: { name?: string; title?: string; company?: string; photo_url?: string; image?: string }[];
  stats?: { label?: string; value?: string }[];
  theme_accent?: string;
};

export type SocialCardAiStatus = {
  available: boolean;
  openai: boolean;
  anthropic: boolean;
  default_provider?: string | null;
};

export const EXPORT_SIZES: { value: SocialCardExportSize; label: string; w: number; h: number }[] = [
  { value: "1080x1080", label: "Square (1080×1080)", w: 1080, h: 1080 },
  { value: "1080x1920", label: "Story (1080×1920)", w: 1080, h: 1920 },
  { value: "1920x1080", label: "Landscape (1920×1080)", w: 1920, h: 1080 },
  { value: "1200x628", label: "Link preview (1200×628)", w: 1200, h: 628 },
];
