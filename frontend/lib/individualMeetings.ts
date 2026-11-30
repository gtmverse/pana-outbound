import apiClient from "@/lib/apiClient";

export type IndividualMeeting = {
  id: string;
  title: string;
  start: string;
  end: string;
  description: string;
  location: string;
  attendees: string[];
  html_link: string;
  meet_link: string;
  status?: string;
};

export type IndividualMeetingSummary = {
  connected: boolean;
  today: number;
  upcoming: number;
  this_month: number;
};

export type IndividualMeetingInput = {
  title: string;
  start: string;
  end: string;
  description: string;
  location: string;
  attendees: string[];
  add_meet_link: boolean;
  timezone: string;
};

function base(workspaceId: string) {
  return `/v1/users/workspaces/${workspaceId}/meetings`;
}

function browserTimezone() {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "UTC";
  } catch {
    return "UTC";
  }
}

export async function listIndividualMeetings(workspaceId: string) {
  return apiClient.get(base(workspaceId) + "/", {
    params: { timezone: browserTimezone() },
  }) as Promise<{ connected: boolean; results: IndividualMeeting[] }>;
}

export async function getIndividualMeetingSummary(workspaceId: string) {
  return apiClient.get(base(workspaceId) + "/summary/", {
    params: { timezone: browserTimezone() },
  }) as Promise<IndividualMeetingSummary>;
}

export async function createIndividualMeeting(
  workspaceId: string,
  body: Omit<IndividualMeetingInput, "timezone">,
) {
  return apiClient.post(base(workspaceId) + "/", {
    ...body,
    timezone: browserTimezone(),
  }) as Promise<IndividualMeeting>;
}

export async function updateIndividualMeeting(
  workspaceId: string,
  eventId: string,
  body: Omit<IndividualMeetingInput, "timezone">,
) {
  return apiClient.patch(`${base(workspaceId)}/${encodeURIComponent(eventId)}/`, {
    ...body,
    timezone: browserTimezone(),
  }) as Promise<IndividualMeeting>;
}

export async function deleteIndividualMeeting(workspaceId: string, eventId: string) {
  return apiClient.delete(`${base(workspaceId)}/${encodeURIComponent(eventId)}/`);
}
