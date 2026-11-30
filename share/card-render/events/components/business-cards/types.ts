// Vendored from frontend/components/business-cards/types.ts by scripts/sync-card-render.sh — do not edit here.
import type { QrDesignConfig } from "@/card-render/events/lib/qr-design-config";

export type ContentAlignment = "left" | "center";

export interface LeadCaptureField {
  id: string;
  type: string;
  label: string;
  required?: boolean;
  options?: string[];
  /**
   * Canonical Lead column or `custom:<name>`.
   * Opaque field ids stay stable; this targets CRM storage at ingest.
   */
  maps_to?: string;
}

export interface LeadCaptureConfig {
  enabled?: boolean;
  form_first?: boolean;
  header?: { title?: string };
  cta_label?: string;
  disclaimer?: string;
  hidden_fields?: Record<string, string>;
  fields?: LeadCaptureField[];
  /** When true, visitor may receive workspace “lead created” thank-you email if configured. */
  follow_up_email_enabled?: boolean;
  /** Resend “connection” intro to the lead after a delay (Popl-style). */
  connection_follow_up_enabled?: boolean;
  /** Total minutes after lead submit before the intro sends. */
  connection_follow_up_delay_minutes?: number;
  connection_follow_up_subject?: string;
  connection_follow_up_body?: string;
  connection_follow_up_cc?: string;
  connection_follow_up_bcc?: string;
  /** CC the card owner on the same email so both see the thread. */
  connection_follow_up_include_member_cc?: boolean;
}

/** English defaults — match backend `DEFAULT_LEAD_CAPTURE`. */
export const CONNECTION_FOLLOW_UP_DEFAULTS: Pick<
  LeadCaptureConfig,
  | "connection_follow_up_enabled"
  | "connection_follow_up_delay_minutes"
  | "connection_follow_up_subject"
  | "connection_follow_up_body"
  | "connection_follow_up_cc"
  | "connection_follow_up_bcc"
  | "connection_follow_up_include_member_cc"
> = {
  connection_follow_up_enabled: false,
  connection_follow_up_delay_minutes: 30,
  connection_follow_up_subject:
    "Nice to connect — {{lead_first_name}} & {{member_name}}",
  connection_follow_up_body: `Hi {{lead_first_name}},

You just connected with {{member_name}}. Reply to this email to continue the conversation.

View their card: {{card_url}}

— {{member_name}}`,
  connection_follow_up_cc: "",
  connection_follow_up_bcc: "",
  connection_follow_up_include_member_cc: true,
};

export interface BusinessCard {
  id?: string;
  /** Optional short public path: `/bc/{public_slug}` (else `/bc/{uuid}`). */
  public_slug?: string | null;
  /** Server-computed `APP_DOMAIN` + path when available. */
  public_url?: string | null;
  full_name: string;
  /** Display label for this profile (e.g. "Business") */
  card_title?: string;
  designation: string;
  company_name: string;
  location?: string;
  bio?: string;
  company_logo?: string; // Workspace logo (for banner right)
  /** Optional smaller logo on avatar badge; falls back to company_logo when unset. */
  company_badge_logo?: string;
  avatar_url?: string; // Effective photo URL (profile, override, or fallback) — read from API
  /** Member account photo only (ignores card_avatar_url) — for listings / identity */
  user_profile_avatar_url?: string | null;
  /** Custom card photo URL; empty/null means use workspace member profile picture */
  card_avatar_url?: string | null;
  phone_country_code: string;
  phone_number: string;
  work_email: string;
  website?: string;
  address?: string;
  /** `show_label`: the card shows `label` instead of the URL. */
  social_links: Array<{ type: string; url: string; required?: boolean; label?: string; show_label?: boolean }>;
  /** The member's chosen card for home, share, and new sessions. */
  is_default?: boolean;
  layout_id?: string;
  template?: string; // ID of the BusinessCardConfiguration
  colors?: any;
  user?: string;
  user_name?: string; // Owner/creator display name from backend
  image_url?: string;
  /** Last template config generation applied to this card (server-managed). */
  template_config_version?: number;
  /** True when the linked workspace template changed after this card was synced. */
  template_config_outdated?: boolean;
  /** From workspace template — text alignment for portrait layouts. */
  content_alignment?: ContentAlignment;
  /** Merged template + card overrides (read-only from API). */
  lead_capture?: LeadCaptureConfig;
  /** Per-card overrides merged with template by the API. */
  lead_capture_config?: LeadCaptureConfig;
  /** Presigned banner from linked workspace template (public card GET). */
  banner_image_url?: string | null;
  /** Custom layered design from the card designer; empty uses `layout_id`. */
  design?: { layers?: unknown[] } & Record<string, unknown>;
  /** On-card QR styling — same schema as the workspace QR designer. */
  qr_design?: Partial<QrDesignConfig> & {
    /** Legacy card-QR fields, still accepted when loading older cards. */
    shape?: "square" | "dots" | "rounded";
    ink?: "ink" | "accent";
    logoCenter?: boolean;
    quietFrame?: boolean;
    /** Custom URL encoded in the QR. Blank uses the public card link. */
    destination?: string;
  };
}

