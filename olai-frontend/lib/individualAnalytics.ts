import apiClient from "@/lib/apiClient";
import { getPresetRange, previousPeriodRange } from "@/lib/dashboardDateRange";
import { getDemoModeLabel } from "@/lib/demo-meeting-modes";
import {
  getIndividualFollowUpSummary,
  listIndividualFollowUps,
  type IndividualFollowUp,
  type IndividualFollowUpSummary,
} from "@/lib/individualFollowUps";

function ymd(date: Date) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Change from the previous period. "New" when the previous period was empty. */
export function growthLabel(current: number, previous: number) {
  const now = Number.isFinite(current) ? current : 0;
  const then = Number.isFinite(previous) ? previous : 0;
  if (now === 0 && then === 0) return "0%";
  if (then <= 0) return "New";
  const pct = Math.round(((now - then) / then) * 100);
  if (pct > 0) return `+${pct}%`;
  if (pct < 0) return `${pct}%`;
  return "0%";
}

export function dateRange(days: number) {
  const end = new Date();
  const start = new Date();
  start.setDate(end.getDate() - (days - 1));
  const fmt = (date: Date) => {
    const y = date.getFullYear();
    const m = String(date.getMonth() + 1).padStart(2, "0");
    const d = String(date.getDate()).padStart(2, "0");
    return `${y}-${m}-${d}`;
  };
  return { start: fmt(start), end: fmt(end) };
}

export function formatMoney(amount: number, currency = "USD") {
  const value = Number.isFinite(amount) ? amount : 0;
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency,
      maximumFractionDigits: 0,
    }).format(value);
  } catch {
    return `$${Math.round(value).toLocaleString()}`;
  }
}

export function leadDisplayName(lead: {
  display_name?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
  company?: string;
}) {
  return (
    lead.display_name ||
    [lead.first_name, lead.last_name].filter(Boolean).join(" ") ||
    lead.email ||
    "Contact"
  );
}

type CountList = { count?: number; results?: unknown[] } | unknown[] | null;

function clipLabel(name: string) {
  const text = name.trim() || "Other";
  return text.length > 16 ? `${text.slice(0, 15)}…` : text;
}

function meetingModeLabel(mode?: string) {
  if (!mode) return "";
  return getDemoModeLabel(mode);
}

function countFromList(data: CountList) {
  if (data && typeof data === "object" && !Array.isArray(data) && "count" in data) {
    const n = Number(data.count);
    if (Number.isFinite(n)) return n;
  }
  if (data && typeof data === "object" && !Array.isArray(data) && "results" in data) {
    return Array.isArray(data.results) ? data.results.length : 0;
  }
  return Array.isArray(data) ? data.length : 0;
}

export type ActivityPoint = {
  day: string;
  contacts: number;
  views: number;
  scans: number;
};

export type NamedCount = { name: string; value: number };

export type UpcomingMeeting = {
  id: string;
  title: string;
  person: string;
  start: string;
  end: string;
  mode: string;
};

export type RecentContact = {
  id: string;
  name: string;
  company: string;
  email: string;
  jobTitle: string;
  eventName: string;
  capturedAt: string;
  status: string;
};

function spendOrNull(report: { kpis?: { total_spend?: number } } | null) {
  if (!report) return null;
  const value = Number(report.kpis?.total_spend);
  return Number.isFinite(value) ? value : null;
}

function trendOrNull(current: number | null, previous: number | null) {
  if (current == null || previous == null) return null;
  return growthLabel(current, previous);
}

export type DashboardTrends = {
  contacts: string | null;
  meetings: string | null;
  followUps: string | null;
  spend: string | null;
};

/** Enough rows to fill the Recent contacts tile beside the business card preview. */
const RECENT_CONTACTS_LIMIT = 10;

