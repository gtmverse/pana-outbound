/**
 * Popl-style link groups — `type` values stored on `social_links[].type`.
 */

export type LinkGroupId =
  | "general"
  | "social"
  | "messaging"
  | "business"
  | "payment";

export interface LinkTypeOption {
  type: string;
  label: string;
}

export const BUSINESS_CARD_LINK_GROUPS: {
  id: LinkGroupId;
  label: string;
  types: LinkTypeOption[];
}[] = [
  {
    id: "general",
    label: "General",
    types: [
      { type: "email", label: "Email" },
      { type: "phone", label: "Phone" },
      { type: "website", label: "Website" },
      { type: "link", label: "Link" },
      { type: "location", label: "Location" },
      { type: "address", label: "Address" },
    ],
  },
  {
    id: "social",
    label: "Social",
    types: [
      { type: "twitter", label: "X" },
      { type: "instagram", label: "Instagram" },
      { type: "threads", label: "Threads" },
      { type: "linkedin", label: "LinkedIn" },
      { type: "facebook", label: "Facebook" },
      { type: "youtube", label: "YouTube" },
      { type: "snapchat", label: "Snapchat" },
      { type: "tiktok", label: "TikTok" },
      { type: "twitch", label: "Twitch" },
      { type: "yelp", label: "Yelp" },
    ],
  },
  {
    id: "messaging",
    label: "Messaging",
    types: [
      { type: "whatsapp", label: "WhatsApp" },
      { type: "signal", label: "Signal" },
      { type: "discord", label: "Discord" },
      { type: "skype", label: "Skype" },
      { type: "telegram", label: "Telegram" },
    ],
  },
  {
    id: "business",
    label: "Business",
    types: [
      { type: "github", label: "GitHub" },
      { type: "calendly", label: "Calendly" },
      { type: "notion", label: "Notion" },
    ],
  },
  {
    id: "payment",
    label: "Payment",
    types: [
      { type: "paypal", label: "PayPal" },
      { type: "venmo", label: "Venmo" },
    ],
  },
];

/** Flat list for template “add link” dropdown (order follows groups above). */
export const ALL_BUSINESS_CARD_LINK_TYPE_OPTIONS: LinkTypeOption[] =
  BUSINESS_CARD_LINK_GROUPS.flatMap((g) => g.types);
