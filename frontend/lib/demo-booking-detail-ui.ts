export const DEMO_BOOKING_HEADER_BTN =
  "h-8 gap-1.5 rounded-lg px-3 text-xs font-medium shadow-none";

export const DEMO_BOOKING_HEADER_BTN_OUTLINE = `${DEMO_BOOKING_HEADER_BTN} border-[#e5e7eb] text-gray-700 hover:bg-gray-50`;

export const DEMO_BOOKING_HEADER_BTN_ICON =
  "h-8 w-8 shrink-0 rounded-lg border border-[#e5e7eb] text-gray-500 shadow-none hover:bg-gray-50 hover:text-gray-900";

export const DEMO_BOOKING_HEADER_ICON = "h-3.5 w-3.5";

export const DEMO_BOOKING_DETAIL_SECTION =
  "rounded-xl border border-[#e5e7eb] bg-white overflow-hidden";

export type DemoBookingDetailTabId = "overview" | "activity";

export function demoBookingDetailTabLabel(tab: DemoBookingDetailTabId): string {
  if (tab === "activity") return "Activity";
  return "Overview";
}

/** Linked workspace Event name. Never fall back to session title (`event_name`). */
export function demoBookingLinkedEventName(booking: {
  workspace_event?: { name?: string | null } | null;
} | null | undefined): string {
  return booking?.workspace_event?.name?.trim() || "";
}
