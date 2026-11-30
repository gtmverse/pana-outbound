import apiClient from "@/lib/apiClient";
import type {
  FrontendOAuthProvider,
  IntegrationCatalogResponse,
  IntegrationConnection,
  IntegrationConnectionsResponse,
  KnowlarityConnectPayload,
  KnowlarityConnectResponse,
  OAuthCallbackResponse,
  OAuthConnectResponse,
} from "./types";
import { isFrontendOAuthProvider } from "./constants";
import { isPerUserProvider } from "./catalog-ui";

const API_URL = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";

function platformBase(workspaceId: string) {
  return `/v1/${workspaceId}/integrations`;
}

/** Normalize localhost vs 127.0.0.1 for OAuth redirect URIs. */
export function normalizeOAuthOrigin(origin: string): string {
  return origin.replace(/^https?:\/\/127\.0\.0\.1(:\d+)?$/, "http://localhost$1");
}

export function frontendOAuthRedirectUri(providerKey: FrontendOAuthProvider): string {
  if (typeof window === "undefined") return "";
  const origin = normalizeOAuthOrigin(window.location.origin);
  if (providerKey === "teams") {
    return `${origin}/api/v1/integrations/teams/callback/`;
  }
  // Microsoft does not allow ?provider= on the redirect URI.
  if (
    providerKey === "microsoft-calendar" ||
    providerKey === "microsoft-dynamics-365"
  ) {
    return `${origin}/auth/oauth/callback/`;
  }
  // Google Cloud is registered with a trailing slash before the query string.
  if (providerKey === "google-calendar") {
    return `${origin}/auth/oauth/callback/?provider=google-calendar`;
  }
  // HubSpot, Pipedrive, Salesforce, Slack, Attio, Zoho — registered without
  // the extra slash (pre-17 Aug format). Do not change these.
  return `${origin}/auth/oauth/callback?provider=${encodeURIComponent(providerKey)}`;
}

export function backendApiRoot(): string {
  return API_URL.replace(/\/api\/?$/, "");
}

/**
 * Olai uses its own Calendly OAuth app, registered with this callback.
 * The backend falls back to the shared callback until CALENDLY_OLAI_* is set.
 */
export function calendlyBackendCallbackUri(): string {
  return `${backendApiRoot()}/api/v1/integrations/calendly/olai/callback/`;
}

/** @deprecated Prefer connection metadata `webhook_url` from the backend (uses API_BASE_URL). */
export function scopedWebhookUrl(providerKey: string, workspaceId: string): string {
  const apiRoot = backendApiRoot();
  return `${apiRoot}/api/v1/integrations/webhooks/${providerKey}/${workspaceId}/`;
}

export function findConnection(
  connections: IntegrationConnection[],
  providerKey: string,
  options?: { userId?: string | null; externalAccountId?: string },
): IntegrationConnection | undefined {
  if (isPerUserProvider(providerKey) && !options?.userId) {
    return undefined;
  }

  return connections.find((connection) => {
    if (connection.provider_key !== providerKey) return false;
    if (connection.status !== "connected") return false;
    if (options?.userId && connection.created_by_id !== options.userId) {
      return false;
    }
    if (
      options?.externalAccountId &&
      connection.external_account_id !== options.externalAccountId
    ) {
      return false;
    }
    return true;
  });
}

export function isProviderConnected(
  connections: IntegrationConnection[],
  providerKey: string,
  options?: { userId?: string | null },
): boolean {
  return Boolean(findConnection(connections, providerKey, options));
}

class IntegrationsClient {
  async getCatalog(workspaceId: string): Promise<IntegrationCatalogResponse> {
    return apiClient.get(`${platformBase(workspaceId)}/catalog/`);
  }

  async listConnections(
    workspaceId: string,
    page = 1,
    pageSize = 50,
  ): Promise<IntegrationConnectionsResponse> {
    return apiClient.get(`${platformBase(workspaceId)}/connections/`, {
      params: { page, page_size: pageSize },
    });
  }

  async startOAuthConnect(
    workspaceId: string,
    providerKey: string,
    body: Record<string, unknown>,
  ): Promise<OAuthConnectResponse> {
    return apiClient.post(`${platformBase(workspaceId)}/${providerKey}/connect/`, body);
  }