/** Persisted Zoom/Teams virtual background options (saved with template). */
export interface VirtualBackgroundConfigPersisted {
  qr_scale?: number;
  qr_position?: "top-left" | "top-right" | "bottom-left" | "bottom-right";
  show_qr?: boolean;
  show_center_logo?: boolean;
  qr_preset?: "black" | "white" | "brand";
}

export interface BusinessCardConfiguration {
  id: string;
  name: string;
  layout_id: string;
  colors: CardColors;
  banner_image_url?: string;
  /** Editor-only sample profile photo (S3 URL), for template preview after save. */
  sample_avatar_image_url?: string | null;
  /** Editor-only sample company logo for cover (banner top-left). */
  sample_company_logo_url?: string | null;
  /** Optional logo on avatar badge; falls back to cover logo. */
  sample_badge_logo_url?: string | null;
  /** Saved custom image for Zoom/Teams virtual background (S3). */
  virtual_background_image_url?: string | null;
  /** Editor-only sample links for preview ({ type, url }[]). */
  sample_social_links?: Array<{ type: string; url: string; required?: boolean }>;
  /** Shared links merged onto every card using this template (API + apply-template). */
  common_social_links?: Array<{ type: string; url: string; required?: boolean }>;
  /** When true, members may switch their own card to this template without admin. */
  members_can_self_assign?: boolean;
  content_alignment?: ContentAlignment;
  enabled_fields: string[];
  required_fields: string[];
  field_labels: Record<string, string>;
  is_active: boolean;
  lead_capture_config?: LeadCaptureConfig;
  /** Saved virtual background panel settings (QR placement, size, etc.). */
  virtual_background_config?: VirtualBackgroundConfigPersisted;
  /** Bumps when template design/fields change; used to detect stale cards. */
  config_version?: number;
}

export interface BusinessCardTemplate {
  id: string;
  name: string;
  orientation: "portrait" | "landscape";
  backgroundColor: string;
  accentColor: string;
  qrCodeColor: string;
  qrCodePosition:
    | "top-left"
    | "top-right"
    | "bottom-left"
    | "bottom-right"
    | "left"
    | "right"
    | "center";
  layout: "minimal" | "classic" | "modern" | "bold" | "elegant";
  hasAccentStrip?: boolean;
  accentStripPosition?: "left" | "right" | "top" | "bottom";
}

export interface CardColors {
  background: string;
  primary: string;
  secondary: string;
  tertiary: string;
  /** Event Connect wave gradient. */
  waveStart?: string;
  waveEnd?: string;
  /** Mint Mosaic arch colors. Empty keeps the designed arches. */
  mosaicTop?: string;
  mosaicTopEnd?: string;
  mosaicBottom?: string;
  mosaicBottomEnd?: string;
}

export interface TemplateProps {
  form: BusinessCard;
  qrValue: string;
  colors?: CardColors;
  bannerImageUrl?: string;
  contentAlignment?: ContentAlignment;
  /** Public card: download .vcf when user taps Save Contact. */
  onSaveContact?: () => void;
  /** Public card: scroll to lead form / open flow when user taps lead CTA on the card. */
  onLeadCapture?: () => void;
  /** Individual plan: always show Save contact and the lead capture button. */
  requireCardActions?: boolean;
  /** Template editor preview: show social link rows before URL is filled. */
  includeEmptySocialLinks?: boolean;
  /** Hide on-card QR (e.g. list thumbnails / edit form where QR is not needed). */
  hideQr?: boolean;
  /** Share / list previews: hide on-card QR when a separate QR is shown beside the card. */
  suppressCardQr?: boolean;
  /** Public /bc/ page: Connect under Save Contact; links in a short scroll area (~4 rows). */
  publicSharePage?: boolean;
}

export interface WorkspaceMember {
  id: string;
  user: string; // User ID
  user_name: string;
  user_email: string;
  user_avatar_url?: string;
  role: string;
  created_at: string;
}
