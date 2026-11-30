/**
 * Fetch and aggregate workspace dashboard metrics for a date range + optional event.
 */
import apiClient from "./apiClient";
import expenseService from "./expenseService";
import {
  startOfDayFromYmd,
  endOfDayFromYmd,
  previousPeriodRange,
  eachYmdInRange,
  isoToLocalYmd,
  clampYmdToInclusiveRange,
  eventStartsInYmdRange,
} from "./dashboardDateRange";

const APP_SOURCES = new Set(["qr", "ocr"]);

/** @deprecated Use dashboardDateRange helpers; kept for callers that still need a calendar month. */
export function getMonthRange(year, monthIndex) {
  const start = new Date(year, monthIndex, 1, 0, 0, 0, 0);
  const end = new Date(year, monthIndex + 1, 0, 23, 59, 59, 999);
  return { start, end };
}

/** @deprecated */
export function eventStartsInMonth(event, year, monthIndex) {
  const sd = event.start_date;
  if (!sd) return false;
  const parts = String(sd).split("-").map(Number);
  const y = parts[0];
  const m = parts[1] - 1;
  return y === year && m === monthIndex;
}

function inRange(iso, start, end) {
  if (!iso) return false;
  const t = new Date(iso).getTime();
  return t >= start.getTime() && t <= end.getTime();
}

/**
 * Fetch page 1 first, then remaining pages in parallel batches (when `count` is known).
 * Reduces wall-clock time vs strictly sequential pagination.
 */
async function fetchAllPaginatedParallel(
  fetchPage,
  pageSize = 100,
  maxPages = 200,
  options = {},
) {
  const { singlePageWhenNoTotal = false } = options;
  const first = await fetchPage(1);
  const firstBatch = Array.isArray(first?.results) ? first.results : [];
  const merged = [...firstBatch];
  const total = typeof first?.count === "number" ? first.count : null;

  if (firstBatch.length < pageSize) return merged;
  if (total != null && merged.length >= total) return merged;

  const CONCURRENCY = 8;

  /** Demo-bookings API: when `count` is absent, legacy behavior was first page only. */
  if (total == null && singlePageWhenNoTotal) return merged;

  if (total == null) {
    let page = 2;
    while (page <= maxPages) {
      const res = await fetchPage(page);
      const batch = Array.isArray(res?.results) ? res.results : [];
      merged.push(...batch);
      if (batch.length < pageSize) break;
      page += 1;
    }
    return merged;
  }

  const totalPages = Math.min(Math.ceil(total / pageSize), maxPages);
  for (let start = 2; start <= totalPages; start += CONCURRENCY) {
    const end = Math.min(start + CONCURRENCY - 1, totalPages);
    const pageNums = [];
    for (let p = start; p <= end; p++) pageNums.push(p);
    const batchResults = await Promise.all(pageNums.map((p) => fetchPage(p)));
    for (const res of batchResults) {
      merged.push(...(Array.isArray(res?.results) ? res.results : []));
    }
  }
  return merged;
}

/** Workspace events API is paginated — load every page for accurate dashboard totals. */
function fetchAllEvents(workspaceId) {
  if (!workspaceId) return Promise.resolve([]);
  return fetchAllPaginatedParallel((page) =>
    apiClient.get(`/v1/${workspaceId}/events/`, {
      params: { page, page_size: 100 },
    }),
  );
}

function fetchAllLeads(workspaceId, startStr, endStr) {
  return fetchAllPaginatedParallel((page) =>
    apiClient.get(`/v1/${workspaceId}/leads/`, {
      params: {
        page,
        page_size: 100,
        captured_after: `${startStr}T00:00:00`,
        captured_before: `${endStr}T23:59:59.999`,
      },
    }),
  );
}

/** Paginated demo bookings for workspace — parallel page batches when count is known. */
function fetchAllDemoBookings(workspaceId) {
  if (!workspaceId) return Promise.resolve([]);
  return fetchAllPaginatedParallel(
    (page) =>
      apiClient
        .get(`/v1/demo-bookings/`, {
          params: { page, page_size: 100, workspace_id: workspaceId },
        })
        .catch(() => ({})),
    100,
    200,
    { singlePageWhenNoTotal: true },
  );
}

function pad2(n) {
  return String(n).padStart(2, "0");
}

