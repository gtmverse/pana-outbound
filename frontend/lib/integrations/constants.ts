/** UI copy and logos — catalog API supplies names/categories; descriptions stay client-side. */

/** Providers connected via API but hidden from Settings → Integrations. */
export const HIDDEN_INTEGRATION_KEYS = [
  "knowlarity",
  "gmail-mailbox",
  "outlook-mailbox",
] as const;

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
    "Automatically sync demo bookings from Calendly to your dashboard.",
  "google-calendar": "Sync events to Google Calendar and auto-create Google Meet links for demos.",
  "microsoft-calendar":
    "Connect your Microsoft Calendar to sync events and create Teams links for demos.",
  hubspot: "Sync HubSpot contacts as leads and CRM meetings into Demo Bookings.",
  attio: "Sync contacts from Attio into your event pipeline with two-way sync and webhooks.",
  pipedrive:
    "Sync Pipedrive contacts as leads with two-way sync and optional webhooks.",
  salesforce:
    "Sync contacts from Salesforce into your event pipeline with two-way sync.",
  knowlarity:
    "Create leads when calls end — phone from caller ID, call status stored in a custom field.",
  "chili-piper":
    "Route leads through Chili Piper Concierge and book meetings from a lead's Demos tab.",
  slack:
    "Send workspace notifications automatically to a Slack channel.",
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
