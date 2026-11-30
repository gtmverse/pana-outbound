/**
 * Campaigns → "Email & LinkedIn" (combined multichannel) tab.
 * On by default; set NEXT_PUBLIC_COMBINED_CAMPAIGNS_ENABLED=false to hide it.
 */
export function isCombinedCampaignsUiEnabled(): boolean {
  return process.env.NEXT_PUBLIC_COMBINED_CAMPAIGNS_ENABLED !== "false";
}