  async completeOAuthCallback(
    workspaceId: string,
    providerKey: string,
    body: Record<string, unknown>,
  ): Promise<OAuthCallbackResponse> {
    return apiClient.post(
      `${platformBase(workspaceId)}/${providerKey}/callback/`,
      body,
    );
  }

  async disconnectConnection(connectionId: string): Promise<{ disconnected?: boolean }> {
    return apiClient.delete(`/v1/integrations/connections/${connectionId}/`);
  }

  /** Tick or untick a CRM's "push captured leads" checkbox. */
  async setConnectionAutoPush(
    connectionId: string,
    autoPushLeads: boolean,
  ): Promise<IntegrationConnection> {
    return apiClient.patch(`/v1/integrations/connections/${connectionId}/`, {
      auto_push_leads: autoPushLeads,
    });
  }

  async getConnection(connectionId: string) {
    return apiClient.get(`/v1/integrations/connections/${connectionId}/`);
  }

  async runConnectionAction(
    connectionId: string,
    action: string,
    body: Record<string, unknown> = {},
  ) {
    return apiClient.post(
      `/v1/integrations/connections/${connectionId}/actions/${action}/`,
      body,
    );
  }

  async disconnectProvider(
    workspaceId: string,
    providerKey: string,
    options?: { userId?: string | null },
  ): Promise<void> {
    const { results } = await this.listConnections(workspaceId, 1, 100);
    const matches = results.filter(
      (connection) =>
        connection.provider_key === providerKey && connection.status === "connected",
    );

    const targets =
      options?.userId != null
        ? matches.filter((connection) => connection.created_by_id === options.userId)
        : isPerUserProvider(providerKey)
          ? []
          : matches;

    await Promise.all(
      targets.map((connection) => this.disconnectConnection(connection.id)),
    );
  }

  /** Calendly uses backend OAuth redirect; platform connect is POST. */
  async startCalendlyConnect(
    workspaceId: string,
    params: { redirect_uri: string; app_domain?: string },
  ): Promise<OAuthConnectResponse> {
    return this.startOAuthConnect(workspaceId, "calendly", params);
  }

  async connectKnowlarity(
    workspaceId: string,
    payload: KnowlarityConnectPayload,
  ): Promise<KnowlarityConnectResponse> {
    return apiClient.post(`${platformBase(workspaceId)}/knowlarity/connect/`, payload);
  }

  /** Phase 6 — unified sync via connection id. */
  async syncConnection(
    connectionId: string,
    body: Record<string, unknown> = {},
    options?: { background?: boolean },
  ) {
    const payload = { ...body };
    if (options?.background) {
      payload.background = true;
    }
    return apiClient.post(
      `/v1/integrations/connections/${connectionId}/sync/`,
      payload,
    );
  }

  /** Poll CRM sync job status (unified sync engine). */
  async getSyncRun(syncRunId: string) {
    return apiClient.get(`/v1/integrations/sync-runs/${syncRunId}/`);
  }

  /** Contact count preview before CRM sync. */
  async getConnectionSyncPreview(connectionId: string) {
    return apiClient.get(`/v1/integrations/connections/${connectionId}/sync-preview/`);
  }

  /** Browse paginated contacts list for preview/selection. */
  async getConnectionContacts(
    connectionId: string,
    params?: { after?: string; limit?: number; search?: string },
  ) {
    return apiClient.get<{
      contacts: Array<{
        id: string;
        first_name?: string;
        last_name?: string;
        display_name?: string;
        email?: string;
        company?: string;
        job_title?: string;
        phone?: string;
      }>;
      next_cursor?: string | null;
      has_more?: boolean;
      page_size?: number;
    }>(`/v1/integrations/connections/${connectionId}/contacts/`, {
      params,
    });
  }

  /** Active (queued/running) CRM sync jobs for a workspace. */
  async listActiveSyncRuns(workspaceId: string) {
    return apiClient.get(`/v1/${workspaceId}/integrations/sync-runs/active/`);
  }

