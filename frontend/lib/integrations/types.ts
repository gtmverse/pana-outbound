export type IntegrationAuthType = "oauth2" | "api_key";

export type IntegrationProvider = {
  key: string;
  name: string;
  category: string;
  logo_url: string;
  auth_type: IntegrationAuthType;
  tier: number;
  cardinality: string;
  capabilities: string[];
  config_schema: Record<string, unknown>;
  oauth?: Record<string, unknown> | null;
  enabled: boolean;
  coming_soon?: boolean;
  connected?: boolean;
};

export type IntegrationCatalogResponse = {
  providers: IntegrationProvider[];
  etag?: string;
};

export type IntegrationConnection = {
  id: string;
  provider_key: string;
  auth_type: IntegrationAuthType;
  status: string;
  external_account_id: string;
  scopes: string[];
  config: Record<string, unknown>;
  expires_at: string | null;
  last_sync_at: string | null;
  last_error: string | null;
  created_at: string;
  updated_at: string;
  created_by_id: string | null;
  /** CRMs only: whether captured leads are pushed to this CRM right away. */
  auto_push_leads?: boolean | null;
};

export type IntegrationConnectionDetail = IntegrationConnection & {
  metadata?: Record<string, unknown>;
};

export type IntegrationConnectionsResponse = {
  count: number;
  page: number;
  page_size: number;
  results: IntegrationConnection[];
};

export type OAuthConnectResponse = {
  auth_url: string;
  provider?: string;
};

export type OAuthCallbackResponse = {
  connected?: boolean;
  connection_id?: string;
  message?: string;
  workspace_id?: string;
  app_domain?: string;
};

export type KnowlarityConnectPayload = {
  knowlarity_number: string;
  sr_api_key: string;
  x_api_key: string;
};

export type KnowlarityConnectResponse = {
  connected?: boolean;
  webhook_url?: string;
  connection_id?: string;
};