export async function loadIndividualDashboard(
  workspaceId: string,
  range?: { start: string; end: string },
) {
  const allFallback = getPresetRange("all");
  const current: { start: string; end: string } =
    range?.start && range?.end
      ? range
      : { start: allFallback.startStr, end: allFallback.endStr };
  const isAllTime = current.start <= "2000-01-01";
  const previous = isAllTime
    ? { startStr: current.start, endStr: current.end }
    : previousPeriodRange(current.start, current.end);
  const prevRange = { start: previous.startStr, end: previous.endStr };
  const today = ymd(new Date());
  const [historyLeads, historyMeetings, summary, expenseReport, prevExpense, demos, prevDemos, followUps, dueFollowUps, series, upcomingRaw, recentRaw] =
    await Promise.all([
      apiClient.get(`/v1/${workspaceId}/leads/`, { params: { page: 1, page_size: 1 } }).catch(() => null),
      apiClient
        .get("/v1/demo-bookings/", {
          params: { workspace_id: workspaceId, page: 1, page_size: 1 },
        })
        .catch(() => null),
      apiClient.getInsightsSummary(workspaceId, current).catch(() => null),
      apiClient.getExpensesReport(workspaceId, current).catch(() => null),
      apiClient.getExpensesReport(workspaceId, prevRange).catch(() => null),
      apiClient.getDemoBookingsReport(workspaceId, current).catch(() => null),
      apiClient.getDemoBookingsReport(workspaceId, prevRange).catch(() => null),
      getIndividualFollowUpSummary(workspaceId).catch(() => null),
      Promise.all([
        listIndividualFollowUps(workspaceId, { bucket: "due_now", page_size: 5 }).catch(() => null),
        listIndividualFollowUps(workspaceId, { bucket: "this_week", page_size: 5 }).catch(() => null),
        listIndividualFollowUps(workspaceId, { bucket: "upcoming", page_size: 5 }).catch(() => null),
      ]),
      apiClient.getInsightsSeries(workspaceId, current).catch(() => null),
      apiClient
        .get("/v1/demo-bookings/", {
          params: {
            workspace_id: workspaceId,
            page: 1,
            page_size: 3,
            ordering: "start_time",
            start_date_from: today,
          },
        })
        .catch(() => null),
      apiClient
        .get(`/v1/${workspaceId}/leads/`, {
          params: {
            page: 1,
            page_size: RECENT_CONTACTS_LIMIT,
            ordering: "-captured_at",
            created_from: current.start,
            created_to: current.end,
          },
        })
        .catch(() => null),
    ]);

  const bookings = Array.isArray(upcomingRaw?.results) ? upcomingRaw.results : [];
  const upcoming: UpcomingMeeting[] = bookings.slice(0, 3).map((row) => ({
    id: String(row.id),
    title: row.event_name || "Meeting",
    person: row.lead_name || "",
    start: row.start_time || "",
    end: row.end_time || "",
    mode: meetingModeLabel(row.mode),
  }));

  const recentRows = Array.isArray(recentRaw?.results) ? recentRaw.results : [];
  const recent: RecentContact[] = recentRows.slice(0, RECENT_CONTACTS_LIMIT).map((row) => ({
    id: String(row.id),
    name: leadDisplayName(row),
    company: row.company || "",
    email: row.email || "",
    jobTitle: row.job_title || "",
    eventName: row.event_name || row.event?.name || "",
    capturedAt: row.captured_at || row.created_at || "",
    status: row.status || "",
  }));

  const followUpPages = Array.isArray(dueFollowUps) ? dueFollowUps : [];
  const seenFollowUps = new Set<string>();
  const followUpItems: IndividualFollowUp[] = [];
  for (const page of followUpPages) {
    const rows = Array.isArray(page?.results) ? page.results : [];
    for (const row of rows) {
      if (!row?.id || seenFollowUps.has(row.id)) continue;
      if (row.status === "completed" || row.status === "cancelled") continue;
      seenFollowUps.add(row.id);
      followUpItems.push(row);
      if (followUpItems.length >= 5) break;
    }
    if (followUpItems.length >= 5) break;
  }

  const labels: string[] = series?.labels || [];
  const activity: ActivityPoint[] = labels.map((day: string, index: number) => ({
    day,
    contacts: Number(series?.leads?.[index] || 0),
    views: Number(series?.views?.[index] || 0),
    scans: Number(series?.scans?.[index] || 0),
  }));

  const trends: DashboardTrends = {
    contacts: isAllTime ? null : (typeof summary?.leads_growth === "string" ? summary.leads_growth : null),
    meetings: isAllTime
      ? null
      : trendOrNull(
          Number(demos?.kpis?.total ?? 0),
          Number(prevDemos?.kpis?.total ?? 0),
        ),
    followUps: null,
    spend: isAllTime
      ? null
      : trendOrNull(spendOrNull(expenseReport), spendOrNull(prevExpense)),
  };

  return {
    contacts: Number(summary?.leads_captured || 0),
    meetings: Number(demos?.kpis?.total || 0),
    hasHistory: countFromList(historyLeads) > 0 || countFromList(historyMeetings) > 0,
    openFollowUps: Math.max(0, Number(followUps?.all || 0) - Number(followUps?.completed || 0)),
    followUpItems,
    spend: Number(expenseReport?.kpis?.total_spend || 0),
    currency: expenseReport?.meta?.currency || "USD",
    trends,
    upcoming,
    recent,
    activity,
    followUps: followUps as IndividualFollowUpSummary | null,
  };
}