  async registerPipedriveWebhook(workspaceId: string) {
    const { results } = await this.listConnections(workspaceId, 1, 100);
    const connection = results.find(
      (row) => row.provider_key === "pipedrive" && row.status === "connected",
    );
    if (!connection) {
      throw new Error("Pipedrive is not connected");
    }
    return this.runConnectionAction(connection.id, "register-webhook");
  }

  async registerAttioWebhook(workspaceId: string, webhookBaseUrl: string) {
    return apiClient.post("/v1/integrations/attio/register-webhook/", {
      workspace_id: workspaceId,
      webhook_base_url: webhookBaseUrl,
    });
  }

  async setupSalesforceWebhook(workspaceId: string, webhookBaseUrl: string) {
    const { results } = await this.listConnections(workspaceId, 1, 100);
    const connection = results.find(
      (row) => row.provider_key === "salesforce" && row.status === "connected",
    );
    if (!connection) {
      throw new Error("Salesforce is not connected");
    }
    return this.runConnectionAction(connection.id, "setup-webhook");
  }

  async unregisterSalesforceWebhook(workspaceId: string) {
    const { results } = await this.listConnections(workspaceId, 1, 100);
    const connection = results.find(
      (row) => row.provider_key === "salesforce" && row.status === "connected",
    );
    if (!connection) {
      throw new Error("Salesforce is not connected");
    }
    return this.runConnectionAction(connection.id, "unregister-webhook");
  }

  async sendSlackTestNotification(workspaceId: string, channel: string, message: string = "Test notification from Pana Space") {
    return apiClient.post(`${platformBase(workspaceId)}/slack/test-notification/`, {
      workspace_id: workspaceId,
      channel,
      message,
    });
  }

  async getTeams(workspaceId: string) {
    return apiClient.get("/v1/integrations/teams/teams/", {
      params: { workspace_id: workspaceId },
    });
  }

  async getTeamsChannels(workspaceId: string, teamId: string) {
    return apiClient.get(`/v1/integrations/teams/teams/${teamId}/channels/`, {
      params: { workspace_id: workspaceId },
    });
  }

  async setTeamsDefaultChannel(
    workspaceId: string,
    teamId: string,
    channelId: string,
    teamName?: string,
    channelName?: string
  ) {
    return apiClient.post("/v1/integrations/teams/set-default-channel/", {
      workspace_id: workspaceId,
      team_id: teamId,
      channel_id: channelId,
      team_name: teamName,
      channel_name: channelName,
    }, {
      params: { workspace_id: workspaceId },
    });
  }

  /** Calendly scheduling — legacy backend routes, centralized for Phase 9. */
  async getCalendlyEventTypes(workspaceId: string) {
    return apiClient.get("/v1/integrations/calendly/event-types/", {
      params: { workspace_id: workspaceId },
    });
  }

  tryGetCalendlyAvailableTimes(
    workspaceId: string,
    params: {
      event_type_uri: string;
      start_date: string;
      end_date: string;
    },
  ) {
    return apiClient.tryGet("/v1/integrations/calendly/available-times/", {
      params: { workspace_id: workspaceId, ...params },
    });
  }

  tryCreateCalendlyBooking(
    workspaceId: string,
    body: {
      event_type_uri: string;
      start_time: string;
      invitee_name: string;
      invitee_email: string;
      timezone?: string;
    },
  ) {
    return apiClient.tryPost("/v1/integrations/calendly/create-booking/", {
      workspace_id: workspaceId,
      ...body,
    });
  }

  /** Google Calendar demo events (legacy route). */
  async createGoogleDemoEvent(
    workspaceId: string,
    body: {
      start_time: string;
      end_time: string;
      attendee_email: string;
      title?: string;
      description?: string;
      timezone?: string;
    },
  ) {
    return apiClient.post("/v1/integrations/calendar/create-demo-event/", {
      workspace_id: workspaceId,
      ...body,
    });
  }

  tryCreateGoogleDemoEvent(
    workspaceId: string,
    body: {
      start_time: string;
      end_time: string;
      attendee_email: string;
      title?: string;
      description?: string;
      timezone?: string;
    },
  ) {
    return apiClient.tryPost("/v1/integrations/calendar/create-demo-event/", {
      workspace_id: workspaceId,
      ...body,
    });
  }

