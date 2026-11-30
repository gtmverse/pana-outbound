/** Demo / meeting status labels and pills (DemoBooking.status). */

export const DEMO_MEETING_STATUSES = [
  { value: "scheduled", label: "Scheduled" },
  { value: "completed", label: "Attended" },
  { value: "cancelled", label: "Cancelled" },
  { value: "no-show", label: "No-show" },
  { value: "rescheduled", label: "Rescheduled" },
] as const;

export type DemoMeetingStatus = (typeof DEMO_MEETING_STATUSES)[number]["value"];

const STATUS_ALIASES: Record<string, string> = {
  attended: "completed",
  demo_booked: "scheduled",
  no_show: "no-show",
  noshow: "no-show",
};

export function normalizeDemoMeetingStatus(
  status: string | null | undefined,
): string {
  const key = (status || "").trim().toLowerCase();
  if (!key) return "scheduled";
  return STATUS_ALIASES[key] || key;
}

export const DEMO_MEETING_STATUS_LABELS: Record<string, string> = {
  ...Object.fromEntries(DEMO_MEETING_STATUSES.map((s) => [s.value, s.label])),
  demo_booked: "Scheduled",
};

export const DEMO_MEETING_STATUS_FILTER_OPTIONS = [
  { value: "all", label: "All statuses" },
  ...DEMO_MEETING_STATUSES.map((s) => ({ value: s.value, label: s.label })),
];

const PILL_STYLES: Record<string, string> = {
  scheduled:
    "inline-flex items-center rounded-md border border-blue-200 bg-blue-50 px-2 py-0.5 text-xs font-medium text-blue-700",
  completed:
    "inline-flex items-center rounded-md border border-emerald-200 bg-emerald-50 px-2 py-0.5 text-xs font-medium text-emerald-700",
  cancelled:
    "inline-flex items-center rounded-md border border-gray-200 bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-600",
  "no-show":
    "inline-flex items-center rounded-md border border-red-200 bg-red-50 px-2 py-0.5 text-xs font-medium text-red-700",
  rescheduled:
    "inline-flex items-center rounded-md border border-amber-200 bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800",
};

export function demoMeetingStatusLabel(
  status: string | null | undefined,
): string {
  const key = normalizeDemoMeetingStatus(status);
  return DEMO_MEETING_STATUS_LABELS[key] || key.replace(/_/g, " ");
}

export function demoMeetingStatusPillClass(
  status: string | null | undefined,
): string {
  const key = normalizeDemoMeetingStatus(status);
  return (
    PILL_STYLES[key] ||
    "inline-flex items-center rounded-md border border-gray-200 bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700"
  );
}
