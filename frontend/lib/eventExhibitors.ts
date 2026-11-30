/**
 * Exhibitors and sponsors at owned events (organiser side).
 */

import apiClient from "@/lib/apiClient";

export type ExhibitorTier = "platinum" | "gold" | "silver" | "bronze" | "partner" | "exhibitor";

export type Exhibitor = {
  id: string;
  company_name: string;
  tier: ExhibitorTier;
  booth_number: string;
  description: string;
  logo_url: string;
  website: string;
  contact_email: string;
  lead_capture_enabled: boolean;
  internal_notes: string;
  booth_code: string;
  portal_url: string;
  lead_count: number;
  team_count: number;
  invited_count: number;
  created_at: string;
  updated_at: string;
};

export type ExhibitorMember = {
  id: string;
  email: string;
  name: string;
  role: "admin" | "staff";
  status: "invited" | "active";
  invited_at: string | null;
  accepted_at: string | null;
  invite_url?: string;
};

export type ExhibitorLead = {
  id: string;
  display_name: string;
  first_name: string;
  last_name: string;
  email: string;
  phone: string;
  company: string;
  job_title: string;
  source: "scan" | "manual";
  rating: "" | "hot" | "warm" | "cold";
  status: "new" | "contacted" | "qualified" | "won" | "lost";
  notes: string;
  captured_by_name: string;
  created_at: string;
};

export type ExhibitorInput = Partial<
  Pick<
    Exhibitor,
    | "company_name"
    | "tier"
    | "booth_number"
    | "description"
    | "logo_url"
    | "website"
    | "contact_email"
    | "lead_capture_enabled"
    | "internal_notes"
  >
>;

export const TIER_OPTIONS: { value: ExhibitorTier; label: string }[] = [
  { value: "platinum", label: "Platinum" },
  { value: "gold", label: "Gold" },
  { value: "silver", label: "Silver" },
  { value: "bronze", label: "Bronze" },
  { value: "partner", label: "Partner" },
  { value: "exhibitor", label: "Exhibitor" },
];

export function tierLabel(tier: string): string {
  return TIER_OPTIONS.find((t) => t.value === tier)?.label ?? tier;
}

export function tierTone(tier: string): string {
  switch (tier) {
    case "platinum":
      return "bg-slate-900 text-white ring-slate-900";
    case "gold":
      return "bg-amber-50 text-amber-800 ring-amber-200";
    case "silver":
      return "bg-gray-100 text-gray-700 ring-gray-300";
    case "bronze":
      return "bg-orange-50 text-orange-800 ring-orange-200";
    case "partner":
      return "bg-sky-50 text-sky-700 ring-sky-200";
    default:
      return "bg-gray-50 text-gray-600 ring-gray-200";
  }
}

export const RATING_LABELS: Record<string, string> = { hot: "Hot", warm: "Warm", cold: "Cold" };
export const LEAD_STATUS_LABELS: Record<string, string> = {
  new: "New",
  contacted: "Contacted",
  qualified: "Qualified",
  won: "Won",
  lost: "Lost",
};

const base = (workspaceId: string, eventId: string) => `/v1/${workspaceId}/events/${eventId}/exhibitors`;

export function listExhibitors(workspaceId: string, eventId: string): Promise<Exhibitor[]> {
  return apiClient.get(`${base(workspaceId, eventId)}/`);
}

export function createExhibitor(workspaceId: string, eventId: string, data: ExhibitorInput): Promise<Exhibitor> {
  return apiClient.post(`${base(workspaceId, eventId)}/`, data);
}

export function updateExhibitor(
  workspaceId: string,
  eventId: string,
  exhibitorId: string,
  data: ExhibitorInput,
): Promise<Exhibitor> {
  return apiClient.patch(`${base(workspaceId, eventId)}/${exhibitorId}/`, data);
}

export function deleteExhibitor(workspaceId: string, eventId: string, exhibitorId: string): Promise<null> {
  return apiClient.delete(`${base(workspaceId, eventId)}/${exhibitorId}/`);
}

export function listExhibitorTeam(
  workspaceId: string,
  eventId: string,
  exhibitorId: string,
): Promise<ExhibitorMember[]> {
  return apiClient.get(`${base(workspaceId, eventId)}/${exhibitorId}/team/`);
}

export function inviteExhibitorMember(
  workspaceId: string,
  eventId: string,
  exhibitorId: string,
  data: { email: string; name?: string; role: "admin" | "staff" },
): Promise<ExhibitorMember> {
  return apiClient.post(`${base(workspaceId, eventId)}/${exhibitorId}/team/`, data);
}

export function resendExhibitorInvite(
  workspaceId: string,
  eventId: string,
  exhibitorId: string,
  memberId: string,
): Promise<ExhibitorMember> {
  return apiClient.post(`${base(workspaceId, eventId)}/${exhibitorId}/team/${memberId}/resend/`, {});
}

export function updateExhibitorMemberRole(
  workspaceId: string,
  eventId: string,
  exhibitorId: string,
  memberId: string,
  role: "admin" | "staff",
): Promise<ExhibitorMember> {
  return apiClient.patch(`${base(workspaceId, eventId)}/${exhibitorId}/team/${memberId}/`, { role });
}

export function removeExhibitorMember(
  workspaceId: string,
  eventId: string,
  exhibitorId: string,
  memberId: string,
): Promise<null> {
  return apiClient.delete(`${base(workspaceId, eventId)}/${exhibitorId}/team/${memberId}/`);
}

export function listExhibitorLeads(
  workspaceId: string,
  eventId: string,
  exhibitorId: string,
): Promise<ExhibitorLead[]> {
  return apiClient.get(`${base(workspaceId, eventId)}/${exhibitorId}/leads/`);
}
