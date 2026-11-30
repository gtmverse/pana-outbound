import apiClient from "@/lib/apiClient";

/** Workspace-wide summary (no list filters). */
export async function getDemoBookingsSummary(workspaceId) {
  const params = new URLSearchParams();
  params.set("workspace_id", workspaceId);
  params.set("page", "1");
  params.set("page_size", "1");
  const data = await apiClient.get(`/v1/demo-bookings/?${params.toString()}`);
  return data?.summary || null;
}

/** All demo bookings for charts (paginated merge). */
export async function getAllDemoBookings(workspaceId) {
  const page_size = 100;
  const params = new URLSearchParams();
  params.set("workspace_id", workspaceId);
  params.set("page", "1");
  params.set("page_size", String(page_size));
  params.set("ordering", "-start_time");

  const first = await apiClient.get(`/v1/demo-bookings/?${params.toString()}`);
  if (!first?.results) return [];
  const merged = [...first.results];
  const total = typeof first.count === "number" ? first.count : merged.length;
  let page = 2;
  while (merged.length < total) {
    params.set("page", String(page));
    const next = await apiClient.get(`/v1/demo-bookings/?${params.toString()}`);
    const batch = Array.isArray(next?.results) ? next.results : [];
    merged.push(...batch);
    if (batch.length < page_size) break;
    page += 1;
    if (page > 500) break;
  }
  return merged;
}

function demoBookingParams(workspaceId) {
  return workspaceId ? { workspace_id: workspaceId } : undefined;
}

export async function getDemoBooking(bookingId, workspaceId) {
  return apiClient.get(`/v1/demo-bookings/${bookingId}/`, {
    params: demoBookingParams(workspaceId),
  });
}

export async function updateDemoBooking(bookingId, payload, workspaceId) {
  const body = workspaceId
    ? { ...payload, workspace_id: workspaceId }
    : payload;
  return apiClient.put(`/v1/demo-bookings/${bookingId}/update/`, body);
}

/** Surface non-fatal Google/Calendly/HubSpot sync issues from update/delete APIs. */
export function toastExternalSyncWarnings(toast, response) {
  const warnings = response?.external_sync_warnings;
  if (!Array.isArray(warnings) || warnings.length === 0) return;
  toast(
    `Saved locally, but external sync had issues: ${warnings.join("; ")}`,
    { duration: 10000 },
  );
}

export async function deleteDemoBooking(bookingId, workspaceId) {
  return apiClient.delete(`/v1/demo-bookings/${bookingId}/delete/`, {
    params: demoBookingParams(workspaceId),
  });
}

export async function bulkDeleteDemoBookings(bookingIds, workspaceId) {
  const results = await Promise.allSettled(
    bookingIds.map((id) => deleteDemoBooking(id, workspaceId)),
  );
  const failed = results.filter((r) => r.status === "rejected").length;
  return { deleted: bookingIds.length - failed, failed };
}

/** Lead activity entries related to this demo booking. */
export async function getDemoBookingActivityLog(workspaceId, booking) {
  const items = [];

  const push = (entry) => {
    if (entry?.created_at) items.push(entry);
  };

  if (booking?.created_at) {
    push({
      id: `${booking.id}-created`,
      action: "demo_booking_created",
      created_at: booking.created_at,
      created_by: booking.lead_name || "System",
      details: `Demo scheduled${booking.event_name ? `: ${booking.event_name}` : ""}`,
      changes: {},
    });
  }

  if (
    booking?.updated_at &&
    booking.updated_at !== booking.created_at
  ) {
    push({
      id: `${booking.id}-updated`,
      action: "demo_booking_updated",
      created_at: booking.updated_at,
      created_by: null,
      details: "Demo booking updated",
      changes: {},
    });
  }

  if (booking?.converted_to_lead || booking?.lead_id) {
    push({
      id: `${booking.id}-converted`,
      action: "demo_booking_converted",
      created_at: booking.updated_at || booking.created_at,
      created_by: null,
      details: "Converted to lead",
      changes: { lead_id: { old: null, new: booking.lead_id } },
    });
  }

  if (workspaceId && booking?.lead_id) {
    try {
      const leadLog = await apiClient.get(
        `/v1/${workspaceId}/leads/${booking.lead_id}/activity-log/`,
      );
      const rows = Array.isArray(leadLog) ? leadLog : leadLog?.results || [];
      for (const act of rows) {
        const action = String(act.action || "");
        const details = String(act.details || "");
        const changes = act.changes || {};
        const bookingIdStr = String(booking.id);
        const related =
          action.includes("demo") ||
          details.toLowerCase().includes("demo") ||
          changes?.booking_id?.old === bookingIdStr ||
          changes?.booking_id?.new === bookingIdStr;
        if (related) {
          push({
            id: String(act.id),
            action: act.action,
            created_at: act.created_at,
            created_by: act.created_by,
            created_by_email: act.created_by_email,
            created_by_avatar_url: act.created_by_avatar_url,
            details: act.details,
            changes: act.changes,
          });
        }
      }
    } catch {
      /* lead log optional */
    }
  }

  items.sort(
    (a, b) =>
      new Date(b.created_at).getTime() - new Date(a.created_at).getTime(),
  );

  const seen = new Set();
  return items.filter((item) => {
    if (seen.has(item.id)) return false;
    seen.add(item.id);
    return true;
  });
}
