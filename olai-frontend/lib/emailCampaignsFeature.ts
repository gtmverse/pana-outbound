/**
 * Email campaigns UI is disabled until the module is complete.
 * Mailbox connections remain available under Settings → Integrations.
 */
export function isEmailCampaignsUiEnabled(): boolean {
  return process.env.NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED === "true";
}

/**
 * Workspace Campaigns → Transactional catalog.
 * Hidden for now: transactional mail stays on events/forms/templates;
 * it will move into the per-event campaign hub later. Keep code paths —
 * flip to true to re-show the tab without restoring from git.
 *
 * Event campaign hub (Landing | Registration | Emails) lives on the event
 * detail tab ``Campaign hub`` (`?tab=landing&hub=`).
 */
export const SHOW_CAMPAIGNS_TRANSACTIONAL_TAB = false;
