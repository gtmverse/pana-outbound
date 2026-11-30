type ReportBreakdown = Record<string, { key: string; label: string; count: number }[]>;

type ReportPayload = {
  kpis?: Record<string, number | string>;
  breakdowns?: ReportBreakdown;
  series?: { label?: string; date?: string; count: number }[];
  budget_vs_actual?: {
    key: string;
    label: string;
    budget: number;
    spent: number;
  }[];
  meta?: Record<string, string | number | null | undefined>;
};

const KPI_LABELS: Record<string, string> = {
  total: "Total",
  completed: "Completed",
  converted: "Converted",
  conversion_rate_percent: "Conversion rate (%)",
  no_show_count: "No-shows",
  no_show_rate_percent: "No-show rate (%)",
  qualified: "Qualified",
  won: "Won",
  win_rate_percent: "Win rate (%)",
  total_attendees: "Total attendees",
  new_attendees: "New attendees",
  returning_attendees: "Returning attendees",
  new_pct: "New (%)",
  returning_pct: "Returning (%)",
  total_count: "Total count",
  total_spend: "Total spend",
  approved_spend: "Approved spend",
  pending_count: "Pending count",
  budget_count: "Budget count",
  total_budget: "Total budget",
  total_spent: "Total spent",
  total_remaining: "Remaining",
  total_committed: "Committed",
  utilization_percent: "Utilization (%)",
  total_events: "Total events",
  active_count: "Active events",
  completed_count: "Completed events",
  total_allocated_budget: "Total allocated budget",
  total_leads: "Total leads",
  total_demo_bookings: "Total demo bookings",
};

const BREAKDOWN_TITLES: Record<string, string> = {
  by_status: "By status",
  by_source: "By source",
  by_audience: "By audience",
  by_mode: "By mode",
  by_category: "By category",
  by_health: "By health",
  by_event_type: "By event type",
};

function csvEscape(value: unknown): string {
  const text = value == null ? "" : String(value);
  if (/[",\n\r]/.test(text)) {
    return `"${text.replace(/"/g, '""')}"`;
  }
  return text;
}

function csvRow(cells: unknown[]): string {
  return cells.map(csvEscape).join(",");
}

function humanizeKey(key: string): string {
  return KPI_LABELS[key] || key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase());
}

function formatKpiValue(key: string, value: number | string, currency?: string): string {
  if (typeof value === "string") return value;
  if (
    currency &&
    (key.includes("spend") ||
      key.includes("budget") ||
      key.includes("remaining") ||
      key.includes("committed") ||
      key.includes("allocated"))
  ) {
    return `${currency} ${value.toLocaleString(undefined, {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    })}`;
  }
  if (key.endsWith("_percent")) {
    return `${value}%`;
  }
  return Number.isFinite(value) ? value.toLocaleString() : String(value);
}

export function buildModuleReportCsv(title: string, payload: ReportPayload): string {
  const lines: string[] = [];
  const meta = payload.meta || {};
  const currency = meta.currency ? String(meta.currency) : undefined;

  lines.push(csvRow([title]));
  if (meta.start && meta.end) {
    lines.push(csvRow(["Period", `${meta.start} to ${meta.end}`]));
  }

  const filterEntries = Object.entries(meta).filter(
    ([key]) => !["start", "end", "currency"].includes(key),
  );
  if (filterEntries.length) {
    lines.push(csvRow(["Filters"]));
    for (const [key, value] of filterEntries) {
      lines.push(csvRow([humanizeKey(key), value ?? "all"]));
    }
  }

  lines.push("");
  lines.push(csvRow(["Key metrics"]));
  lines.push(csvRow(["Metric", "Value"]));
  for (const [key, value] of Object.entries(payload.kpis || {})) {
    lines.push(
      csvRow([humanizeKey(key), formatKpiValue(key, value as number | string, currency)]),
    );
  }

  for (const [sectionKey, items] of Object.entries(payload.breakdowns || {})) {
    if (!items?.length) continue;
    lines.push("");
    lines.push(csvRow([BREAKDOWN_TITLES[sectionKey] || humanizeKey(sectionKey)]));
    lines.push(csvRow(["Label", "Value"]));
    for (const item of items) {
      lines.push(csvRow([item.label, item.count]));
    }
  }

  if (payload.budget_vs_actual?.length) {
    lines.push("");
    lines.push(csvRow(["Budget vs actual"]));
    lines.push(csvRow(["Label", "Budget", "Spent"]));
    for (const row of payload.budget_vs_actual) {
      lines.push(
        csvRow([
          row.label,
          formatKpiValue("total_budget", row.budget, currency),
          formatKpiValue("total_spent", row.spent, currency),
        ]),
      );
    }
  }

  if (payload.series?.length) {
    lines.push("");
    lines.push(csvRow(["Over time"]));
    lines.push(csvRow(["Period", "Value"]));
    for (const point of payload.series) {
      lines.push(csvRow([point.label || point.date || "", point.count]));
    }
  }

  return `${lines.join("\n")}\n`;
}

export function downloadModuleReportCsv(title: string, payload: ReportPayload): void {
  const csv = buildModuleReportCsv(title, payload);
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const slug = title
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  const filename = `${slug || "report"}-${new Date().toISOString().slice(0, 10)}.csv`;
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  URL.revokeObjectURL(url);
}
