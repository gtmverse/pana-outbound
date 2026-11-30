/** Extract event id + pass code from a scanned attendee pass QR. */
export type BadgeScanPayload = {
  eventId: string;
  leadSlug: string;
};

// Pass codes are short and URL-safe (e.g. OM9S3MQY); ticket codes are up to 32 chars.
const BARE_CODE = /^[A-Za-z0-9_-]{4,40}$/;

/**
 * New passes encode only the pass code; older passes encode the full
 * /badge/{eventId}/{code} link. A bare code belongs to the event being
 * scanned, so `scanningEventId` is required to accept one.
 */
export function parseBadgeSlug(text: string, scanningEventId?: string): BadgeScanPayload | null {
  const trimmed = (text || "").trim();
  if (!trimmed) return null;
  try {
    const url = new URL(trimmed);
    const parts = url.pathname.split("/").filter(Boolean);
    if (parts[0] === "badge" && parts[1] && parts[2]) {
      return { eventId: parts[1], leadSlug: parts[2] };
    }
    // Attendee portal links (/my/{ticketCode}) carry no event id; the
    // scanner resolves the ticket code within the event being scanned.
    if (parts[0] === "my" && parts[1] && !parts[2] && scanningEventId && BARE_CODE.test(parts[1])) {
      return { eventId: scanningEventId, leadSlug: parts[1] };
    }
    return null;
  } catch {
    if (scanningEventId && BARE_CODE.test(trimmed)) {
      return { eventId: scanningEventId, leadSlug: trimmed };
    }
    return null;
  }
}
