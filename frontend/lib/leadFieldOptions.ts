export const COMPANY_SIZE_OPTIONS = [
  { value: "startup", label: "Startup (1-10 employees)" },
  { value: "smb", label: "SMB (11-50 employees)" },
  { value: "mid_market", label: "Mid-Market (51-500 employees)" },
  { value: "enterprise", label: "Enterprise (500+ employees)" },
] as const;

export const REVENUE_OPTIONS = [
  { value: "under_1m", label: "Under $1M" },
  { value: "1m_10m", label: "$1M - $10M" },
  { value: "10m_50m", label: "$10M - $50M" },
  { value: "50m_plus", label: "$50M+" },
] as const;

export const INTEREST_LEVEL_OPTIONS = [
  { value: "hot", label: "Hot", emoji: "🔥" },
  { value: "warm", label: "Warm", emoji: "🌤️" },
  { value: "cold", label: "Cold", emoji: "🧊" },
] as const;

export const INTERESTED_IN_OPTIONS = [
  { value: "product_demo", label: "Product Demo" },
  { value: "pricing", label: "Pricing" },
  { value: "partnership", label: "Partnership" },
  { value: "hiring", label: "Hiring" },
  { value: "integration", label: "Integration" },
  { value: "more_product_details", label: "More Product Details" },
  { value: "investment", label: "Investment" },
  { value: "other", label: "Other" },
] as const;

export const DECISION_ROLE_OPTIONS = [
  { value: "decision_maker", label: "Decision Maker" },
  { value: "influencer", label: "Influencer" },
  { value: "evaluator", label: "Evaluator" },
  { value: "end_user", label: "End User" },
] as const;

export const PURCHASE_TIMELINE_OPTIONS = [
  { value: "immediate", label: "Immediately" },
  { value: "0_30_days", label: "30 Days" },
  { value: "1_3_months", label: "3 Months" },
  { value: "3_6_months", label: "6 Months" },
  { value: "future", label: "Future" },
  { value: "unknown", label: "Unknown" },
] as const;

export const DEAL_BUDGET_OPTIONS = [
  { value: "under_5k", label: "<$5k" },
  { value: "5k_20k", label: "5–20k" },
  { value: "20k_50k", label: "20–50k" },
  { value: "50k_100k", label: "50–100k" },
  { value: "100k_plus", label: "100k+" },
  { value: "unknown", label: "Unknown" },
] as const;

export const MEETING_INTENT_OPTIONS = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
  { value: "unknown", label: "Unknown" },
] as const;

export const CUSTOMER_TYPE_OPTIONS = [
  { value: "prospect", label: "Prospect" },
  { value: "customer", label: "Customer" },
  { value: "partner", label: "Partner" },
  { value: "champion", label: "Champion" },
  { value: "unknown", label: "Unknown" },
] as const;

export const NEXT_ACTION_OPTIONS = [
  { value: "email", label: "Email" },
  { value: "call", label: "Call" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "schedule_demo", label: "Schedule Demo" },
  { value: "meeting", label: "Meeting" },
  { value: "proposal", label: "Proposal" },
  { value: "no_action", label: "No Action" },
] as const;

export const PREFERRED_CONTACT_METHOD_OPTIONS = [
  { value: "email", label: "Email" },
  { value: "phone", label: "Phone" },
  { value: "whatsapp", label: "WhatsApp" },
  { value: "linkedin", label: "LinkedIn" },
] as const;

export const FOLLOW_UP_REMINDER_OPTIONS = [
  { value: "1_day_before", label: "1 day before" },
  { value: "1_hour_before", label: "1 hour before" },
  { value: "3_days_before", label: "3 days before" },
  { value: "none", label: "None" },
] as const;

export const DETAILED_NEXT_ACTION_MAX_LENGTH = 300;

export function labelForOption(
  value: string | null | undefined,
  options: readonly { value: string; label: string }[],
  emptyLabel = "Not set",
): string {
  if (!value) return emptyLabel;
  return options.find((o) => o.value === value)?.label ?? value.replace(/_/g, " ");
}

export function labelsForOptions(
  values: string[] | string | null | undefined,
  options: readonly { value: string; label: string }[],
  emptyLabel = "Not set",
): string {
  const list = normalizeInterestedIn(values);
  if (!list.length) return emptyLabel;
  return list
    .map((value) => labelForOption(value, options, value))
    .join(", ");
}

/** API may return a legacy single string or a list after qualification redesign. */
export function normalizeInterestedIn(
  value: string[] | string | null | undefined,
): string[] {
  if (Array.isArray(value)) {
    return value.filter((item) => typeof item === "string" && item.trim());
  }
  if (typeof value === "string" && value.trim()) {
    return [value.trim()];
  }
  return [];
}

export function toggleInterestedInValue(
  current: string[] | string | null | undefined,
  slug: string,
): string[] {
  const selected = normalizeInterestedIn(current);
  if (selected.includes(slug)) {
    return selected.filter((item) => item !== slug);
  }
  return [...selected, slug];
}

