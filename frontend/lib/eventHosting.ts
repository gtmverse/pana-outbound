/**
 * Hosting tools for owned events: registration settings, attendees and check-in.
 */

import apiClient from "@/lib/apiClient";

export type RegistrationMode = "open" | "approval" | "invite_only";

export type ParticipantRole =
  | "attendee"
  | "speaker"
  | "sponsor"
  | "exhibitor"
  | "vip"
  | "staff"
  | "press"
  | "guest";

export type ParticipantStatus =
  | "invited"
  | "pending"
  | "registered"
  | "waitlisted"
  | "checked_in"
  | "cancelled"
  | "declined"
  | "no_show";

export type HostingSettings = {
  registration_mode: RegistrationMode;
  registration_open: boolean;
  capacity: number | null;
  waitlist_enabled: boolean;
  access_code: string;
  allow_transfers: boolean;
  allow_self_cancel: boolean;
  currency: string;
  fee_mode: "absorb" | "pass";
  consent: {
    terms_text?: string;
    terms_url?: string;
    terms_required?: boolean;
    marketing_text?: string;
  };
  allow_refund_requests: boolean;
  tax_enabled: boolean;
  tax_name: string;
  tax_rate: string;
  tax_inclusive: boolean;
  invoice_business_name: string;
  invoice_tax_id: string;
  invoice_address: string;
  /** Door-staff link credential (read-only; rotate with regenerateCheckinCode). */
  checkin_code: string;
  staff_checkin_url: string;
  updated_at: string;
};

export type HostingStats = {
  capacity: number | null;
  seats_taken: number;
  seats_left: number | null;
  total: number;
  by_status: Partial<Record<ParticipantStatus, number>>;
  registered: number;
  checked_in: number;
  pending: number;
  waitlisted: number;
};

export type Participant = {
  id: string;
  display_name: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  company: string;
  job_title: string;
  role: ParticipantRole;
  status: ParticipantStatus;
  source: string;
  ticket_code: string;
  ticket_type_name: string;
  answers: Record<string, unknown>;
  consents: Record<string, unknown>;
  notes: string;
  lead_id: string | null;
  portal_url: string;
  /** The attendee pass code — what the badge QR encodes and scanners read. */
  pass_code?: string;
  registered_at: string | null;
  approved_at: string | null;
  cancelled_at: string | null;
  checked_in_at: string | null;
  created_at: string;
};

export type ParticipantPage = {
  count: number;
  next: string | null;
  previous: string | null;
  results: Participant[];
};

export type BulkAction =
  | "approve"
  | "decline"
  | "check_in"
  | "undo_check_in"
  | "cancel"
  | "set_role"
  | "set_status"
  | "remove"
  | "send_invite";

export const ROLE_OPTIONS: { value: ParticipantRole; label: string }[] = [
  { value: "attendee", label: "Attendee" },
  { value: "speaker", label: "Speaker" },
  { value: "vip", label: "VIP" },
  { value: "guest", label: "Guest" },
  { value: "press", label: "Press" },
  { value: "sponsor", label: "Sponsor" },
  { value: "exhibitor", label: "Exhibitor" },
  { value: "staff", label: "Staff" },
];

export const STATUS_OPTIONS: { value: ParticipantStatus; label: string }[] = [
  { value: "registered", label: "Registered" },
  { value: "checked_in", label: "Checked in" },
  { value: "pending", label: "Pending approval" },
  { value: "waitlisted", label: "Waitlisted" },
  { value: "invited", label: "Invited" },
  { value: "cancelled", label: "Cancelled" },
  { value: "declined", label: "Declined" },
  { value: "no_show", label: "No-show" },
];

export const SOURCE_LABELS: Record<string, string> = {
  form: "Registration form",
  ticket: "Ticket purchase",
  manual: "Added manually",
  invite: "Invitation",
  import: "Import",
  whatsapp: "WhatsApp RSVP",
};

export const REGISTRATION_MODE_OPTIONS: {
  value: RegistrationMode;
  label: string;
  description: string;
}[] = [
  {
    value: "open",
    label: "Open",
    description: "Anyone with the link can register.",
  },
  {
    value: "approval",
    label: "Approval required",
    description: "Registrations wait for you to approve or decline them.",
  },
  {
    value: "invite_only",
    label: "Invite only",
    description: "Only people you invite can register.",
  },
];

export function roleLabel(role: string): string {
  return ROLE_OPTIONS.find((r) => r.value === role)?.label ?? role;
}

export function statusLabel(status: string): string {
  return STATUS_OPTIONS.find((s) => s.value === status)?.label ?? status;
}

/** Tailwind classes for a status pill. */
export function statusTone(status: string): string {
  switch (status) {
    case "checked_in":
      return "bg-emerald-50 text-emerald-700 ring-emerald-200";
    case "registered":
      return "bg-blue-50 text-blue-700 ring-blue-200";
    case "pending":
      return "bg-amber-50 text-amber-700 ring-amber-200";
    case "waitlisted":
      return "bg-violet-50 text-violet-700 ring-violet-200";
    case "invited":
      return "bg-sky-50 text-sky-700 ring-sky-200";
    case "cancelled":
    case "declined":
    case "no_show":
      return "bg-gray-100 text-gray-600 ring-gray-200";
    default:
      return "bg-gray-100 text-gray-700 ring-gray-200";
  }
}

const base = (workspaceId: string, eventId: string) =>
  `/v1/${workspaceId}/events/${eventId}`;

export function getHostingSettings(workspaceId: string, eventId: string): Promise<HostingSettings> {
  return apiClient.get(`${base(workspaceId, eventId)}/hosting/settings/`);
}