/** Distinct event UUIDs referenced by leads (for metrics tied to lead activity). */
function uniqueEventIdsFromLeads(leads) {
  const s = new Set();
  for (const l of leads) {
    const id = l.event?.id ?? l.event_id;
    if (id != null && id !== "") s.add(String(id));
  }
  return s;
}

/**
 * @param {string} workspaceId
 * @param {string|number} rangeStartStr YYYY-MM-DD inclusive (legacy: calendar year)
 * @param {string|number} rangeEndStr YYYY-MM-DD inclusive (legacy: month index 0–11)
 * @param {string} eventId uuid or "all" (legacy 4th arg was eventTypeId — treated as `"all"` for range mode)
 */
export async function fetchDashboardAggregates(
  workspaceId,
  rangeStartStr,
  rangeEndStr,
  eventId,
) {
  /** Stale dev bundles still call `(workspaceId, year, monthIndex, eventTypeId)`. */
  if (
    typeof rangeStartStr === "number" &&
    typeof rangeEndStr === "number" &&
    Number.isFinite(rangeStartStr) &&
    Number.isFinite(rangeEndStr)
  ) {
    const year = rangeStartStr;
    const monthIndex = rangeEndStr;
    const rs = `${year}-${pad2(monthIndex + 1)}-01`;
    const lastDay = new Date(year, monthIndex + 1, 0).getDate();
    const re = `${year}-${pad2(monthIndex + 1)}-${pad2(lastDay)}`;
    return fetchDashboardAggregates(workspaceId, rs, re, "all");
  }

  const start = startOfDayFromYmd(rangeStartStr);
  const end = endOfDayFromYmd(rangeEndStr);
  const { startStr: prevStartStr, endStr: prevEndStr } = previousPeriodRange(
    rangeStartStr,
    rangeEndStr,
  );
  const prevStart = startOfDayFromYmd(prevStartStr);
  const prevEnd = endOfDayFromYmd(prevEndStr);

  const expenseParams = {
    created_after: `${rangeStartStr}T00:00:00`,
    created_before: `${rangeEndStr}T23:59:59.999`,
  };

  /** Events, leads, demos, and expenses are independent — fetch all at once. */
  const [eventsRaw, currentLeads, prevLeads, demoBookings, expensesRaw] =
    await Promise.all([
      fetchAllEvents(workspaceId),
      fetchAllLeads(workspaceId, rangeStartStr, rangeEndStr),
      fetchAllLeads(workspaceId, prevStartStr, prevEndStr),
      fetchAllDemoBookings(workspaceId).catch(() => []),
      expenseService.getExpenses(workspaceId, expenseParams).catch(() => []),
    ]);

  const workspaceEventIds = new Set(eventsRaw.map((e) => String(e.id)));

  const eventsStartingInRange = eventsRaw.filter((e) =>
    eventStartsInYmdRange(e, rangeStartStr, rangeEndStr),
  );

  const allLeads = [...currentLeads, ...prevLeads];

  const eventsStartingPrev = eventsRaw.filter((e) =>
    eventStartsInYmdRange(e, prevStartStr, prevEndStr),
  );

  let selectedEvent = null;
  if (eventId && eventId !== "all") {
    selectedEvent =
      eventsRaw.find((e) => String(e.id) === String(eventId)) || null;
  }

  const bookings = Array.isArray(demoBookings) ? demoBookings : [];

  function filterLeadsForWindow(leadRangeStart, leadRangeEnd) {
    const rs = startOfDayFromYmd(leadRangeStart);
    const re = endOfDayFromYmd(leadRangeEnd);
    return allLeads.filter((lead) => {
      if (!inRange(lead.captured_at, rs, re)) return false;
      if (eventId === "all") return true;
      const eid = lead.event?.id ?? lead.event_id;
      return eid && String(eid) === String(eventId);
    });
  }

  const leadsScoped = filterLeadsForWindow(rangeStartStr, rangeEndStr);
  const prevLeadsScoped = filterLeadsForWindow(prevStartStr, prevEndStr);

  const eventsStartingIds = new Set(
    eventsStartingInRange.map((e) => String(e.id)),
  );

  /** Ignore stale/orphan lead.event_id values not in this workspace. */
  function intersectWorkspace(ids) {
    return new Set([...ids].filter((id) => workspaceEventIds.has(id)));
  }

  const eventIdsFromLeadsScoped = intersectWorkspace(
    uniqueEventIdsFromLeads(leadsScoped),
  );
  const eventIdsFromPrevLeads = intersectWorkspace(
    uniqueEventIdsFromLeads(prevLeadsScoped),
  );

  const activeMetricEventIds =
    eventId === "all"
      ? new Set([...eventIdsFromLeadsScoped, ...eventsStartingIds])
      : selectedEvent
        ? new Set([String(selectedEvent.id)])
        : new Set();

  const eventsStartingPrevIds = new Set(
    eventsStartingPrev.map((e) => String(e.id)),
  );
  const prevMetricEventIds =
    eventId === "all"
      ? new Set([...eventIdsFromPrevLeads, ...eventsStartingPrevIds])
      : selectedEvent &&
          eventStartsInYmdRange(selectedEvent, prevStartStr, prevEndStr)
        ? new Set([String(selectedEvent.id)])
        : new Set();

  const selectedEventNameNorm =
    eventId !== "all" && selectedEvent
      ? (selectedEvent.name || "").trim().toLowerCase()
      : "";

  /** Demo counts if scheduled time OR booking created time falls in the window (future-dated demos still count when booked recently). */
  function bookingInDemoWindow(b, winStart, winEnd) {
    const byStart = !!b.start_time && inRange(b.start_time, winStart, winEnd);
    const byCreated = !!b.created_at && inRange(b.created_at, winStart, winEnd);
    return byStart || byCreated;
  }

  /** One YMD bucket per booking: prefer scheduled day if it’s in-range, else created day. */
  function demoChartYmd(b, winStart, winEnd) {
    let raw = "";
    if (b.start_time && inRange(b.start_time, winStart, winEnd)) {
      raw = isoToLocalYmd(b.start_time);
    } else if (b.created_at && inRange(b.created_at, winStart, winEnd)) {
      raw = isoToLocalYmd(b.created_at);
    }
    if (!raw) return "";
    return clampYmdToInclusiveRange(raw, rangeStartStr, rangeEndStr);
  }

  function bookingsInDateWindow(bks, winStart, winEnd) {
    let out = bks.filter((b) => bookingInDemoWindow(b, winStart, winEnd));
    if (selectedEventNameNorm) {
      out = out.filter(
        (b) =>
          (b.event_name || "").trim().toLowerCase() === selectedEventNameNorm,
      );
    }
    return out;
  }

  const bookingsInRange = bookingsInDateWindow(bookings, start, end);
  const prevBookingsInRange = bookingsInDateWindow(
    bookings,
    prevStart,
    prevEnd,
  );

  const pctChange = (curr, prevVal) => {
    if (prevVal === 0) return curr > 0 ? "+100%" : "—";
    const p = Math.round(((curr - prevVal) / prevVal) * 1000) / 10;
    const sign = p >= 0 ? "+" : "";
    return `${sign}${p}%`;
  };

  /** Revenue = expected pipeline only for events that had ≥1 lead captured in the window (not “starting soon” with no leads). */
  const revenueInfluenced = (() => {
    if (eventId === "all") {
      return eventsRaw.reduce((sum, e) => {
        if (!eventIdsFromLeadsScoped.has(String(e.id))) return sum;
        const v = Number(e.expected_revenue);
        return sum + (Number.isFinite(v) ? v : 0);
      }, 0);
    }
    if (selectedEvent) {
      const v = Number(selectedEvent.expected_revenue);
      return Number.isFinite(v) ? v : 0;
    }
    return 0;
  })();

  const prevRevenue = (() => {
    if (eventId === "all") {
      return eventsRaw.reduce((sum, e) => {
        if (!eventIdsFromPrevLeads.has(String(e.id))) return sum;
        const v = Number(e.expected_revenue);
        return sum + (Number.isFinite(v) ? v : 0);
      }, 0);
    }
    if (
      selectedEvent &&
      eventStartsInYmdRange(selectedEvent, prevStartStr, prevEndStr)
    ) {
      const v = Number(selectedEvent.expected_revenue);
      return Number.isFinite(v) ? v : 0;
    }
    return 0;
  })();

  const expensesList = Array.isArray(expensesRaw)
    ? expensesRaw
    : expensesRaw?.results || [];

  const expensesInScope = expensesList.filter((ex) => {
    const created = ex.created_at;
    if (!inRange(created, start, end)) return false;
    if (eventId === "all") {
      if (!ex.event) return true;
      return activeMetricEventIds.has(String(ex.event));
    }
    if (!ex.event) return false;
    return String(ex.event) === String(eventId);
  });

  const totalExpensesAmount = expensesInScope.reduce((sum, ex) => {
    const a = Number(ex.amount);
    return sum + (Number.isFinite(a) ? a : 0);
  }, 0);

  const dayKeys = eachYmdInRange(rangeStartStr, rangeEndStr);
  const dayIndex = new Map(dayKeys.map((k, i) => [k, i]));
  const dailyLeads = Array.from({ length: dayKeys.length }, () => 0);
  const dailyDemos = Array.from({ length: dayKeys.length }, () => 0);

  leadsScoped.forEach((lead) => {
    const ymd = clampYmdToInclusiveRange(
      isoToLocalYmd(lead.captured_at),
      rangeStartStr,
      rangeEndStr,
    );
    const idx = dayIndex.get(ymd);
    if (idx !== undefined) dailyLeads[idx] += 1;
  });

  bookingsInRange.forEach((b) => {
    const ymd = demoChartYmd(b, start, end);
    if (!ymd) return;
    const idx = dayIndex.get(ymd);
    if (idx !== undefined) dailyDemos[idx] += 1;
  });

  const chartLabels = dayKeys.map((ymd) => {
    const [y, m, d] = ymd.split("-").map(Number);
    return new Date(y, m - 1, d).toLocaleDateString("en-US", {
      month: "short",
      day: "numeric",
    });
  });

  const barEvents =
    eventId === "all"
      ? eventsRaw.filter((e) => activeMetricEventIds.has(String(e.id)))
      : selectedEvent
        ? [selectedEvent]
        : [];

  const leadsByEvent = barEvents.map((ev) => {
    const evLeads = leadsScoped.filter(
      (l) => String(l.event?.id ?? l.event_id) === String(ev.id),
    );
    let appLeads = 0;
    let webLeads = 0;
    evLeads.forEach((l) => {
      if (APP_SOURCES.has(l.source)) appLeads += 1;
      else webLeads += 1;
    });
    return {
      eventId: ev.id,
      event: ev.name || "Untitled",
      appLeads,
      webLeads,
    };
  });

  const categoryTotals = new Map();
  expensesInScope.forEach((ex) => {
    const name = ex.category_name || ex.category?.name || "Uncategorized";
    const a = Number(ex.amount);
    if (!Number.isFinite(a)) return;
    categoryTotals.set(name, (categoryTotals.get(name) || 0) + a);
  });

  const expenseBreakdown = Array.from(categoryTotals.entries())
    .map(([name, amount]) => ({ name, amount }))
    .sort((a, b) => b.amount - a.amount)
    .slice(0, 8);

  const maxLeadsByEvent = Math.max(
    1,
    ...leadsByEvent.map((r) => r.appLeads + r.webLeads),
  );

  const eventsCount =
    eventId === "all" ? eventsRaw.length : selectedEvent ? 1 : 0;

  const eventsGrowth = "—";

  const revenueGrowth =
    eventId === "all" ? pctChange(revenueInfluenced, prevRevenue) : "—";

  return {
    leadsCaptured: leadsScoped.length,
    leadsGrowth: pctChange(leadsScoped.length, prevLeadsScoped.length),
    demoBookings: bookingsInRange.length,
    demoGrowth: pctChange(bookingsInRange.length, prevBookingsInRange.length),
    eventsCount,
    eventsGrowth,
    revenueInfluenced,
    revenueGrowth,
    dailyLeads,
    dailyDemos,
    chartLabels,
    dayKeys,
    rangeStartStr,
    rangeEndStr,
    /** @deprecated */
    daysInMonth: dayKeys.length,
    monthLabel: `${rangeStartStr.slice(0, 7)}`,
    leadsByEvent,
    maxLeadsByEvent,
    totalExpensesAmount,
    expenseBreakdown,
    eventsInMonthCount: eventsCount,
  };
}
