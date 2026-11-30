export type AttendeePassInfo = {
  badge_slug: string;
  event_id?: string;
  badge_url: string;
  attendee_name?: string;
  checked_in?: boolean;
  event?: {
    id?: string;
    name?: string;
    start_date?: string | null;
    end_date?: string | null;
    venue_name?: string;
    city?: string;
  };
};

export function attendeePassFromSubmitResponse(
  body: Record<string, unknown> | null | undefined,
): AttendeePassInfo | null {
  if ((body?.registration_status as string) === "awaiting_payment") {
    return null;
  }
  const pass = body?.attendee_pass;
  if (!pass || typeof pass !== "object") return null;
  const row = pass as AttendeePassInfo;
  if (!row.badge_url) return null;
  return row;
}
