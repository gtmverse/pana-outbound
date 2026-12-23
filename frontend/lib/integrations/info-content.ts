import { INTEGRATION_LOGOS } from "./constants";

export type IntegrationInfoScope = {
  scope: string;
  access: string;
  purpose: string;
};

export type IntegrationInfoContent = {
  key: string;
  name: string;
  logoUrl: string;
  tagline: string;
  included: string[];
  syncedFields?: string[];
  quickSetup: string[];
  scopesIntro?: string;
  scopes?: IntegrationInfoScope[];
  installSteps: string[];
  uninstallProviderTitle?: string;
  uninstallProviderSteps?: string[];
  disconnectSteps: string[];
  stopsWorking: string[];
};

function logo(key: string, fallback = ""): string {
  return INTEGRATION_LOGOS[key] || fallback;
}

export const INTEGRATION_INFO_CONTENT: Record<string, IntegrationInfoContent> = {
  hubspot: {
    key: "hubspot",
    name: "HubSpot",
    logoUrl: logo("hubspot"),
    tagline:
      "Connect your HubSpot account to sync contacts as leads and CRM meetings into Demo Bookings and Calendar.",
    included: [
      "Sync HubSpot contacts into thalir as leads on a chosen event.",
      "Update existing leads matched by HubSpot contact ID or email.",
      "Push leads from thalir back to HubSpot.",
      "Sync HubSpot CRM meetings into Demo Bookings and Calendar.",
      "Read HubSpot owners so meetings and scheduling pages show the correct Hosted by / organizer.",
      "Optional auto-sync of contacts to a default event every 30 minutes.",
      "One HubSpot connection per workspace.",
    ],
    syncedFields: [
      "First name",
      "Last name",
      "Email",
      "Phone number",
      "Company (when present on the contact)",
      "Deal metadata (read-only, during sync)",
      "CRM meetings (title, time, location, linked contact)",
      "Owners (Hosted by / organizer names) — sync from HubSpot",
    ],
    quickSetup: [
      "Go to Settings → Integrations and open the HubSpot card.",
      "Click Connect and approve access in HubSpot.",
      "Click Sync leads, pick a thalir event, and run sync.",
      "Optional: enable auto-sync so contacts refresh every 30 minutes.",
      "From Demo Bookings, use Sync HubSpot meetings (or open Calendar) to pull CRM meetings.",
    ],
    scopesIntro:
      "When you connect, HubSpot asks you to approve these permissions. They let thalir read and sync your contacts, deals, meetings, and scheduling pages.",
    scopes: [
      {
        scope: "oauth",
        access: "Read",
        purpose: "Sign in with HubSpot and manage the OAuth connection.",
      },
      {
        scope: "crm.objects.contacts.read",
        access: "Read",
        purpose: "Import HubSpot contacts as leads in thalir.",
      },
      {
        scope: "crm.objects.contacts.write",
        access: "Write",
        purpose: "Create or update HubSpot contacts when you push leads from thalir.",
      },
      {
        scope: "crm.objects.deals.read",
        access: "Read",
        purpose: "Read deal metadata linked to synced contacts.",
      },
      {
        scope: "crm.objects.meetings.read",
        access: "Read",
        purpose: "Sync HubSpot CRM meetings into Calendar and Demo Bookings.",
      },
      {
        scope: "crm.objects.meetings.write",
        access: "Write",
        purpose: "Create or update HubSpot CRM meetings from thalir.",
      },
      {
        scope: "crm.objects.owners.read",
        access: "Read",
        purpose:
          "Resolve HubSpot owners so demo meetings show the correct Hosted by user (not Unknown User).",
      },
      {
        scope: "scheduler.meetings.meeting-link.read",
        access: "Read",
        purpose: "List HubSpot Meetings scheduling pages and their available slots in the demo form.",
      },
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "Find HubSpot under CRM and click Connect.",
      "Sign in to HubSpot and approve the requested permissions.",
      "You return to thalir automatically when connection succeeds.",
      "Click Sync leads and choose which thalir event new leads should attach to.",
      "Open Demo Bookings → ⋮ More → Sync HubSpot meetings to pull CRM meetings.",
    ],
    uninstallProviderTitle: "Uninstall in HubSpot",
    uninstallProviderSteps: [
      "In HubSpot, open Settings → Integrations → Connected Apps.",
      "Find Pana (or your workspace app) in the list.",
      "Click Uninstall / remove the app to revoke access from your HubSpot account.",
    ],
    disconnectSteps: [
      "Go to Settings → Integrations → HubSpot in thalir.",
      "Turn off the connection toggle to remove the connection for this workspace.",
      "Synced leads and demo bookings stay in thalir; only the live connection is removed.",
    ],
    stopsWorking: [
      "Manual and automatic contact sync from HubSpot.",
      "Pushing leads from thalir back to HubSpot.",
      "Syncing HubSpot CRM meetings into Demo Bookings and Calendar.",
      "Inbound HubSpot webhooks into thalir.",
    ],
  },

  pipedrive: {
    key: "pipedrive",
    name: "Pipedrive",
    logoUrl: logo("pipedrive", "/images/Pipedrive.svg"),
    tagline:
      "Connect your Pipedrive account to sync persons and deals into thalir and leads.",
    included: [
      "Sync Pipedrive persons into thalir as leads on a chosen event.",
      "Update existing leads when the same email already exists in thalir.",
      "Push any lead from thalir to Pipedrive — create, link, or update the person.",
      "Edits to linked leads sync back to Pipedrive automatically.",
      "Optional webhook so new or updated persons sync without manual action.",
      "One Pipedrive connection per workspace.",
    ],
    syncedFields: [
      "First name",
      "Last name",
      "Email",
      "Phone number",
      "Company / organization (when present on the person)",
      "Deal metadata (read-only, during sync)",
    ],
    quickSetup: [
      "Go to Settings → Integrations and open the Pipedrive card.",
      "Click Connect and approve access in Pipedrive.",
      "Click Sync contacts, pick a thalir event, and run sync.",
      "From Leads, use Push to Pipedrive on any lead to create or update a person.",
      "Optional: use Copy webhook so live Pipedrive changes flow into thalir.",
    ],
    scopesIntro:
      "When you connect, Pipedrive asks you to approve these permissions. They let thalir read and sync your contacts, deals, and webhooks.",
    scopes: [
      {
        scope: "base",
        access: "Read",
        purpose: "Core API access for your Pipedrive account (required).",
      },
      {
        scope: "contacts:read",
        access: "Read",
        purpose: "Import Pipedrive persons as leads in thalir.",
      },
      {
        scope: "contacts:write",
        access: "Write",
        purpose: "Create or update Pipedrive persons when you push leads from thalir.",
      },
      {
        scope: "deals:read",
        access: "Read",
        purpose: "Read deal metadata linked to synced persons.",
      },
      {
        scope: "webhooks:read",
        access: "Read",
        purpose: "List existing webhooks on your Pipedrive account.",
      },
      {
        scope: "webhooks:write",
        access: "Write",
        purpose:
          "Register the inbound webhook so Pipedrive changes sync to thalir automatically.",
      },
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "Find Pipedrive under CRM and click Connect.",
      "Sign in to Pipedrive and approve the requested permissions.",
      "You return to thalir automatically when connection succeeds.",
      "Click Sync contacts and choose which thalir event new leads should attach to.",
      "Open Leads and use Push to Pipedrive to send any lead (or select several for bulk push).",
    ],
    uninstallProviderTitle: "Uninstall in Pipedrive",
    uninstallProviderSteps: [
      "In Pipedrive, open Settings → Installed apps.",
      "Click thalir in the list.",
      "On the right, click Uninstall application to remove the app from your Pipedrive account.",
    ],
    disconnectSteps: [
      "Go to Settings → Integrations → Pipedrive in thalir.",
      "Turn off the connection toggle to remove the connection for this workspace.",
      "Synced leads stay in thalir; only the live connection is removed.",
    ],
    stopsWorking: [
      "Manual and automatic contact sync from Pipedrive.",
      "Push to Pipedrive from the Leads page (single and bulk).",
      "Automatic push when you edit linked leads.",
      "Inbound webhooks from Pipedrive to thalir.",
    ],
  },

  calendly: {
    key: "calendly",
    name: "Calendly",
    logoUrl: logo("calendly"),
    tagline:
      "Connect Calendly to sync scheduled meetings into Demo Bookings automatically.",
    included: [
      "Sync Calendly bookings into Demo Bookings.",
      "Keep event types available for scheduling from thalir.",
      "Inbound webhooks so new or canceled bookings update in thalir.",
      "One Calendly connection per user in each workspace.",
    ],
    syncedFields: [
      "Invitee name and email",
      "Meeting time and timezone",
      "Event type",
      "Booking status (scheduled, canceled)",
    ],
    quickSetup: [
      "Go to Settings → Integrations and open the Calendly card.",
      "Click Connect and approve access in Calendly.",
      "Return to thalir when authorization completes.",
      "Open Demo Bookings to see synced meetings.",
    ],
    scopesIntro:
      "Calendly uses its standard OAuth access so thalir can read your event types and bookings.",
    scopes: [
      {
        scope: "default",
        access: "Read / Write",
        purpose: "Access event types, scheduled events, and register webhooks.",
      },
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "Find Calendly under Calendar and click Connect.",
      "Sign in to Calendly and approve access.",
      "You return to thalir when the connection succeeds.",
      "New and updated bookings sync into Demo Bookings.",
    ],
    uninstallProviderTitle: "Disconnect in Calendly",
    uninstallProviderSteps: [
      "In Calendly, open Integrations / Connected apps.",
      "Find Pana and disconnect or revoke access if listed.",
    ],
    disconnectSteps: [
      "Go to Settings → Integrations → Calendly in thalir.",
      "Turn off the connection toggle for your account.",
      "Existing demo bookings stay in thalir; live sync stops.",
    ],
    stopsWorking: [
      "Automatic sync of new Calendly bookings.",
      "Webhook updates for canceled or rescheduled meetings.",
    ],
  },

  "google-calendar": {
    key: "google-calendar",
    name: "Google Calendar",
    logoUrl: logo("google-calendar"),
    tagline:
      "Sync thalir to Google Calendar and create Google Meet links for demos and virtual events.",
    included: [
      "Push workspace events to Google Calendar when calendar sync is enabled.",
      "Add Google Meet links for virtual, hybrid, and webinar events.",
      "Create Meet links from Demo Bookings using Google Meet mode.",
      "Each person connects their own Google account (per user).",
    ],
    syncedFields: [
      "Event title, time, and description",
      "Location and attendees",
      "Google Meet join link (when enabled)",
    ],
    quickSetup: [
      "Go to Settings → Integrations and open Google Calendar.",
      "Click Connect and approve calendar access in Google.",
      "Enable calendar sync on a thalir event to push it to Google.",
      "For demos, choose Google Meet mode in Demo Bookings.",
    ],
    scopesIntro:
      "When you connect, Google asks you to approve calendar access so thalir can create and update events.",
    scopes: [
      {
        scope: "https://www.googleapis.com/auth/calendar.events",
        access: "Read / Write",
        purpose: "Create and update calendar events and Meet links.",
      },
      {
        scope: "https://www.googleapis.com/auth/calendar.readonly",
        access: "Read",
        purpose: "Read calendars needed for scheduling.",
      },
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "Find Google Calendar under Calendar and click Connect.",
      "Choose your Google account and grant calendar access.",
      "Return to thalir; the card shows as connected.",
      "Enable calendar sync on events you want in Google Calendar.",
    ],
    uninstallProviderTitle: "Revoke in Google",
    uninstallProviderSteps: [
      "Open your Google Account → Security → Third-party access.",
      "Find Pana and remove access if listed.",
    ],
    disconnectSteps: [
      "Go to Settings → Integrations → Google Calendar in thalir.",
      "Turn off the connection toggle.",
      "Previously synced Google Calendar events are not automatically deleted.",
    ],
    stopsWorking: [
      "Pushing new or updated thalir to Google Calendar.",
      "Automatic Google Meet links for synced events and demos.",
    ],
  },

  "microsoft-calendar": {
    key: "microsoft-calendar",
    name: "Microsoft Calendar",
    logoUrl: logo("microsoft-calendar"),
    tagline:
      "Sync thalir to Outlook / Microsoft 365 Calendar, including Teams meeting links when available.",
    included: [
      "Push workspace events to Microsoft Calendar when calendar sync is enabled.",
      "Add Microsoft Teams meeting links for online meetings when your account supports them.",
      "Create Teams links from Demo Bookings using Microsoft Teams mode.",
      "Each person connects their own Microsoft account (per user).",
    ],
    syncedFields: [
      "Event title, time, and description",
      "Location and attendees",
      "Teams online meeting link (when available)",
    ],
    quickSetup: [
      "Go to Settings → Integrations and open Microsoft Calendar.",
      "Click Connect and approve calendar access in Microsoft.",
      "Enable calendar sync on a thalir event to push it to Outlook.",
      "For demos, choose Microsoft Teams mode in Demo Bookings.",
    ],
    scopesIntro:
      "When you connect, Microsoft asks you to approve calendar permissions so thalir can create and update events.",
    scopes: [
      {
        scope: "offline_access",
        access: "Read",
        purpose: "Keep the connection active with refresh tokens.",
      },
      {
        scope: "User.Read",
        access: "Read",
        purpose: "Identify the connected Microsoft account.",
      },
      {
        scope: "Calendars.ReadWrite",
        access: "Read / Write",
        purpose: "Create and update Outlook calendar events and online meetings.",
      },
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "Find Microsoft Calendar under Calendar and click Connect.",
      "Sign in with Microsoft and approve calendar access.",
      "Return to thalir; the card shows as connected.",
      "Enable calendar sync on events you want in Outlook.",
    ],
    uninstallProviderTitle: "Revoke in Microsoft",
    uninstallProviderSteps: [
      "Open your Microsoft account privacy / app permissions settings.",
      "Find Pana and remove access if listed.",
    ],
    disconnectSteps: [
      "Go to Settings → Integrations → Microsoft Calendar in thalir.",
      "Turn off the connection toggle.",
      "Previously synced Outlook events are not automatically deleted.",
    ],
    stopsWorking: [
      "Pushing new or updated thalir to Microsoft Calendar.",
      "Automatic Teams meeting links for synced events and demos.",
    ],
  },

  attio: {
    key: "attio",
    name: "Attio",
    logoUrl: logo("attio"),
    tagline:
      "Sync Attio contacts into your event pipeline with optional auto-sync, push from Leads, and webhooks.",
    included: [
      "Import Attio people (with email) as leads on a chosen event.",
      "Limit imports (all, 100, 200, or a custom number).",
      "Optional auto-sync to a default event.",
      "Push leads from thalir back to Attio (single or bulk).",
      "Copy a webhook URL for live updates from Attio.",
      "One Attio connection per workspace.",
    ],
    syncedFields: [
      "Name",
      "Email",
      "Phone (when present)",
      "Company (when present)",
    ],
    quickSetup: [
      "Go to Settings → Integrations and open Attio.",
      "Click Connect and approve access in Attio.",
      "Click Sync leads, pick an event, and optionally set a limit or auto-sync.",
      "From Leads, use Push to Attio when you want records in Attio.",
    ],
    scopesIntro:
      "Attio uses OAuth so thalir can read and update people in your Attio workspace.",
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "Find Attio under CRM and click Connect.",
      "Sign in to Attio and approve access.",
      "Click Sync leads and choose a thalir event.",
      "Optional: Copy webhook to receive live updates from Attio.",
    ],
    uninstallProviderTitle: "Revoke in Attio",
    uninstallProviderSteps: [
      "In Attio, open workspace settings for connected apps or OAuth clients.",
      "Revoke Pana access if listed.",
    ],
    disconnectSteps: [
      "Go to Settings → Integrations → Attio in thalir.",
      "Turn off the connection toggle.",
      "Existing leads stay in thalir; live sync stops.",
    ],
    stopsWorking: [
      "Manual and automatic contact sync from Attio.",
      "Push to Attio from the Leads page.",
      "Inbound Attio webhooks into thalir.",
    ],
  },

  salesforce: {
    key: "salesforce",
    name: "Salesforce",
    logoUrl: logo("salesforce"),
    tagline:
      "Sync Salesforce contacts into your event pipeline, push leads back, and optionally enable auto-sync.",
    included: [
      "Import Salesforce Contacts as leads on a thalir event.",
      "Update existing leads matched by email or Salesforce contact ID.",
      "Push leads from thalir to Salesforce.",
      "Optional auto-sync via Salesforce outbound messaging.",
      "One Salesforce connection per workspace (your Connected App credentials).",
    ],
    syncedFields: [
      "First name",
      "Last name",
      "Email",
      "Phone",
      "Company / account (when present)",
    ],
    quickSetup: [
      "Create a Connected App in Salesforce with the thalir callback URL.",
      "In Settings → Integrations → Salesforce, click Connect.",
      "Paste Consumer Key and Consumer Secret, then continue to Salesforce.",
      "Click Sync contacts and choose a thalir event.",
    ],
    scopesIntro:
      "Your Salesforce Connected App should allow these OAuth scopes so thalir can sync contacts.",
    scopes: [
      {
        scope: "api",
        access: "Read / Write",
        purpose: "Access Salesforce APIs to sync contacts.",
      },
      {
        scope: "id",
        access: "Read",
        purpose: "Identify the connected Salesforce user and org.",
      },
      {
        scope: "refresh_token",
        access: "Read",
        purpose: "Keep the connection active without signing in again.",
      },
      {
        scope: "offline_access",
        access: "Read",
        purpose: "Allow offline access / refresh for long-lived sync.",
      },
    ],
    installSteps: [
      "In Salesforce Setup, create a Connected App with the callback URL shown in thalir.",
      "Copy the Consumer Key and Consumer Secret.",
      "In thalir, open Settings → Integrations → Salesforce and click Connect.",
      "Paste credentials, continue to Salesforce, and approve access.",
      "Click Sync contacts and choose a thalir event.",
    ],
    uninstallProviderTitle: "Revoke in Salesforce",
    uninstallProviderSteps: [
      "In Salesforce Setup, open Connected Apps / OAuth usage.",
      "Revoke or uninstall the Pana Connected App for your org if needed.",
    ],
    disconnectSteps: [
      "Go to Settings → Integrations → Salesforce in thalir.",
      "Turn off the connection toggle.",
      "Existing leads stay in thalir; live sync stops.",
    ],
    stopsWorking: [
      "Manual and automatic contact sync from Salesforce.",
      "Pushing leads from thalir to Salesforce.",
      "Auto-sync / outbound messaging updates.",
    ],
  },

  "zoho-crm": {
    key: "zoho-crm",
    name: "Zoho CRM",
    logoUrl: logo("zoho-crm"),
    tagline:
      "Sync Zoho CRM contacts into your event pipeline. Choose your Zoho data center when connecting.",
    included: [
      "Import Zoho CRM contacts (with email) as leads on a chosen event.",
      "Select your Zoho data center (US, EU, India, and others) at connect time.",
      "Optional import limits and auto-sync.",
      "Push leads from thalir back to Zoho CRM.",
      "Copy a webhook URL for inbound updates.",
      "One Zoho CRM connection per workspace.",
    ],
    syncedFields: [
      "First name",
      "Last name",
      "Email",
      "Phone",
      "Company (when present)",
    ],
    quickSetup: [
      "Go to Settings → Integrations and open Zoho CRM.",
      "Click Connect and select your Zoho data center.",
      "Approve access in Zoho, then Sync leads to a thalir event.",
      "From Leads, use Push to Zoho CRM when needed.",
    ],
    scopesIntro:
      "When you connect, Zoho asks you to approve CRM permissions so thalir can sync contacts and notifications.",
    scopes: [
      {
        scope: "ZohoCRM.modules.contacts.ALL",
        access: "Read / Write",
        purpose: "Import and update Zoho CRM contacts.",
      },
      {
        scope: "ZohoCRM.settings.ALL",
        access: "Read / Write",
        purpose: "Read CRM settings needed for sync.",
      },
      {
        scope: "ZohoCRM.notifications.ALL",
        access: "Read / Write",
        purpose: "Register notifications / webhooks for live updates.",
      },
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "Find Zoho CRM under CRM and click Connect.",
      "Select the Zoho data center that matches your Zoho login region.",
      "Sign in to Zoho and approve the requested permissions.",
      "Click Sync leads and choose a thalir event.",
    ],
    uninstallProviderTitle: "Revoke in Zoho",
    uninstallProviderSteps: [
      "In Zoho accounts, open Connected Apps / Security.",
      "Revoke Pana access if listed.",
    ],
    disconnectSteps: [
      "Go to Settings → Integrations → Zoho CRM in thalir.",
      "Turn off the connection toggle.",
      "Existing leads stay in thalir; live sync stops.",
    ],
    stopsWorking: [
      "Manual and automatic contact sync from Zoho CRM.",
      "Push to Zoho CRM from the Leads page.",
      "Inbound Zoho webhooks into thalir.",
    ],
  },

  "microsoft-dynamics-365": {
    key: "microsoft-dynamics-365",
    name: "Microsoft Dynamics 365",
    logoUrl: logo("microsoft-dynamics-365"),
    tagline:
      "Sync contacts from your Dynamics 365 (Dataverse) environment into thalir leads.",
    included: [
      "Import Dynamics 365 contacts (with email) as leads on a chosen event.",
      "Connect with your Dynamics environment URL (for example yourorg.crm.dynamics.com).",
      "Optional import limits and auto-sync.",
      "Push leads from thalir back to Dynamics 365.",
      "Copy a webhook URL for inbound updates.",
      "One Dynamics 365 connection per workspace.",
    ],
    syncedFields: [
      "First name",
      "Last name",
      "Email",
      "Phone",
      "Company / account (when present)",
    ],
    quickSetup: [
      "Go to Settings → Integrations and open Microsoft Dynamics 365.",
      "Click Connect and enter your Dynamics environment URL.",
      "Sign in with Microsoft and approve access.",
      "Click Sync leads and choose a thalir event.",
    ],
    scopesIntro:
      "When you connect, Microsoft asks you to approve access to your Dynamics / Dataverse environment.",
    scopes: [
      {
        scope: "openid",
        access: "Read",
        purpose: "Sign in with Microsoft identity.",
      },
      {
        scope: "profile",
        access: "Read",
        purpose: "Read basic profile for the connected account.",
      },
      {
        scope: "offline_access",
        access: "Read",
        purpose: "Keep the connection active with refresh tokens.",
      },
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "Find Microsoft Dynamics 365 under CRM and click Connect.",
      "Enter your Dynamics 365 Environment URL.",
      "Sign in with Microsoft and approve access.",
      "Click Sync leads and choose a thalir event.",
    ],
    uninstallProviderTitle: "Revoke in Microsoft",
    uninstallProviderSteps: [
      "Ask a Microsoft 365 / Dynamics admin to revoke app consent in your tenant if needed.",
      "Or remove the app from Enterprise applications in Azure AD.",
    ],
    disconnectSteps: [
      "Go to Settings → Integrations → Microsoft Dynamics 365 in thalir.",
      "Turn off the connection toggle.",
      "Existing leads stay in thalir; live sync stops.",
    ],
    stopsWorking: [
      "Manual and automatic contact sync from Dynamics 365.",
      "Push to Dynamics 365 from the Leads page.",
      "Inbound Dynamics webhooks into thalir.",
    ],
  },

  slack: {
    key: "slack",
    name: "Slack",
    logoUrl: logo("slack"),
    tagline:
      "Send workspace notifications automatically to a Slack channel when important events happen in thalir.",
    included: [
      "Post notifications to a Slack channel you choose at connect time.",
      "Rich lead details for new captures (name, email, company, event, and more).",
      "One Slack connection and default channel per workspace.",
      "Not a CRM sync — notifications only.",
    ],
    quickSetup: [
      "Go to Settings → Integrations and open Slack.",
      "Click Connect and pick the Slack channel for notifications.",
      "Approve access in Slack.",
      "Capture a test lead to confirm messages arrive.",
    ],
    scopesIntro:
      "When you connect, Slack asks you to approve posting permissions for the channel you select.",
    scopes: [
      {
        scope: "chat:write",
        access: "Write",
        purpose: "Post notification messages to Slack.",
      },
      {
        scope: "chat:write.public",
        access: "Write",
        purpose:
          "Post to the channel you selected without anyone having to invite the bot.",
      },
      {
        scope: "incoming-webhook",
        access: "Write",
        purpose: "Choose the destination channel during install.",
      },
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "Find Slack under Alerts and notifications and click Connect.",
      "In Slack, choose your workspace and the notification channel.",
      "Click Allow to approve access.",
      "Return to thalir; the card shows the default channel.",
    ],
    uninstallProviderTitle: "Uninstall in Slack",
    uninstallProviderSteps: [
      "In Slack, open App management for your workspace.",
      "Find Pana and uninstall or remove the app.",
    ],
    disconnectSteps: [
      "Go to Settings → Integrations → Slack in thalir.",
      "Turn off the connection toggle.",
      "Messages already sent in Slack are not removed.",
    ],
    stopsWorking: [
      "Automatic Slack messages for new leads and workspace alerts.",
    ],
  },

  teams: {
    key: "teams",
    name: "Microsoft Teams",
    logoUrl: logo("teams"),
    tagline:
      "Send workspace notifications automatically to a Microsoft Teams channel.",
    included: [
      "Post notifications to a Teams team and channel you choose after connect.",
      "One Teams connection per workspace.",
      "Change the default channel anytime from the integration card.",
      "Not calendar meeting links — use Microsoft Calendar for that.",
    ],
    quickSetup: [
      "Go to Settings → Integrations and open Microsoft Teams.",
      "Click Connect and approve access in Microsoft.",
      "Select a team and channel when prompted.",
      "Capture a test lead to confirm messages arrive.",
    ],
    scopesIntro:
      "When you connect, Microsoft asks you to approve permissions so thalir can post messages to Teams.",
    scopes: [
      {
        scope: "ChannelMessage.Send",
        access: "Write",
        purpose: "Send notification messages to a Teams channel.",
      },
      {
        scope: "Team.ReadBasic.All",
        access: "Read",
        purpose: "List teams you belong to.",
      },
      {
        scope: "Channel.ReadBasic.All",
        access: "Read",
        purpose: "List channels in the selected team.",
      },
      {
        scope: "User.Read",
        access: "Read",
        purpose: "Identify the connected Microsoft account.",
      },
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "Find Microsoft Teams under Alerts and notifications and click Connect.",
      "Sign in with Microsoft and approve access.",
      "Select a team and channel, then save.",
      "The card shows Team > Channel when configured.",
    ],
    uninstallProviderTitle: "Revoke in Microsoft",
    uninstallProviderSteps: [
      "Ask a Microsoft 365 admin to revoke app consent in your tenant if needed.",
    ],
    disconnectSteps: [
      "Go to Settings → Integrations → Microsoft Teams in thalir.",
      "Turn off the connection toggle.",
      "Messages already sent in Teams are not removed.",
    ],
    stopsWorking: [
      "Automatic Teams messages for new leads and workspace alerts.",
    ],
  },

  knowlarity: {
    key: "knowlarity",
    name: "Knowlarity",
    logoUrl: logo("knowlarity"),
    tagline:
      "Create leads automatically when inbound calls end on your Knowlarity SuperReceptionist number.",
    included: [
      "Create a lead when a call completes.",
      "Capture caller phone from caller ID.",
      "Store call status in a custom field on the lead.",
      "Webhook URL for Knowlarity call-end events.",
    ],
    syncedFields: ["Caller phone number", "Call status"],
    quickSetup: [
      "Go to Settings → Integrations and open Knowlarity.",
      "Enter your SuperReceptionist number and API keys.",
      "Connect, then register the webhook URL in Knowlarity.",
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "Find Knowlarity under Telephony and click Connect.",
      "Enter SuperReceptionist number, SR API key, and X API key.",
      "Copy the webhook URL and register it in Knowlarity.",
    ],
    disconnectSteps: [
      "Go to Settings → Integrations → Knowlarity in thalir.",
      "Turn off the connection toggle.",
      "Remove or update the webhook in Knowlarity if you no longer want call events.",
    ],
    stopsWorking: [
      "Automatic lead creation from inbound call-end events.",
    ],
  },

  // Mailbox providers (Settings → Integrations email section)
  gmail: {
    key: "gmail",
    name: "Gmail",
    logoUrl: "https://cdn.simpleicons.org/gmail/EA4335",
    tagline:
      "Send customer emails from your Google Workspace or Gmail inbox.",
    included: [
      "Send customer-facing email from your Gmail or Google Workspace address.",
      "Use the mailbox in campaigns, sequences, and form response email.",
      "Connect more than one mailbox if your workspace allows it.",
    ],
    quickSetup: [
      "Go to Settings → Integrations and open the Email mailbox section.",
      "Click Connect on Gmail.",
      "Sign in with Google and approve send access.",
      "Use the mailbox when sending customer email from thalir.",
    ],
    scopesIntro:
      "Gmail connect asks for permission to send email on your behalf.",
    scopes: [
      {
        scope: "gmail.send",
        access: "Write",
        purpose: "Send email from your Gmail address via thalir.",
      },
      {
        scope: "userinfo.email",
        access: "Read",
        purpose: "Identify the connected Gmail address.",
      },
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "In Email mailbox, find Gmail and click Connect.",
      "Sign in with Google and approve access.",
      "Return to thalir; the mailbox shows as connected.",
    ],
    uninstallProviderTitle: "Revoke in Google",
    uninstallProviderSteps: [
      "Open your Google Account → Security → Third-party access.",
      "Remove Pana access if listed.",
    ],
    disconnectSteps: [
      "Open Manage on the Email mailbox section.",
      "Disconnect the Gmail mailbox you no longer want to use.",
    ],
    stopsWorking: [
      "Sending customer email from that Gmail address in thalir.",
    ],
  },

  outlook: {
    key: "outlook",
    name: "Outlook",
    logoUrl: "/images/outlook-mail.svg",
    tagline:
      "Send customer emails from Microsoft Outlook / Microsoft 365.",
    included: [
      "Send customer-facing email from your Outlook or Microsoft 365 address.",
      "Use the mailbox in campaigns, sequences, and form response email.",
      "Connect more than one mailbox if your workspace allows it.",
    ],
    quickSetup: [
      "Go to Settings → Integrations and open the Email mailbox section.",
      "Click Connect on Outlook.",
      "Sign in with Microsoft and approve mail send access.",
      "Use the mailbox when sending customer email from thalir.",
    ],
    scopesIntro:
      "Outlook connect asks for permission to send email on your behalf.",
    scopes: [
      {
        scope: "Mail.Send",
        access: "Write",
        purpose: "Send email from your Outlook address via thalir.",
      },
      {
        scope: "User.Read",
        access: "Read",
        purpose: "Identify the connected Microsoft account.",
      },
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "In Email mailbox, find Outlook and click Connect.",
      "Sign in with Microsoft and approve access.",
      "Return to thalir; the mailbox shows as connected.",
    ],
    uninstallProviderTitle: "Revoke in Microsoft",
    uninstallProviderSteps: [
      "Open your Microsoft account app permissions and remove Pana if listed.",
    ],
    disconnectSteps: [
      "Open Manage on the Email mailbox section.",
      "Disconnect the Outlook mailbox you no longer want to use.",
    ],
    stopsWorking: [
      "Sending customer email from that Outlook address in thalir.",
    ],
  },

  zoho: {
    key: "zoho",
    name: "Zoho Mail",
    logoUrl: "/images/zoho-mail.svg",
    tagline:
      "Connect Zoho Mail with an app-specific password over SMTP to send customer email.",
    included: [
      "Send customer email through Zoho Mail SMTP.",
      "Supports Zoho global and Zoho EU hosts.",
      "Use an app-specific password when two-factor authentication is enabled.",
    ],
    quickSetup: [
      "Create an app-specific password in Zoho if needed.",
      "In Settings → Integrations → Email mailbox, open Zoho Mail.",
      "Enter SMTP host, credentials, and from address, then save.",
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "In Email mailbox, find Zoho Mail and click Connect.",
      "Choose Zoho or Zoho EU host and enter SMTP credentials.",
      "Save and verify the connection.",
    ],
    disconnectSteps: [
      "Open Manage on the Email mailbox section.",
      "Disconnect the Zoho Mail mailbox you no longer want to use.",
    ],
    stopsWorking: [
      "Sending customer email from that Zoho Mail address in thalir.",
    ],
  },

  "other-smtp": {
    key: "other-smtp",
    name: "Other SMTP",
    logoUrl: "",
    tagline:
      "Connect any email provider with host, port, and credentials over SMTP.",
    included: [
      "Send customer email through a custom SMTP server.",
      "Configure host, port, encryption, username, and from address.",
      "Works with providers that support standard SMTP.",
    ],
    quickSetup: [
      "Get SMTP settings from your email provider.",
      "In Settings → Integrations → Email mailbox, open Other SMTP.",
      "Enter host, port, encryption, credentials, and from address, then save.",
    ],
    installSteps: [
      "Open Settings → Integrations in thalir.",
      "In Email mailbox, find Other SMTP and click Connect.",
      "Enter host, port, encryption, username, password, and from email.",
      "Save and verify the connection.",
    ],
    disconnectSteps: [
      "Open Manage on the Email mailbox section.",
      "Disconnect the SMTP mailbox you no longer want to use.",
    ],
    stopsWorking: [
      "Sending customer email from that SMTP mailbox in thalir.",
    ],
  },
};

export function getIntegrationInfoContent(
  key: string,
): IntegrationInfoContent | null {
  return INTEGRATION_INFO_CONTENT[key] || null;
}
