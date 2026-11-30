export type AttendeePassInfo = {
  badge_slug: string;
  event_id?: string;
  badge_url: string;
  /** What the QR encodes: the bare pass code. */
  qr_value?: string;
  attendee_name?: string;
  attendee?: {
    company?: string;
    job_title?: string;
    role?: string;
    role_label?: string;
  };
  checked_in?: boolean;
  event?: {
    id?: string;
    name?: string;
    start_date?: string | null;
    end_date?: string | null;
    start_time?: string | null;
    venue_name?: string;
    city?: string;
    logo_url?: string | null;
    cover_image?: string;
    organizer_name?: string;
    accent_hex?: string;
    /** Organiser badge design (see components/badge/badge-design.ts). */
    badge_design?: import("@/components/badge/badge-design").BadgeDesign;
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