export function updateHostingSettings(
  workspaceId: string,
  eventId: string,
  patch: Partial<Omit<HostingSettings, "updated_at">>,
): Promise<HostingSettings> {
  return apiClient.patch(`${base(workspaceId, eventId)}/hosting/settings/`, patch);
}

export function regenerateCheckinCode(workspaceId: string, eventId: string): Promise<HostingSettings> {
  return apiClient.post(`${base(workspaceId, eventId)}/hosting/checkin-code/`, {});
}

export type CheckInSummary = {
  id: string;
  display_name: string;
  email: string;
  company: string;
  role: ParticipantRole;
  status: ParticipantStatus;
  ticket_type_name: string;
  checked_in_at: string | null;
  job_title: string;
  role_label: string;
  status_label: string;
  pass_code: string;
};

export type CheckInResponse = {
  result: "checked_in" | "already_checked_in" | "refused" | "unknown";
  detail?: string;
  participant?: CheckInSummary;
};

/** Check someone in from the dashboard by scanned code or by participant. Never throws on a refusal. */
export async function checkInParticipant(
  workspaceId: string,
  eventId: string,
  target: { code: string } | { participant_id: string },
): Promise<CheckInResponse> {
  try {
    return await apiClient.post(`${base(workspaceId, eventId)}/check-in/`, { ...target, channel: "dashboard" });
  } catch (err: unknown) {
    // apiClient puts the response body on `details` (404 unknown, 409 refused).
    const data = (err as { details?: CheckInResponse })?.details;
    if (data?.result) return data;
    throw err;
  }
}

export type ScanResult = "checked_in" | "already_checked_in" | "refused" | "unknown" | "undone";
export type ScanChannel = "mobile_app" | "door_staff" | "dashboard";

export type CheckInBreakdownRow = {
  key: string;
  label: string;
  expected: number;
  checked_in: number;
};

export type CheckInScan = {
  id: string;
  result: ScanResult;
  channel: ScanChannel;
  detail: string;
  code: string;
  created_at: string;
  scanned_by: string | null;
  participant: {
    id: string;
    display_name: string;
    company: string;
    role: string;
    status: ParticipantStatus;
  } | null;
};

export type CheckInAnalytics = {
  timezone: string;
  summary: {
    expected: number;
    checked_in: number;
    not_arrived: number;
    checkin_rate: number;
    first_check_in_at: string | null;
    last_check_in_at: string | null;
    peak: { start: string; count: number; bucket_minutes: number } | null;
  };
  scans: Record<"total" | ScanResult, number>;
  timeline: {
    bucket_minutes: number | null;
    points: { start: string; count: number; cumulative: number }[];
  };
  by_role: CheckInBreakdownRow[];
  by_ticket_type: CheckInBreakdownRow[];
  by_channel: { key: string; label: string; count: number }[];
  by_scanner: { key: string; name: string; count: number }[];
  top_companies: { name: string; count: number }[];
  recent_scans: CheckInScan[];
};

export function getCheckInAnalytics(workspaceId: string, eventId: string): Promise<CheckInAnalytics> {
  return apiClient.get(`${base(workspaceId, eventId)}/hosting/checkin-analytics/`);
}

export function getHostingStats(workspaceId: string, eventId: string): Promise<HostingStats> {
  return apiClient.get(`${base(workspaceId, eventId)}/hosting/stats/`);
}

export type ParticipantQuery = {
  q?: string;
  role?: string;
  status?: string;
  page?: number;
  page_size?: number;
  ordering?: string;
};

function queryString(params: ParticipantQuery): string {
  const qs = new URLSearchParams();
  Object.entries(params).forEach(([key, value]) => {
    if (value !== undefined && value !== null && value !== "") qs.set(key, String(value));
  });
  const s = qs.toString();
  return s ? `?${s}` : "";
}

export function listParticipants(
  workspaceId: string,
  eventId: string,
  params: ParticipantQuery = {},
): Promise<ParticipantPage> {
  return apiClient.get(`${base(workspaceId, eventId)}/participants/${queryString(params)}`);
}

export type NewParticipant = {
  first_name: string;
  last_name?: string;
  email?: string;
  phone?: string;
  company?: string;
  job_title?: string;
  role?: ParticipantRole;
  status?: "registered" | "invited" | "pending";
  notes?: string;
};

export function addParticipant(
  workspaceId: string,
  eventId: string,
  data: NewParticipant,
): Promise<Participant> {
  return apiClient.post(`${base(workspaceId, eventId)}/participants/`, data);
}

export function updateParticipant(
  workspaceId: string,
  eventId: string,
  participantId: string,
  data: Partial<Pick<Participant, "first_name" | "last_name" | "email" | "phone" | "company" | "job_title" | "role" | "notes">>,
): Promise<Participant> {
  return apiClient.patch(`${base(workspaceId, eventId)}/participants/${participantId}/`, data);
}

export function bulkParticipants(
  workspaceId: string,
  eventId: string,
  ids: string[],
  action: BulkAction,
  extra: { role?: ParticipantRole; status?: ParticipantStatus } = {},
): Promise<{ updated: number; skipped: { id: string; reason: string }[] }> {
  return apiClient.post(`${base(workspaceId, eventId)}/participants/bulk/`, {
    ids,
    action,
    ...extra,
  });
}

export async function downloadParticipantsCsv(
  workspaceId: string,
  eventId: string,
  params: ParticipantQuery = {},
): Promise<void> {
  const blob: Blob = await apiClient.getBlob(
    `${base(workspaceId, eventId)}/participants/export/${queryString(params)}`,
  );
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = `attendees-${eventId}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}
