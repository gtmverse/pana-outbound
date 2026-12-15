/** UI copy and logos — catalog API supplies names/categories; descriptions stay client-side. */

/** Providers connected via API but hidden from Settings → Integrations. */
export const HIDDEN_INTEGRATION_KEYS = [
  "knowlarity",
  "gmail-mailbox",
  "outlook-mailbox",
] as const;

/**
 * Integrations the outbound product doesn't use yet. Their code (connect flows,
 * sync, webhooks) stays in place; they're only left off Settings → Integrations.
 * Remove a key here to show it again.
 */
export const SETTINGS_HIDDEN_INTEGRATIONS = new Set<string>([
  "whatsapp", // events-era messaging
  "linkedin", // needs Unipile; listed under "Coming soon" instead
  "mcp",
  "chili-piper",
  "knowlarity",
  "teams",
  "zoho-crm",
  "microsoft-dynamics-365",
]);

export type ComingSoonIntegration = {
  id: string;
  name: string;
  /** Settings filter id: email, calendar, crm, communication, data. */
  category: string;
  description: string;
  logoUrl: string;
};

/** Planned integrations, shown as "Coming soon" cards. */
export const COMING_SOON_INTEGRATIONS: ComingSoonIntegration[] = [
  {
    id: "linkedin-outreach",
    name: "LinkedIn",
    category: "outreach",
    description: "Let Relay send connection requests and LinkedIn messages alongside your email sequences.",
    logoUrl: "/images/linkedin.svg",
  },
  {
    id: "mailbox-warmup",
    name: "Mailbox warm-up",
    category: "email",
    description: "Warm up new mailboxes automatically so first sends land in the inbox, not spam.",
    logoUrl: "",
  },
  {
    id: "clay",
    name: "Clay",
    category: "data",
    description: "Pull enriched prospect lists from Clay tables straight into a segment.",
    logoUrl: "",
  },
  {
    id: "apollo-own-key",
    name: "Apollo (your own account)",
    category: "data",
    description: "Use your own Apollo plan for prospect search and contact unlocks.",
    logoUrl: "",
  },
  {
    id: "close",
    name: "Close",
    category: "crm",
    description: "Push interested prospects and replies into Close as leads and activities.",
    logoUrl: "",
  },
  {
    id: "cal-com",
    name: "Cal.com",
    category: "calendar",
    description: "Let prospects book meetings through your Cal.com links.",
    logoUrl: "",
  },
  {
    id: "zapier",
    name: "Zapier",
    category: "automation",
    description: "Trigger your own workflows when a prospect replies, books or is marked interested.",
    logoUrl: "https://cdn.simpleicons.org/zapier/FF4F00",
  },
  {
    id: "webhooks",
    name: "Webhooks",
    category: "automation",
    description: "Send reply, meeting and status events to your own endpoint in real time.",
    logoUrl: "",
  },
];

export const INTEGRATION_LOGOS: Record<string, string> = {
  calendly: "https://cdn.simpleicons.org/calendly/006BFF",
  "google-calendar": "https://cdn.simpleicons.org/googlecalendar/4285F4",
  "microsoft-calendar": "/images/microsoft-calendar.svg",
  hubspot: "https://cdn.simpleicons.org/hubspot/FF7A59",
  attio: "/images/attio.svg",
  pipedrive: "/images/Pipedrive.svg",
  salesforce: "/images/salesforce-logo.svg",
  knowlarity: "https://www.knowlarity.com/favicon.ico",
  "chili-piper": "https://www.chilipiper.com/favicon.png",
  slack: "https://upload.wikimedia.org/wikipedia/commons/d/d5/Slack_icon_2019.svg",
  "zoho-crm": "/images/zoho-crm.svg",
  "microsoft-dynamics-365": "/images/microsoft-dynamics-365.svg",
  teams: "/images/teams-logo.svg",
  linkedin: "/images/linkedin.svg",
};

export const INTEGRATION_DESCRIPTIONS: Record<string, string> = {
  linkedin:
    "Connect your LinkedIn profile to automate connection requests and send drip campaigns.",
  calendly:
    "Track meetings prospects book through your Calendly links.",
  "google-calendar": "Put booked meetings on your Google Calendar with Google Meet links.",
  "microsoft-calendar":
    "Put booked meetings on your Microsoft calendar with Teams links.",
  hubspot: "Push interested prospects, replies and meetings into HubSpot.",
  attio: "Push interested prospects and replies into Attio, with two-way sync.",
  pipedrive:
    "Push interested prospects and replies into Pipedrive, with two-way sync.",
  salesforce:
    "Push interested prospects and replies into Salesforce, with two-way sync.",
  knowlarity:
    "Create leads when calls end — phone from caller ID, call status stored in a custom field.",
  "chili-piper":
    "Route leads through Chili Piper Concierge and book meetings from a lead's Demos tab.",
  slack:
    "Get replies, meetings and agent alerts in a Slack channel.",
  "zoho-crm": "Sync contacts from Zoho CRM into your event pipeline with two-way sync and webhooks.",
  "microsoft-dynamics-365": "Sync contacts from Microsoft Dynamics 365 into your event pipeline.",
  teams:
    "Send workspace notifications automatically to a Microsoft Teams channel.",
};

export const INTEGRATION_CATEGORY_LABELS: Record<string, string> = {
  calendar: "Calendar",
  crm: "CRM",
  scheduling: "Calendar",
  telephony: "Telephony",
  campaign: "Campaign",
  communication: "Alerts and notifications",
  email: "Email",
};

/** Providers that complete OAuth on the frontend callback page. */
export const FRONTEND_OAUTH_PROVIDERS = [
  "hubspot",
  "attio",
  "pipedrive",
  "salesforce",
  "google-calendar",
  "slack",
  "zoho-crm",
  "microsoft-dynamics-365",
  "teams",
  "microsoft-calendar",
] as const;

export type FrontendOAuthProvider = (typeof FRONTEND_OAUTH_PROVIDERS)[number];

export function isFrontendOAuthProvider(
  key: string,
): key is FrontendOAuthProvider {
  return (FRONTEND_OAUTH_PROVIDERS as readonly string[]).includes(key);
}
