import apiClient from "./apiClient";

const base = (workspaceId, eventId) =>
  `/v1/${workspaceId}/events/${eventId}`;

export async function getEventAgenda(workspaceId, eventId) {
  return apiClient.fetch(`${base(workspaceId, eventId)}/agenda/`);
}

export async function createEventSpeaker(workspaceId, eventId, payload) {
  return apiClient.fetch(`${base(workspaceId, eventId)}/speakers/`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateEventSpeaker(
  workspaceId,
  eventId,
  speakerId,
  payload,
) {
  return apiClient.fetch(
    `${base(workspaceId, eventId)}/speakers/${speakerId}/`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteEventSpeaker(workspaceId, eventId, speakerId) {
  return apiClient.fetch(
    `${base(workspaceId, eventId)}/speakers/${speakerId}/`,
    { method: "DELETE" },
  );
}

export async function createAgendaDay(workspaceId, eventId, payload) {
  return apiClient.fetch(`${base(workspaceId, eventId)}/agenda/days/`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAgendaDay(workspaceId, eventId, dayId, payload) {
  return apiClient.fetch(
    `${base(workspaceId, eventId)}/agenda/days/${dayId}/`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteAgendaDay(workspaceId, eventId, dayId) {
  return apiClient.fetch(
    `${base(workspaceId, eventId)}/agenda/days/${dayId}/`,
    { method: "DELETE" },
  );
}

export async function createAgendaSession(workspaceId, eventId, payload) {
  return apiClient.fetch(`${base(workspaceId, eventId)}/agenda/sessions/`, {
    method: "POST",
    body: JSON.stringify(payload),
  });
}

export async function updateAgendaSession(
  workspaceId,
  eventId,
  sessionId,
  payload,
) {
  return apiClient.fetch(
    `${base(workspaceId, eventId)}/agenda/sessions/${sessionId}/`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export async function deleteAgendaSession(workspaceId, eventId, sessionId) {
  return apiClient.fetch(
    `${base(workspaceId, eventId)}/agenda/sessions/${sessionId}/`,
    { method: "DELETE" },
  );
}

export async function assignSessionSpeaker(
  workspaceId,
  eventId,
  sessionId,
  payload,
) {
  return apiClient.fetch(
    `${base(workspaceId, eventId)}/agenda/sessions/${sessionId}/speakers/`,
    {
      method: "POST",
      body: JSON.stringify(payload),
    },
  );
}

export async function updateSessionSpeaker(
  workspaceId,
  eventId,
  sessionId,
  assignmentId,
  payload,
) {
  return apiClient.fetch(
    `${base(workspaceId, eventId)}/agenda/sessions/${sessionId}/speakers/${assignmentId}/`,
    {
      method: "PATCH",
      body: JSON.stringify(payload),
    },
  );
}

export async function removeSessionSpeaker(
  workspaceId,
  eventId,
  sessionId,
  assignmentId,
) {
  return apiClient.fetch(
    `${base(workspaceId, eventId)}/agenda/sessions/${sessionId}/speakers/${assignmentId}/`,
    { method: "DELETE" },
  );
}
