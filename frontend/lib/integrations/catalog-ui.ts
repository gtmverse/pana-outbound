import type { IntegrationProvider } from "./types";
import {
  HIDDEN_INTEGRATION_KEYS,
  INTEGRATION_DESCRIPTIONS,
  INTEGRATION_LOGOS,
} from "./constants";

export type DisplayIntegration = {
  id: string;
  name: string;
  provider: string;
  description: string;
  icon: string;
  logoUrl: string;
  category: string;
  authType: string;
};

const CATEGORY_ICONS: Record<string, string> = {
  calendar: "📅",
  scheduling: "📅",
  crm: "💼",
  telephony: "📞",
  campaign: "🚀",
  communication: "💬",
  other: "💬",
};

/** Map API catalog categories to settings sidebar filter ids. */
export function mapCatalogCategory(category: string): string {
  if (category === "scheduling") return "calendar";
  // Legacy Slack catalog used "other"; treat as alerts/notifications.
  if (category === "other") return "communication";
  return category;
}

const hiddenKeys = new Set<string>(HIDDEN_INTEGRATION_KEYS);

export function catalogToDisplayItems(
  providers: IntegrationProvider[],
): DisplayIntegration[] {
  return providers
    .filter(
      (provider) =>
        provider.enabled &&
        !provider.coming_soon &&
        !hiddenKeys.has(provider.key),
    )
    .map((provider) => ({
      id: provider.key,
      name: provider.name,
      provider: provider.name,
      description:
        INTEGRATION_DESCRIPTIONS[provider.key] ||
        `Connect ${provider.name} to your workspace.`,
      icon: CATEGORY_ICONS[provider.category] || "🔌",
      logoUrl: INTEGRATION_LOGOS[provider.key] || provider.logo_url || "",
      category: mapCatalogCategory(provider.category),
      authType: provider.auth_type,
    }));
}

const PER_USER_PROVIDERS = new Set([
  "google-calendar",
  "microsoft-calendar",
]);

/** Per-user cardinality — connection scoped to the connecting user. */
export function isPerUserProvider(providerKey: string): boolean {
  return PER_USER_PROVIDERS.has(providerKey);
}
