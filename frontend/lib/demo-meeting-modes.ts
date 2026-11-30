export const DEMO_MEETING_MODES = [
  { value: "calendly", label: "Calendly" },
  { value: "google_meet", label: "Google Meet" },
  { value: "hubspot", label: "HubSpot" },
  { value: "microsoft_teams", label: "Microsoft Calendar" },
  { value: "chili_piper", label: "Chili Piper" },
  { value: "in_person", label: "In person" },
] as const;

export function normalizeDemoMode(mode?: string): string {
  if (mode === "in_person") return "in_person";
  if (mode === "calendly") return "calendly";
  if (mode === "hubspot") return "hubspot";
  if (mode === "chili_piper" || mode === "chilipiper") return "chili_piper";
  if (mode === "virtual" || mode === "google_meet") return "google_meet";
  if (mode === "microsoft_teams" || mode === "teams") return "microsoft_teams";
  return "google_meet";
}

export function getDemoModeLabel(mode?: string): string {
  if (mode === "calendly") return "Calendly";
  if (mode === "google_meet" || mode === "virtual") return "Google Meet";
  if (mode === "hubspot") return "HubSpot";
  if (mode === "microsoft_teams" || mode === "teams") return "Microsoft Calendar";
  if (mode === "chili_piper" || mode === "chilipiper") return "Chili Piper";
  if (mode === "in_person") return "In person";
  return mode || "-";
}

export function demoModeNeedsMeetingLink(mode: string): boolean {
  return mode !== "in_person" && mode !== "hubspot";
}