/** True when the solo home should show KPI dashboard instead of getting-started. */
export function hasIndividualDashboardUsage(data: {
  contacts?: number;
  meetings?: number;
  hasHistory?: boolean;
  activity?: ActivityPoint[];
} | null | undefined): boolean {
  if (!data) return false;
  if (data.hasHistory) return true;
  if (Number(data.contacts || 0) > 0) return true;
  if (Number(data.meetings || 0) > 0) return true;
  const activity = Array.isArray(data.activity) ? data.activity : [];
  return activity.some(
    (point) =>
      Number(point.contacts || 0) > 0 ||
      Number(point.views || 0) > 0 ||
      Number(point.scans || 0) > 0,
  );
}

export async function loadIndividualInsights(
  workspaceId: string,
  rangeOrDays: { start: string; end: string } | number,
) {
  const range = typeof rangeOrDays === "number" ? dateRange(rangeOrDays) : rangeOrDays;
  const [summary, series, demos, expenses, followUps, events] = await Promise.all([
    apiClient.getInsightsSummary(workspaceId, range).catch(() => null),
    apiClient.getInsightsSeries(workspaceId, range).catch(() => null),
    apiClient.getDemoBookingsReport(workspaceId, range).catch(() => null),
    apiClient.getExpensesReport(workspaceId, range).catch(() => null),
    getIndividualFollowUpSummary(workspaceId).catch(() => null),
    apiClient.getInsightsEvents(workspaceId, range).catch(() => null),
  ]);

  const labels: string[] = series?.labels || [];
  const activity: ActivityPoint[] = labels.map((day: string, index: number) => ({
    day,
    contacts: Number(series?.leads?.[index] || 0),
    views: Number(series?.views?.[index] || 0),
    scans: Number(series?.scans?.[index] || 0),
  }));

  const modes: NamedCount[] = (demos?.breakdowns?.by_mode || [])
    .map((row: { label?: string; count?: number }) => ({
      name: row.label || "Other",
      value: Number(row.count || 0),
    }))
    .filter((row: NamedCount) => row.value > 0);

  const spendByCategory: NamedCount[] = (expenses?.breakdowns?.by_category || [])
    .map((row: { label?: string; count?: number }) => ({
      name: clipLabel(row.label || "Uncategorized"),
      value: Number(row.count || 0),
    }))
    .filter((row: NamedCount) => row.value > 0);

  const completed = Number(followUps?.completed || 0);
  const open = Math.max(0, Number(followUps?.all || 0) - completed);
  const followUpSplit: NamedCount[] = [
    { name: "Completed", value: completed },
    { name: "Open", value: open },
  ];

  const eventRows = Array.isArray(events?.results) ? events.results : [];
  const eventsChart: NamedCount[] = eventRows.slice(0, 6).map((row: { name?: string; leads_count?: number }) => ({
    name: clipLabel(row.name || "Event"),
    value: Number(row.leads_count || 0),
  }));

  return {
    views: Number(summary?.card_views || 0),
    scans: Number(summary?.card_scans || 0),
    contacts: Number(summary?.leads_captured || 0),
    meetings: Number(demos?.kpis?.total || 0),
    spend: Number(expenses?.kpis?.total_spend || 0),
    currency: expenses?.meta?.currency || "USD",
    activity,
    modes,
    spendByCategory,
    followUpSplit,
    eventsChart,
  };
}
