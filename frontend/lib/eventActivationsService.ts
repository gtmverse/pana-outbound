import apiClient from "@/lib/apiClient";

export type TouchpointType = {
  id: string;
  name: string;
  slug?: string;
  description?: string;
  color: string;
  sort_order: number;
  is_active: boolean;
  is_default: boolean;
  created_at?: string;
  updated_at?: string;
};

export type ActivationMetrics = {
  allocated_budget: number | null;
  total_spent: number;
  remaining_budget: number | null;
  qr_count: number;
  expense_count: number;
  scan_count: number;
  unique_scan_count?: number | null;
  lead_scan_count: number;
};

export type EventActivation = {
  id: string;
  event: string;
  touchpoint_type: string;
  touchpoint_type_name?: string;
  touchpoint_type_color?: string;
  name: string;
  description?: string;
  location?: string;
  status: "planned" | "live" | "done" | "cancelled";
  allocated_budget?: string | number | null;
  allocated_budget_currency?: string | null;
  sort_order?: number;
  metrics?: ActivationMetrics;
  created_at?: string;
  updated_at?: string;
};

export type ActivationCreatePayload = {
  touchpoint_type: string;
  name: string;
  description?: string;
  location?: string;
  status?: string;
  allocated_budget?: number | string | null;
  allocated_budget_currency?: string | null;
  sort_order?: number;
};

function unwrapList(data: any): any[] {
  if (Array.isArray(data)) return data;
  if (Array.isArray(data?.results)) return data.results;
  return [];
}

export async function listTouchpointTypes(
  workspaceId: string,
  params?: { is_active?: boolean },
): Promise<TouchpointType[]> {
  const data = await apiClient.get(`/v1/${workspaceId}/touchpoint-types/`, {
    params: {
      is_active: params?.is_active == null ? undefined : String(params.is_active),
    },
  });
  return unwrapList(data) as TouchpointType[];
}

export async function createTouchpointType(
  workspaceId: string,
  payload: {
    name: string;
    description?: string;
    color?: string;
    is_active?: boolean;
  },
): Promise<TouchpointType> {
  return apiClient.post(`/v1/${workspaceId}/touchpoint-types/`, payload);
}

export async function updateTouchpointType(
  workspaceId: string,
  typeId: string,
  payload: {
    name?: string;
    description?: string;
    color?: string;
    is_active?: boolean;
    sort_order?: number;
  },
): Promise<TouchpointType> {
  return apiClient.patch(
    `/v1/${workspaceId}/touchpoint-types/${typeId}/`,
    payload,
  );
}

export async function deleteTouchpointType(
  workspaceId: string,
  typeId: string,
): Promise<void> {
  await apiClient.delete(`/v1/${workspaceId}/touchpoint-types/${typeId}/`);
}

export async function listEventActivations(
  workspaceId: string,
  eventId: string,
): Promise<EventActivation[]> {
  const data = await apiClient.get(
    `/v1/${workspaceId}/events/${eventId}/activations/`,
  );
  return unwrapList(data) as EventActivation[];
}

export async function createEventActivation(
  workspaceId: string,
  eventId: string,
  payload: ActivationCreatePayload,
): Promise<EventActivation> {
  return apiClient.post(
    `/v1/${workspaceId}/events/${eventId}/activations/`,
    payload,
  );
}

export async function updateEventActivation(
  workspaceId: string,
  eventId: string,
  activationId: string,
  payload: Partial<ActivationCreatePayload>,
): Promise<EventActivation> {
  return apiClient.patch(
    `/v1/${workspaceId}/events/${eventId}/activations/${activationId}/`,
    payload,
  );
}

export async function deleteEventActivation(
  workspaceId: string,
  eventId: string,
  activationId: string,
): Promise<void> {
  await apiClient.delete(
    `/v1/${workspaceId}/events/${eventId}/activations/${activationId}/`,
  );
}

export type ActivationAttendee = {
  id: string;
  display_name: string;
  email: string;
  company: string;
  source: string;
  slug: string;
  captured_at?: string | null;
};

export type ActivationLeadStats = {
  activations: Array<{
    id: string;
    name: string;
    touchpoint_type_name?: string | null;
    color?: string;
    event_id?: string | null;
    lead_count: number;
  }>;
  total_identified_leads: number;
  multi_activity_leads: number;
};

export async function listActivationAttendees(
  workspaceId: string,
  eventId: string,
  activationId: string,
  params?: { limit?: number },
): Promise<{ count: number; results: ActivationAttendee[] }> {
  return apiClient.get(
    `/v1/${workspaceId}/events/${eventId}/activations/${activationId}/attendees/`,
    { params: { limit: params?.limit } },
  );
}

export async function getEventActivationLeadStats(
  workspaceId: string,
  eventId: string,
): Promise<ActivationLeadStats> {
  return apiClient.get(
    `/v1/${workspaceId}/events/${eventId}/activations/lead-stats/`,
  );
}
