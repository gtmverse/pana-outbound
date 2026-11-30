import apiClient from "@/lib/apiClient";

export type FollowUpStatus =
  | "todo"
  | "in_progress"
  | "completed"
  | "blocked"
  | "cancelled";

export type FollowUpBucket = "all" | "due_now" | "this_week" | "upcoming" | "completed";

export type IndividualFollowUp = {
  id: string;
  contact_id: string;
  contact_name: string;
  job_title: string;
  company: string;
  event_name: string;
  email: string;
  tags: string[];
  next_follow_up_at: string;
  status: FollowUpStatus;
  notes: string;
  next_action?: string;
  detailed_next_action?: string;
  follow_up_reminder?: string;
  preferred_contact_method?: string;
  completed_at: string | null;
  created_at: string;
  updated_at: string;
};

export type FollowUpCalendarDay = {
  date: string;
  due_now: number;
  this_week: number;
  upcoming: number;
  completed: number;
};

export type IndividualFollowUpSummary = {
  due_now: number;
  this_week: number;
  upcoming: number;
  completed: number;
  meetings_booked: number;
  all: number;
  events: string[];
  tags: string[];
  calendar: FollowUpCalendarDay[];
  month: string;
  insights: {
    follow_up_rate: number;
    meetings_booked: number;
    opportunities: number;
  };
};

export type IndividualFollowUpInput = {
  contact_id: string;
  next_follow_up_at: string;
  status: FollowUpStatus;
  notes: string;
};

export const FOLLOW_UP_STATUSES: { value: FollowUpStatus; label: string }[] = [
  { value: "todo", label: "To-do" },
  { value: "in_progress", label: "In-progress" },
  { value: "completed", label: "Completed" },
  { value: "blocked", label: "Blocked" },
  { value: "cancelled", label: "Cancelled" },
];

export function browserTimeZone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

function base(workspaceId: string) {
  return `/v1/users/workspaces/${workspaceId}/follow-ups`;
}

export async function listIndividualFollowUps(
  workspaceId: string,
  params: {
    q?: string;
    bucket?: FollowUpBucket;
    status?: string;
    event?: string;
    tag?: string;
    page?: number;
    page_size?: number;
    timezone?: string;
  },
) {
  return apiClient.get(base(workspaceId) + "/", {
    params: { timezone: browserTimeZone(), ...params },
  }) as Promise<{
    results: IndividualFollowUp[];
    count: number;
    page: number;
    page_size: number;
  }>;
}

export async function getIndividualFollowUpSummary(workspaceId: string, month?: string) {
  return apiClient.get(base(workspaceId) + "/summary/", {
    params: { timezone: browserTimeZone(), month },
  }) as Promise<IndividualFollowUpSummary>;
}

export async function createIndividualFollowUp(workspaceId: string, body: IndividualFollowUpInput) {
  return apiClient.post(base(workspaceId) + "/", body) as Promise<IndividualFollowUp>;
}

export async function updateIndividualFollowUp(
  workspaceId: string,
  followUpId: string,
  body: Partial<IndividualFollowUpInput>,
) {
  return apiClient.patch(`${base(workspaceId)}/${followUpId}/`, body) as Promise<IndividualFollowUp>;
}

export async function deleteIndividualFollowUp(workspaceId: string, followUpId: string) {
  return apiClient.delete(`${base(workspaceId)}/${followUpId}/`);
}
