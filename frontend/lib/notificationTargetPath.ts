import { workspacePath } from "./workspacePath";

interface NotificationPayload {
  category?: string;
  verb?: string;
  target_type?: string;
  target_url?: string;
  target_id?: string;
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

  // Already normalized
  if (url.startsWith(`/w/${workspaceId}`)) {
    return url;
  }

  return workspacePath(workspaceId, url);
}

/** Lead notifications about a follow-up open the lead with its follow-up in view. */
const LEAD_FOLLOW_UP_VERBS = new Set(["follow_up_scheduled", "follow_up_reminder"]);

export function getNotificationTargetPath(
  workspaceId: string | null | undefined,
  notification: NotificationPayload,
): string {
  const category = notification?.category;

  // TASK
  if (category === "task") {
    return workspacePath(workspaceId, "/home");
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
      case "lead":
        return workspacePath(workspaceId, `/leads/${targetId}`);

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
  return workspacePath(workspaceId, "/home");
}