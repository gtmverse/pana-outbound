import apiClient from "@/lib/apiClient";

/** Chili Piper (API-key) integration — backend: apps/integrations/api/chili_piper.py */

export const CHILI_PIPER_KEY = "chili-piper";

export type ChiliPiperRouter = {
  id: string;
  name: string;
  slug: string;
  accepts_routing: boolean;
  workspace_id: string;
  form_fields: {
    reference: string;
    label: string;
    required: boolean;
    data_type?: string;
    options?: string[];
  }[];
};

export type ChiliPiperCalendarAssignment = "chili_piper_routing" | "lead_owner";
export type ChiliPiperFieldMapping = { source: string; target: string };
export type ChiliPiperStaticMapping = { target: string; value: string };

export type ChiliPiperSourceField = { key: string; label: string; kind: "lead" | "custom" };

export type ChiliPiperTargetField = {
  reference: string;
  label: string;
  required: boolean;
  data_type: string;
  options: string[];
  /** Dropdown in Chili Piper — only a static value from `options` is allowed. */
  select: boolean;
  origin: "router" | "data_fields";
};

export type ChiliPiperSettings = {
  default_router_slug: string;
  calendar_assignment: ChiliPiperCalendarAssignment;
  field_mappings: ChiliPiperFieldMapping[];
  static_mappings: ChiliPiperStaticMapping[];
  using_default_mappings: boolean;
};

export type ChiliPiperConfig = {
  settings: ChiliPiperSettings;
  saved_router_slug: string;
  router: { slug: string; name: string; has_form_fields: boolean } | null;
  routers: { slug: string; name: string; accepts_routing: boolean }[];
  source_fields: ChiliPiperSourceField[];
  target_fields: ChiliPiperTargetField[];
  unmapped_required: { reference: string; label: string }[];
  /** Account fields we'd normally send that this router's form doesn't collect. */
  fields_not_on_router: { reference: string; label: string }[];
  options_missing: boolean;
  calendar_assignment_options: {
    value: ChiliPiperCalendarAssignment;
    label: string;
    requires_permission: string | null;
  }[];
  user_lookup_error: string | null;
  routers_fetched_at: string | null;
  catalog_errors: Record<string, string>;
  /** Only on a PUT response. */
  warnings?: string[];
};

export type ChiliPiperTestResult = {
  ping: "ok";
  router_slug: string | null;
  form: Record<string, string>;
  missing_required: { reference: string; label: string }[];
  assignment: {
    mode: ChiliPiperCalendarAssignment;
    assignee_slug: string | null;
    note: string;
  };
  live: { routing_link: string; route_id: string; scheduling_allowed: boolean } | null;
};

export type ChiliPiperStatus = {
  connected: boolean;
  status: "connected" | "error" | "expired" | "disconnected";
  connection_id?: string;
  key_last4?: string;
  connected_at?: string;
  connected_by_id?: string | null;
  last_verified_at?: string | null;
  last_error?: string | null;
  routers_count?: number;
  catalog_errors?: Record<string, string>;
};

export type ChiliPiperConnectResponse = {
  connection_id: string;
  status: string;
  key_last4: string;
  routers: ChiliPiperRouter[];
  data_fields_count: number;
  warnings: string[];
};

export type ChiliPiperRouting = {
  id: string;
  lead_id: string | null;
  router_slug: string;
  route_id: string;
  status: "link_created" | "slots_offered" | "scheduling" | "scheduled" | "cancelled";
  routing_link: string;
  scheduling_allowed: boolean;
  start_times: string[];
  duration: string;
  meeting_id: string | null;
  start_time: string | null;
  demo_booking_id: string | null;
  end_time: string | null;
  assigned_user_slug: string | null;
  assignment_note: string | null;
};

export type ChiliPiperBookPayload = {
  lead_id: string;
  router_slug: string;
  interval?: { starts_at: string; duration: string };
  timezone?: string;
  form_overrides?: Record<string, string>;
  /** A rep from getRouterPeople — routing is forced to them. */
  assignee_user_id?: string;
};

/** A rep a router can book with. `bookable` is false when Chili Piper has no booking slug for them. */
export type ChiliPiperPerson = { user_id: string; name: string; bookable: boolean };

export type ChiliPiperConfirmPayload = {
  route_id: string;
  start_time: string;
  /** Saved on the DemoBooking (Schedule demo sheet). */
  event_name?: string;
  notes?: string;
  workspace_event_id?: string;
};

/** Field the router requires but the lead could not fill — returned with a 400. */
export type ChiliPiperMissingField = { reference: string; label: string };

function base(workspaceId: string) {
  return `/v1/${workspaceId}/integrations/chili-piper`;
}

export const chiliPiperClient = {
  getStatus(workspaceId: string): Promise<ChiliPiperStatus> {
    return apiClient.get(`${base(workspaceId)}/`);
  },

  connect(workspaceId: string, apiKey: string): Promise<ChiliPiperConnectResponse> {
    return apiClient.post(`${base(workspaceId)}/connect/`, { api_key: apiKey });
  },

  disconnect(connectionId: string): Promise<{ disconnected?: boolean }> {
    return apiClient.delete(`/v1/integrations/connections/${connectionId}/`);
  },

  getRouters(
    workspaceId: string,
    refresh = false,
  ): Promise<{
    routers: ChiliPiperRouter[];
    fetched_at: string | null;
    default_router_slug: string | null;
    warnings: string[];
  }> {
    return apiClient.get(`${base(workspaceId)}/routers/${refresh ? "?refresh=1" : ""}`);
  },

  /** `previewRouterSlug` returns what switching to that router would look like, without saving. */
  getConfig(workspaceId: string, previewRouterSlug?: string): Promise<ChiliPiperConfig> {
    const query = previewRouterSlug !== undefined
      ? `?router_slug=${encodeURIComponent(previewRouterSlug)}`
      : "";
    return apiClient.get(`${base(workspaceId)}/config/${query}`);
  },

  saveConfig(
    workspaceId: string,
    payload: Partial<Omit<ChiliPiperSettings, "using_default_mappings">>,
  ): Promise<ChiliPiperConfig> {
    return apiClient.put(`${base(workspaceId)}/config/`, payload);
  },

  testConfig(
    workspaceId: string,
    payload: { live?: boolean; email?: string; router_slug?: string },
  ): Promise<ChiliPiperTestResult> {
    return apiClient.post(`${base(workspaceId)}/config/test/`, payload);
  },

  book(workspaceId: string, payload: ChiliPiperBookPayload): Promise<ChiliPiperRouting> {
    return apiClient.post(`${base(workspaceId)}/book/`, payload);
  },

  confirm(workspaceId: string, payload: ChiliPiperConfirmPayload): Promise<ChiliPiperRouting> {
    return apiClient.post(`${base(workspaceId)}/book/confirm/`, payload);
  },

  getRouterPeople(
    workspaceId: string,
    routerSlug: string,
  ): Promise<{ people: ChiliPiperPerson[]; notes: string[] }> {
    return apiClient.get(`${base(workspaceId)}/routers/${encodeURIComponent(routerSlug)}/people/`);
  },
};

/** SWR key for the status endpoint — shared so connect/disconnect can revalidate it. */
export const chiliPiperStatusKey = (workspaceId?: string | null) =>
  workspaceId ? ["chili-piper-status", workspaceId] : null;

export function missingFieldsFromError(error: unknown): ChiliPiperMissingField[] {
  const details = (error as { details?: { missing_fields?: unknown } })?.details;
  const fields = details?.missing_fields;
  return Array.isArray(fields) ? (fields as ChiliPiperMissingField[]) : [];
}