export function parseFollowUpDateTime(value: string | null | undefined): {
  date: string;
  hour: string;
  minute: string;
} {
  const raw = (value || "").trim();
  if (!raw) {
    return { date: "", hour: "09", minute: "00" };
  }

  let date = "";
  let hour = 9;
  let minute = 0;

  if (raw.includes("T")) {
    const [datePart, timePart] = raw.split("T");
    date = datePart;
    const [hourPart, minutePart] = (timePart || "09:00").split(":");
    hour = Number(hourPart);
    minute = Number(minutePart);
    if (Number.isNaN(hour)) hour = 9;
    if (Number.isNaN(minute)) minute = 0;
  } else if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    date = raw.slice(0, 10);
  }

  return {
    date,
    hour: String(hour).padStart(2, "0"),
    minute: String(minute).padStart(2, "0"),
  };
}

export function combineFollowUpDateTime(
  date: string,
  hour: string,
  minute: string,
): string {
  const datePart = (date || "").trim();
  if (!datePart) return "";
  return `${datePart}T${hour.padStart(2, "0")}:${minute.padStart(2, "0")}`;
}

/** datetime-local or date input → API datetime string. */
export function followUpDateToApi(value: string | null | undefined): string | null {
  const raw = (value || "").trim();
  if (!raw) return null;
  if (raw.includes("T")) {
    const { date, hour, minute } = parseFollowUpDateTime(raw);
    return `${date}T${hour}:${minute}:00`;
  }
  return `${raw}T09:00:00`;
}

/**
 * Calendar day (YYYY-MM-DD) of a stored follow-up. Uses the same UTC day the
 * edit form reads, so the shown date never shifts with the viewer's timezone.
 */
export function followUpDay(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  if (!Number.isNaN(d.getTime())) return d.toISOString().slice(0, 10);
  return /^\d{4}-\d{2}-\d{2}/.test(value) ? value.slice(0, 10) : "";
}

/**
 * Follow-up for display: the date, plus the time when one was picked
 * (`hasTime`). The stored value is the picked wall clock pinned to UTC, so it
 * is read back in UTC and never shifts with the viewer's timezone.
 */
export function formatFollowUpDate(
  value: string | null | undefined,
  hasTime = false,
): string {
  const day = followUpDay(value);
  if (!day) return "";
  const dateLabel = new Date(`${day}T00:00:00Z`).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
    timeZone: "UTC",
  });
  if (!hasTime || !value) return dateLabel;
  const moment = new Date(value);
  if (Number.isNaN(moment.getTime())) return dateLabel;
  const timeLabel = moment.toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    timeZone: "UTC",
  });
  return `${dateLabel}, ${timeLabel}`;
}

/** True when a follow-up form value has a time ("YYYY-MM-DDTHH:MM"), not just a date. */
export function followUpValueHasTime(value: string | null | undefined): boolean {
  return /T\d{2}:\d{2}/.test((value || "").trim());
}

/** The viewer's IANA timezone (e.g. "Asia/Kolkata"), or "" when unknown. */
export function browserTimeZone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

export type FollowUpPayload = {
  next_follow_up_date: string | null;
  follow_up_has_time: boolean;
  follow_up_timezone: string;
};

/**
 * Follow-up form value → lead fields for the API. A date-only value is still
 * stored at 09:00 (unchanged API format) but marked as having no time, so it
 * gets the 1-day reminder only; a picked time also gets the 1-hour reminder.
 * The timezone is where it was picked, so reminders go out at the right moment.
 */
export function followUpPayload(value: string | null | undefined): FollowUpPayload {
  const iso = followUpDateToApi(value);
  if (!iso) {
    return { next_follow_up_date: null, follow_up_has_time: false, follow_up_timezone: "" };
  }
  return {
    next_follow_up_date: iso,
    follow_up_has_time: followUpValueHasTime(value),
    follow_up_timezone: browserTimeZone(),
  };
}

/** API follow-up → form value: "YYYY-MM-DDTHH:MM" when a time was picked, else "YYYY-MM-DD". */
export function followUpFormValue(
  value: string | null | undefined,
  hasTime: boolean | null | undefined,
): string {
  const full = followUpDateFromApi(value);
  if (!full) return "";
  return hasTime ? full : full.slice(0, 10);
}

/** True when the follow-up day is before today (the follow-up day itself is not overdue). */
export function isFollowUpOverdue(value: string | null | undefined): boolean {
  const day = followUpDay(value);
  if (!day) return false;
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  return day < today;
}

/** API datetime → form datetime value. */
export function followUpDateFromApi(value: string | null | undefined): string {
  if (!value) return "";
  const d = new Date(value);
  let raw = "";
  if (Number.isNaN(d.getTime())) {
    if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/.test(value)) {
      raw = value.slice(0, 16);
    } else {
      raw = value.slice(0, 10);
    }
  } else {
    raw = d.toISOString().slice(0, 16);
  }
  const { date, hour, minute } = parseFollowUpDateTime(raw);
  return combineFollowUpDateTime(date, hour, minute);
}
