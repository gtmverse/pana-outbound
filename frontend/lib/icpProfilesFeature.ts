/**
 * Account-level ICP profiles (Settings → Ideal customer profiles, Company profile,
 * Event preferences). On by default; set NEXT_PUBLIC_ICP_PROFILES_ENABLED=false to fall
 * back to the legacy single-form ICP page.
 */
export function isIcpProfilesUiEnabled(): boolean {
  return process.env.NEXT_PUBLIC_ICP_PROFILES_ENABLED !== "false";
}

/**
 * Discover → ICP picker beside the prompt. Hidden by default: Discover keeps the
 * legacy ICP config flow. Set NEXT_PUBLIC_DISCOVER_ICP_PICKER_ENABLED=true (with
 * ICP profiles on) to show it.
 */
export function isDiscoverIcpPickerEnabled(): boolean {
  return (
    isIcpProfilesUiEnabled() && process.env.NEXT_PUBLIC_DISCOVER_ICP_PICKER_ENABLED === "true"
  );
}

/** Event detail → Prospects tab. On by default; set NEXT_PUBLIC_EVENT_PROSPECTS_ENABLED=false to hide. */
export function isEventProspectsUiEnabled(): boolean {
  return process.env.NEXT_PUBLIC_EVENT_PROSPECTS_ENABLED !== "false";
}
