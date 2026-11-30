import { workspacePath } from "./workspacePath";

interface NotificationPayload {
  category?: string;
  verb?: string;
  target_type?: string;
  target_url?: string;
  target_id?: string;
  event_id?: string;
  resource_id?: string;
  object_id?: string;
  data?: Record<string, any>;
  payload?: Record<string, any>;
}

function normalizeWorkspaceUrl(
  workspaceId: string | null | undefined,
  url: string,
): string {
  if (!workspaceId) {
    return url;
  }

  if (!url.startsWith("/")) {
    url = `/${url}`;
  }

  if (url === "/team" || url === "/workspace/team") {
    return workspacePath(workspaceId, "/settings/team");
  }

  if (url === "/events") {
    return workspacePath(workspaceId, "/events");
  }

  // Already normalized
  if (url.startsWith(`/events/${workspaceId}`)) {
    return url;
  }

  // Add workspaceId to event routes
  if (url.startsWith("/events")) {
    return `/events/${workspaceId}${url.slice("/events".length)}`;
  }

  return workspacePath(workspaceId, url);
}

function extractEventIdFromTargetUrl(url?: string) {
  if (!url) return null;

  const match = url.match(
    /^\/events\/(?:[0-9a-fA-F-]{36}\/)?([0-9a-fA-F-]{36})(?:$|\/|\?|#)/
  );

  return match ? match[1] : null;
}

/** Lead notifications about a follow-up open the lead with its follow-up in view. */
const LEAD_FOLLOW_UP_VERBS = new Set(["follow_up_scheduled", "follow_up_reminder"]);

export function getNotificationTargetPath(
  workspaceId: string | null | undefined,
  notification: NotificationPayload,
): string {
  const category = notification?.category;

  // EVENT
  if (category === "event") {
    const eventId =
      notification.target_id ||
      notification.event_id ||
      notification.data?.event_id ||
      notification.payload?.event_id ||
      extractEventIdFromTargetUrl(notification.target_url);

    if (eventId) {
      return workspacePath(workspaceId, `/${eventId}`);
    }
  }

  // TASK
  if (category === "task") {
    const taskId =
      notification.target_id ||
      notification.resource_id ||
      notification.object_id;

    const eventId =
      notification.event_id ||
      notification.data?.event_id ||
      notification.payload?.event_id ||
      extractEventIdFromTargetUrl(notification.target_url);

    if (eventId) {
      return workspacePath(
        workspaceId,
        `/${eventId}?tab=tasks${taskId ? `&taskId=${taskId}` : ""}`
      );
    }

    return workspacePath(workspaceId, "/dashboard");
  }

  // LEAD
  if (category === "lead") {
    const leadId =
      notification.target_id ||
      notification.resource_id ||
      notification.object_id;

    if (leadId) {
      const query = LEAD_FOLLOW_UP_VERBS.has(String(notification.verb || ""))
        ? "?focus=follow-up"
        : "";
      return workspacePath(workspaceId, `/leads/${leadId}${query}`);
    }
  }

  // EXPENSE
  if (category === "expense") {
    const expenseId =
      notification.target_id ||
      notification.resource_id ||
      notification.object_id;

    if (expenseId) {
      return workspacePath(workspaceId, `/expenses/${expenseId}`);
    }
  }

  // DEMO BOOKING
  if (category === "demo_booking") {
    const demoId =
      notification.target_id ||
      notification.resource_id ||
      notification.object_id;

    if (demoId) {
      return workspacePath(workspaceId, `/demo-bookings`);
    }
  }

  // FALLBACK USING TARGET URL
  if (notification.target_url) {
    return normalizeWorkspaceUrl(
      workspaceId,
      notification.target_url
    );
  }

  // FALLBACK USING TARGET TYPE
  const targetType = notification.target_type;
  const targetId = notification.target_id;

  if (targetType && targetId) {
    switch (targetType) {
      case "event":
        return workspacePath(workspaceId, `/${targetId}`);

      case "lead":
        return workspacePath(workspaceId, `/leads/${targetId}`);

      case "expense":
        return workspacePath(workspaceId, `/expenses/${targetId}`);

      case "demo_booking":
        return workspacePath(workspaceId, `/demo-bookings`);

      default:
        break;
    }
  }

  // ADMIN
  if (category === "admin") {
    return workspacePath(workspaceId, "/settings/team");
  }

  // DEFAULT
  return workspacePath(workspaceId, "/dashboard");
}