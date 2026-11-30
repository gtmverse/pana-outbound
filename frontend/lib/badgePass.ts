/**
 * Build attendee-pass data for badges inside the app (badge designer, check-in printing).
 * Mirrors what the backend sends with a real pass (apps/leads/services/attendee_pass.py).
 */
import type { AttendeePassInfo } from "@/lib/attendeePass";
import type { BadgeDesign } from "@/components/badge/badge-design";

type EventLike = Record<string, any> | null | undefined;
type WorkspaceSettingsLike = { logo_url?: string | null; name?: string; workspace_name?: string } | null | undefined;

const HEX = /^#[0-9a-fA-F]{6}$/;

export function badgeEventInfo(event: EventLike, settings?: WorkspaceSettingsLike): NonNullable<AttendeePassInfo["event"]> {
  const accent = String(event?.landing_document?.theme?.accent_hex || "");
  return {
    id: event?.id ? String(event.id) : undefined,
    name: event?.name || "Your event",
    start_date: event?.start_date || null,
    end_date: event?.end_date || null,
    venue_name: event?.venue_name || "",
    city: event?.city || "",
    cover_image: event?.cover_image ? String(event.cover_image) : "",
    logo_url: settings?.logo_url || null,
    organizer_name: settings?.name || settings?.workspace_name || "",
    accent_hex: HEX.test(accent) ? accent : undefined,
    badge_design: (event?.badge_design || {}) as BadgeDesign,
  };
}

export const SAMPLE_PASS_CODE = "B26X7K2Q";

export function sampleBadgePass(
  eventInfo: AttendeePassInfo["event"],
  role = "attendee",
  roleText = "Attendee",
): AttendeePassInfo {
  return {
    badge_slug: SAMPLE_PASS_CODE,
    badge_url: "",
    qr_value: SAMPLE_PASS_CODE,
    attendee_name: "Alex Rivera",
    attendee: { company: "Northwind Labs", job_title: "Head of Growth", role, role_label: roleText },
    event: eventInfo,
  };
}

type ParticipantLike = {
  id: string;
  display_name: string;
  company?: string;
  job_title?: string;
  role?: string;
  pass_code?: string;
  ticket_code?: string;
};

export function participantBadgePass(
  eventInfo: AttendeePassInfo["event"],
  p: ParticipantLike,
  roleText: string,
): AttendeePassInfo {
  const code = String(p.pass_code || p.ticket_code || "").trim();
  return {
    // No pass code → the printed badge simply has no QR (never a made-up one).
    badge_slug: code,
    badge_url: "",
    qr_value: code,
    attendee_name: p.display_name,
    attendee: { company: p.company || "", job_title: p.job_title || "", role: p.role || "attendee", role_label: roleText },
    event: eventInfo,
  };
}
