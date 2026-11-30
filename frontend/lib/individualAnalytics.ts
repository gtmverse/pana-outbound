import apiClient from "@/lib/apiClient";
import { getPresetRange } from "@/lib/dashboardDateRange";
import {
  getIndividualFollowUpSummary,
  listIndividualFollowUps,
  type IndividualFollowUp,
  type IndividualFollowUpSummary,
} from "@/lib/individualFollowUps";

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

export function formatWhen(value?: string | null) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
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
  if (mode === "in_person") return "In person";
  if (mode === "google_meet") return "Google Meet";
  if (!mode) return "Meeting";
  return mode.replace(/_/g, " ").replace(/\b\w/g, (letter) => letter.toUpperCase());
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
  when: string;
  mode: string;
};

export type RecentContact = {
  id: string;
  name: string;
  company: string;
  email: string;
};

export async function loadIndividualDashboard(workspaceId: string) {
  const chartRange = dateRange(14);
  const spendRange = getPresetRange("all");
  const today = spendRange.end;
  const [leadsPage, meetingsPage, expenseReport, followUps, dueFollowUps, series, upcomingRaw, recentRaw] =
    await Promise.all([
      apiClient.get(`/v1/${workspaceId}/leads/`, { params: { page: 1, page_size: 1 } }).catch(() => null),
      apiClient
        .get("/v1/demo-bookings/", {
          params: { workspace_id: workspaceId, page: 1, page_size: 1 },
        })
        .catch(() => null),
      apiClient.getExpensesReport(workspaceId, spendRange).catch(() => null),
      getIndividualFollowUpSummary(workspaceId).catch(() => null),
      listIndividualFollowUps(workspaceId, { bucket: "due_now", page_size: 4 }).catch(() => null),
      apiClient.getInsightsSeries(workspaceId, chartRange).catch(() => null),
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
          params: { page: 1, page_size: 5, ordering: "-captured_at" },
        })
        .catch(() => null),
    ]);

  const bookings = Array.isArray(upcomingRaw?.results) ? upcomingRaw.results : [];
  const upcoming: UpcomingMeeting[] = bookings.slice(0, 3).map((row) => ({
    id: String(row.id),
    title: row.event_name || row.lead_name || "Meeting",
    when: formatWhen(row.start_time),
    mode: meetingModeLabel(row.mode),
  }));

  const recentRows = Array.isArray(recentRaw?.results) ? recentRaw.results : [];
  const recent: RecentContact[] = recentRows.slice(0, 5).map((row) => ({
    id: String(row.id),
    name: leadDisplayName(row),
    company: row.company || "",
    email: row.email || "",
  }));

  const labels: string[] = series?.labels || [];
  const activity: ActivityPoint[] = labels.map((day: string, index: number) => ({
    day,
    contacts: Number(series?.leads?.[index] || 0),
    views: Number(series?.views?.[index] || 0),
    scans: Number(series?.scans?.[index] || 0),
  }));

  return {
    contacts: countFromList(leadsPage),
    meetings: countFromList(meetingsPage),
    openFollowUps: Math.max(0, Number(followUps?.all || 0) - Number(followUps?.completed || 0)),
    dueNow: (dueFollowUps?.results || []) as IndividualFollowUp[],
    spend: Number(expenseReport?.kpis?.total_spend || 0),
    currency: expenseReport?.meta?.currency || "USD",
    upcoming,
    recent,
    activity,
    followUps: followUps as IndividualFollowUpSummary | null,
  };
}

export async function loadIndividualInsights(workspaceId: string, days: number) {
  const range = dateRange(days);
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
