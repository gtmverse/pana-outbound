const WORKSPACE_KEY = "integration_oauth_workspace";
const PROVIDER_KEY = "integration_oauth_provider";

/** Legacy session keys kept for backwards compatibility during rollout. */
const LEGACY_WORKSPACE_KEYS: Record<string, string> = {
  hubspot: "hubspot_workspace_id",
  pipedrive: "pipedrive_workspace_id",
  salesforce: "salesforce_workspace_id",
  "google-calendar": "google_calendar_workspace",
};

export function storeOAuthSession(providerKey: string, workspaceId: string) {
  if (typeof window === "undefined") return;
  sessionStorage.setItem(WORKSPACE_KEY, workspaceId);
  sessionStorage.setItem(PROVIDER_KEY, providerKey);
  const legacyKey = LEGACY_WORKSPACE_KEYS[providerKey];
  if (legacyKey) {
    sessionStorage.setItem(legacyKey, workspaceId);
  }
  if (providerKey === "google-calendar") {
    sessionStorage.setItem("google_calendar_redirect", "/settings/integrations");
  }
}

export function readOAuthWorkspaceId(providerKey: string): string | null {
  if (typeof window === "undefined") return null;
  return (
    sessionStorage.getItem(WORKSPACE_KEY) ||
    sessionStorage.getItem(LEGACY_WORKSPACE_KEYS[providerKey] || "") ||
    null
  );
}

export function clearOAuthSession(providerKey: string) {
  if (typeof window === "undefined") return;
  sessionStorage.removeItem(WORKSPACE_KEY);
  sessionStorage.removeItem(PROVIDER_KEY);
  const legacyKey = LEGACY_WORKSPACE_KEYS[providerKey];
  if (legacyKey) sessionStorage.removeItem(legacyKey);
  if (providerKey === "google-calendar") {
    sessionStorage.removeItem("google_calendar_redirect");
    sessionStorage.removeItem("google_calendar_workspace");
  }
  if (providerKey === "microsoft-dynamics-365") {
    sessionStorage.removeItem("dynamics_resource_url");
  }
}