  /** Microsoft Calendar demo events. */
  async createMicrosoftDemoEvent(
    workspaceId: string,
    body: {
      start_time: string;
      end_time: string;
      attendee_email: string;
      title?: string;
      description?: string;
      timezone?: string;
    },
  ) {
    return apiClient.post("/v1/integrations/microsoft-calendar/create-demo-event/", {
      workspace_id: workspaceId,
      ...body,
    });
  }

  /** HubSpot Meetings scheduling pages for the demo form. */
  async getHubSpotMeetingLinks(workspaceId: string) {
    return apiClient.get("/v1/integrations/hubspot/meeting-links/", {
      params: { workspace_id: workspaceId },
    });
  }

  tryGetHubSpotAvailableTimes(
    workspaceId: string,
    params: {
      slug: string;
      start_date: string;
      timezone?: string;
    },
  ) {
    return apiClient.tryGet("/v1/integrations/hubspot/available-times/", {
      params: { workspace_id: workspaceId, ...params },
    });
  }

  /** HubSpot CRM meetings for calendar overlay (legacy route). */
  async getHubSpotMeetings(
    workspaceId: string,
    params: { start: string; end: string; sync_demo_bookings?: boolean },
  ) {
    return apiClient.get("/v1/integrations/hubspot/meetings/", {
      params: {
        workspace_id: workspaceId,
        sync_demo_bookings: params.sync_demo_bookings ?? true,
        ...params,
      },
    });
  }

  /** Pull HubSpot CRM meetings into Demo Bookings (default ±62 / +186 day window). */
  async syncHubSpotMeetings(
    workspaceId: string,
    params?: { start?: string; end?: string },
  ) {
    const now = new Date();
    const start =
      params?.start ??
      new Date(now.getTime() - 62 * 24 * 60 * 60 * 1000).toISOString();
    const end =
      params?.end ??
      new Date(now.getTime() + 186 * 24 * 60 * 60 * 1000).toISOString();
    return this.getHubSpotMeetings(workspaceId, {
      start,
      end,
      sync_demo_bookings: true,
    });
  }

  /** @deprecated Prefer getConnection(connectionId) — legacy status routes. */
  async getKnowlarityStatus(workspaceId: string) {
    return apiClient.get("/v1/integrations/knowlarity/status/", {
      params: { workspace_id: workspaceId },
    });
  }

  async getHubSpotStatus(workspaceId: string) {
    return apiClient.get("/v1/integrations/hubspot/status/", {
      params: { workspace_id: workspaceId },
    });
  }

  async getPipedriveStatus(workspaceId: string) {
    return apiClient.get("/v1/integrations/pipedrive/status/", {
      params: { workspace_id: workspaceId },
    });
  }

  async getSalesforceStatus(workspaceId: string) {
    return apiClient.get("/v1/integrations/salesforce/status/", {
      params: { workspace_id: workspaceId },
    });
  }

  async getZohoCrmStats(workspaceId: string) {
    return apiClient.get<{ total_contacts: number; has_email_contacts: number }>(
      "/v1/integrations/zoho/stats/",
      {
        params: { workspace_id: workspaceId },
      },
    );
  }

  async getAttioStats(workspaceId: string) {
    return apiClient.get<{ total_contacts: number; has_email_contacts: number }>(
      "/v1/integrations/attio/stats/",
      {
        params: { workspace_id: workspaceId },
      },
    );
  }

  async getDynamicsStats(workspaceId: string) {
    return apiClient.get<{ total_contacts: number; has_email_contacts: number }>(
      "/v1/integrations/microsoft-dynamics-365/stats/",
      {
        params: { workspace_id: workspaceId },
      },
    );
  }
}

export const integrationsClient = new IntegrationsClient();

export function assertFrontendOAuthProvider(
  providerKey: string,
): FrontendOAuthProvider {
  if (!isFrontendOAuthProvider(providerKey)) {
    throw new Error(`Unsupported OAuth provider: ${providerKey}`);
  }
  return providerKey;
}
