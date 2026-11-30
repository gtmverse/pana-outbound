/**
 * Insights print / Save as PDF — mirrors on-screen widgets with color and SVG charts.
 * Uses natural page flow (no forced page breaks); cards use break-inside: avoid only.
 */

import { formatWorkspaceCurrency } from "@/lib/formatWorkspaceCurrency";

const ACTIVITY_SERIES = [
  { key: "leads", label: "Leads", color: "#2563eb" },
  { key: "views", label: "Card views", color: "#8b5cf6" },
  { key: "scans", label: "Card scans", color: "#0ea5e9" },
  { key: "downloads", label: "Contacts", color: "#10b981" },
  { key: "taps", label: "Link taps", color: "#ec4899" },
];

const BREAKDOWN_PALETTE = [
  "#6366f1",
  "#0ea5e9",
  "#10b981",
  "#f59e0b",
  "#ec4899",
  "#8b5cf6",
  "#14b8a6",
  "#ef4444",
  "#64748b",
];

/** Match InsightsKpisGrid icon accents / tints */
const KPI_STYLES = [
  { accent: "#00c350", tint: "#ecfdf5" },
  { accent: "#3f96ff", tint: "#eff6ff" },
  { accent: "#8b5cf6", tint: "#f5f3ff" },
  { accent: "#0ea5e9", tint: "#f0f9ff" },
  { accent: "#10b981", tint: "#ecfdf5" },
  { accent: "#ec4899", tint: "#fdf2f8" },
  { accent: "#f59e0b", tint: "#fffbeb" },
  { accent: "#f6773b", tint: "#fff7ed" },
];

function esc(s) {
  if (s == null || s === undefined) return "";
  return String(s)
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function fmtTime(d) {
  try {
    return new Date(d).toLocaleString(undefined, {
      dateStyle: "medium",
      timeStyle: "short",
    });
  } catch {
    return "";
  }
}

function prepareSeriesForChart(series, maxPts = 46) {
  if (!series?.labels?.length) return null;
  const n = series.labels.length;
  if (n <= maxPts) return series;
  const out = {
    labels: [],
    leads: [],
    views: [],
    scans: [],
    downloads: [],
    taps: [],
  };
  const step = (n - 1) / (maxPts - 1);
  for (let i = 0; i < maxPts; i++) {
    const idx = Math.min(Math.round(i * step), n - 1);
    out.labels.push(series.labels[idx]);
    out.leads.push(series.leads?.[idx] ?? 0);
    out.views.push(series.views?.[idx] ?? 0);
    out.scans.push(series.scans?.[idx] ?? 0);
    out.downloads.push(series.downloads?.[idx] ?? 0);
    out.taps.push(series.taps?.[idx] ?? 0);
  }
  return out;
}

/** Stacked area SVG (same metric stack as live chart). */
function stackedActivitySvg(series) {
  const prepared = prepareSeriesForChart(series);
  if (!prepared?.labels?.length) return "";
  const n = prepared.labels.length;
  const keys = ACTIVITY_SERIES.map((s) => s.key);
  const colors = ACTIVITY_SERIES.map((s) => s.color);
  const vals = keys.map((k) => prepared[k] || []);
  const totals = [];
  for (let j = 0; j < n; j++) {
    let t = 0;
    for (let k = 0; k < keys.length; k++) t += Number(vals[k][j] || 0);
    totals.push(t);
  }
  const maxT = Math.max(1, ...totals);
  const W = 680;
  const H = 248;
  const padL = 42;
  const padR = 12;
  const padT = 12;
  const padB = 40;
  const innerW = W - padL - padR;
  const innerH = H - padT - padB;
  const xAt = (i) =>
    padL + (n <= 1 ? innerW / 2 : (i / (n - 1)) * innerW);
  const yAt = (val) => padT + innerH * (1 - val / maxT);

  let svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="100%" height="auto" style="max-height:270px;display:block;border-radius:8px;background:#fafafa;">`;
  svg += `<line x1="${padL}" y1="${yAt(0)}" x2="${W - padR}" y2="${yAt(0)}" stroke="#e5e7eb" stroke-width="1"/>`;

  const cumBottom = Array.from({ length: n }, () => 0);
  for (let s = 0; s < keys.length; s++) {
    const top = [];
    const bottom = [];
    for (let j = 0; j < n; j++) {
      const v = Number(vals[s][j] || 0);
      const b = cumBottom[j];
      const t = b + v;
      bottom.push([xAt(j), yAt(b)]);
      top.push([xAt(j), yAt(t)]);
      cumBottom[j] = t;
    }
    let d = `M ${top[0][0]} ${top[0][1]}`;
    for (let j = 1; j < n; j++) d += ` L ${top[j][0]} ${top[j][1]}`;
    for (let j = n - 1; j >= 0; j--) d += ` L ${bottom[j][0]} ${bottom[j][1]}`;
    d += " Z";
    svg += `<path d="${d}" fill="${colors[s]}" fill-opacity="0.88" stroke="#ffffff" stroke-width="0.75"/>`;
  }

  const li = 0;
  const mid = Math.floor((n - 1) / 2);
  const hi = n - 1;
  const yLab = H - 14;
  svg += `<text x="${xAt(li)}" y="${yLab}" text-anchor="start" font-size="9" fill="#6b7280">${esc(prepared.labels[li])}</text>`;
  if (n > 2) {
    svg += `<text x="${xAt(mid)}" y="${yLab}" text-anchor="middle" font-size="9" fill="#6b7280">${esc(prepared.labels[mid])}</text>`;
  }
  svg += `<text x="${xAt(hi)}" y="${yLab}" text-anchor="end" font-size="9" fill="#6b7280">${esc(prepared.labels[hi])}</text>`;
  svg += `</svg>`;
  return svg;
}

function chartLegendHtml() {
  const parts = ACTIVITY_SERIES.map(
    (s) =>
      `<span class="lg-item"><i style="background:${s.color}"></i>${esc(s.label)}</span>`,
  );
  return `<div class="chart-legend">${parts.join("")}</div>`;
}

function donutArcPath(cx, cy, r0, r1, a0, a1) {
  const rad = Math.PI / 180;
  const c0 = Math.cos((a0 - 90) * rad);
  const s0 = Math.sin((a0 - 90) * rad);
  const c1 = Math.cos((a1 - 90) * rad);
  const s1 = Math.sin((a1 - 90) * rad);
  const x0 = cx + r1 * c0;
  const y0 = cy + r1 * s0;
  const x1 = cx + r1 * c1;
  const y1 = cy + r1 * s1;
  const x2 = cx + r0 * c1;
  const y2 = cy + r0 * s1;
  const x3 = cx + r0 * c0;
  const y3 = cy + r0 * s0;
  const large = a1 - a0 > 180 ? 1 : 0;
  return `M ${x0} ${y0} A ${r1} ${r1} 0 ${large} 1 ${x1} ${y1} L ${x2} ${y2} A ${r0} ${r0} 0 ${large} 0 ${x3} ${y3} Z`;
}

function donutFromValues(cx, cy, rOuter, rInner, values, colors) {
  const total = values.reduce((a, b) => a + b, 0) || 1;
  let angle = 0;
  let svg = "";
  for (let i = 0; i < values.length; i++) {
    const v = Number(values[i] || 0);
    if (v <= 0) continue;
    const delta = (v / total) * 360;
    const a1 = angle + delta;
    svg += `<path d="${donutArcPath(cx, cy, rInner, rOuter, angle, a1)}" fill="${colors[i % colors.length]}" stroke="#fff" stroke-width="0.6"/>`;
    angle = a1;
  }
  return svg;
}

function engagementDonutBlock(breakdowns) {
  const e = breakdowns?.engagement;
  if (!e || e.total == null) {
    return `<p class="muted">No engagement data.</p>`;
  }
  const engaged = Number(e.engaged ?? 0);
  const unengaged = Number(e.unengaged ?? 0);
  const total = Number(e.total ?? engaged + unengaged);
  if (total <= 0) {
    return `<p class="muted">No members to show yet.</p>`;
  }
  const pct = Math.round((engaged / total) * 1000) / 10;
  const W = 200;
  const H = 200;
  const cx = W / 2;
  const cy = H / 2;
  const paths = donutFromValues(cx, cy, 88, 58, [engaged, unengaged], [
    "#6366f1",
    "#e5e7eb",
  ]);
  return `
    <div class="donut-widget">
      <div class="donut-svg-wrap">
        <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="180" height="180" style="display:block;">
          ${paths}
        </svg>
        <div class="donut-center">
          <strong>${esc(String(pct))}%</strong>
          <span>engaged</span>
        </div>
      </div>
      <ul class="donut-legend">
        <li><i style="background:#6366f1"></i> Engaged <b>${esc(engaged.toLocaleString())}</b></li>
        <li><i style="background:#e5e7eb"></i> Unengaged <b>${esc(unengaged.toLocaleString())}</b></li>
        <li class="total">Total members <b>${esc(total.toLocaleString())}</b></li>
      </ul>
    </div>`;
}

function breakdownDonutWidget(title, helper, rows) {
  const data = (rows || []).map((row) => ({
    name: row.label || row.key || "Other",
    value: Number(row.count || 0),
  }));
  const total = data.reduce((a, d) => a + d.value, 0);
  if (!data.length || total === 0) {
    return `
      <div class="bd-widget">
        <div class="widget-hd"><h4>${esc(title)}</h4>${helper ? `<p>${esc(helper)}</p>` : ""}</div>
        <p class="muted inner">Nothing to show yet.</p>
      </div>`;
  }
  const W = 160;
  const H = 160;
  const cx = W / 2;
  const cy = H / 2;
  const vals = data.map((d) => d.value);
  const cols = data.map((_, i) => BREAKDOWN_PALETTE[i % BREAKDOWN_PALETTE.length]);
  const paths = donutFromValues(cx, cy, 72, 48, vals, cols);
  const top = data.slice(0, 6);
  const lis = top
    .map((d, i) => {
      const p = total > 0 ? Math.round((d.value / total) * 100) : 0;
      const c = cols[i % cols.length];
      return `<li><i style="background:${c}"></i><span>${esc(d.name)}</span><b>${esc(d.value.toLocaleString())} <span class="pct">(${p}%)</span></b></li>`;
    })
    .join("");
  const more =
    data.length > 6
      ? `<li class="more">+${data.length - 6} more</li>`
      : "";
  return `
    <div class="bd-widget">
      <div class="widget-hd"><h4>${esc(title)}</h4>${helper ? `<p>${esc(helper)}</p>` : ""}</div>
      <div class="bd-body">
        <div class="donut-svg-wrap small">
          <svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${W} ${H}" width="130" height="130">
            ${paths}
          </svg>
          <div class="donut-center small">
            <strong>${esc(total.toLocaleString())}</strong>
            <span>total</span>
          </div>
        </div>
        <ul class="bd-list">${lis}${more}</ul>
      </div>
    </div>`;
}

function kpiCards(summary, currency) {
  if (!summary) return "";
  const rows = [
    [
      "Pipeline influenced",
      formatWorkspaceCurrency(summary.pipeline_influenced || 0, currency),
      summary.pipeline_growth,
      "Expected revenue on events with activity",
    ],
    [
      "Leads captured",
      Number(summary.leads_captured || 0).toLocaleString(),
      summary.leads_growth,
      "In selected period & filters",
    ],
    [
      "Card views",
      Number(summary.card_views || 0).toLocaleString(),
      summary.views_growth,
      "Public profile opens",
    ],
    [
      "Card scans",
      Number(summary.card_scans || 0).toLocaleString(),
      summary.scans_growth,
      "QR scans across members",
    ],
    [
      "Contacts saved",
      Number(summary.contact_downloads || 0).toLocaleString(),
      summary.downloads_growth,
      "Visitors who kept your info",
    ],
    [
      "Link taps",
      Number(summary.link_taps || 0).toLocaleString(),
      summary.taps_growth,
      "Link clicks on public cards",
    ],
    [
      "Active members",
      Number(summary.active_members || 0).toLocaleString(),
      summary.active_members_growth,
      "Captured or tracked activity",
    ],
    [
      "Events run",
      Number(summary.events_run || 0).toLocaleString(),
      summary.events_growth,
      "Events active in the window",
    ],
  ];
  return rows
    .map(([title, value, growth, subtitle], idx) => {
      const st = KPI_STYLES[idx % KPI_STYLES.length];
      const gStr =
        growth != null && growth !== "" ? String(growth) : "—";
      const gNeg = typeof growth === "string" && growth.trim().startsWith("-");
      const gCls = gNeg ? "kpi-growth down" : "kpi-growth";
      return `
    <div class="kpi-card" style="border-left:4px solid ${st.accent};background:${st.tint};">
      <div class="kpi-title">${esc(title)}</div>
      <div class="kpi-value">${esc(value)}</div>
      <div class="kpi-subtitle">${esc(subtitle)}</div>
      <div class="${gCls}">${esc(gStr)} <span class="vs">vs prior period</span></div>
    </div>`;
    })
    .join("");
}

function seriesDetailTable(series) {
  if (!series?.labels?.length) return "";
  const { labels, leads, views, scans, downloads, taps } = series;
  const maxRows = 24;
  const n = labels.length;
  const step = n > maxRows ? Math.ceil(n / maxRows) : 1;
  const body = [];
  for (let i = 0; i < n; i += step) {
    body.push(`<tr>
        <td>${esc(labels[i])}</td>
        <td class="num">${esc(Number(leads?.[i] ?? 0).toLocaleString())}</td>
        <td class="num">${esc(Number(views?.[i] ?? 0).toLocaleString())}</td>
        <td class="num">${esc(Number(scans?.[i] ?? 0).toLocaleString())}</td>
        <td class="num">${esc(Number(downloads?.[i] ?? 0).toLocaleString())}</td>
        <td class="num">${esc(Number(taps?.[i] ?? 0).toLocaleString())}</td>
      </tr>`);
  }
  if (n > maxRows) {
    body.push(
      `<tr class="note"><td colspan="6">Showing every ${step}${step > 1 ? "th" : ""} day (${body.length} rows of ${n} days).</td></tr>`,
    );
  }
  return `
    <table class="data-table subtle">
      <thead>
        <tr>
          <th>Day</th>
          <th>Leads</th>
          <th>Views</th>
          <th>Scans</th>
          <th>Contacts</th>
          <th>Taps</th>
        </tr>
      </thead>
      <tbody>${body.join("")}</tbody>
    </table>`;
}

function eventsTable(eventsData, currency) {
  const rows = eventsData?.results || eventsData?.data || [];
  if (!rows.length) {
    return "<p class=\"muted\">No events in this view.</p>";
  }
  const body = rows
    .map((r) => {
      const goal =
        r.goal_pct != null && r.goal_pct !== ""
          ? `${esc(String(r.goal_pct))}%`
          : "—";
      return `<tr>
        <td>${esc(r.name)}</td>
        <td>${esc(r.status)}</td>
        <td>${esc(r.start_date || "—")}</td>
        <td class="num">${esc(Number(r.leads_count ?? 0).toLocaleString())}</td>
        <td class="num">${goal}</td>
        <td class="num">${esc(formatWorkspaceCurrency(r.pipeline ?? 0, currency))}</td>
      </tr>`;
    })
    .join("");
  return `
    <table class="data-table">
      <thead>
        <tr>
          <th>Event</th>
          <th>Status</th>
          <th>Start</th>
          <th>Leads</th>
          <th>Goal %</th>
          <th>Pipeline</th>
        </tr>
      </thead>
      <tbody>${body}</tbody>
    </table>`;
}

function membersTable(membersData) {
  const rows = membersData?.results || membersData?.data || [];
  if (!rows.length) {
    return "<p class=\"muted\">No members in this view.</p>";
  }
  const body = rows
    .map(
      (r) => `<tr>
      <td>${esc(r.name)}</td>
      <td>${esc(r.team_name || "—")}</td>
      <td class="num">${esc(Number(r.leads_count ?? 0).toLocaleString())}</td>
      <td class="num">${esc(Number(r.views_count ?? 0).toLocaleString())}</td>
      <td class="num">${esc(Number(r.scans_count ?? 0).toLocaleString())}</td>
      <td class="num">${esc(Number(r.downloads_count ?? 0).toLocaleString())}</td>
      <td class="num">${esc(Number(r.taps_count ?? 0).toLocaleString())}</td>
      <td>${r.engaged ? "Yes" : "—"}</td>
    </tr>`,
    )
    .join("");
  return `
    <table class="data-table">
      <thead>
        <tr>
          <th>Member</th>
          <th>Team</th>
          <th>Leads</th>
          <th>Views</th>
          <th>Scans</th>
          <th>Saves</th>
          <th>Taps</th>
          <th>Active</th>
        </tr>
      </thead>
      <tbody>${body}</tbody>
    </table>`;
}

function performersTable(performersData) {
  const rows = performersData?.results || performersData?.data || [];
  if (!rows.length) {
    return "<p class=\"muted\">No top performers in this window.</p>";
  }
  const body = rows
    .map(
      (r, i) => `<tr>
      <td class="num">${i + 1}</td>
      <td>${esc(r.name)}</td>
      <td>${esc(r.role || "—")}</td>
      <td class="num">${esc(Number(r.leads_count ?? 0).toLocaleString())}</td>
      <td class="num">${esc(Number(r.scans_count ?? 0).toLocaleString())}</td>
      <td class="num">${esc(Number(r.total_count ?? (r.leads_count || 0) + (r.scans_count || 0)).toLocaleString())}</td>
    </tr>`,
    )
    .join("");
  return `
    <table class="data-table">
      <thead>
        <tr>
          <th>#</th>
          <th>Member</th>
          <th>Role</th>
          <th>Leads</th>
          <th>Scans</th>
          <th>Total</th>
        </tr>
      </thead>
      <tbody>${body}</tbody>
    </table>`;
}

function activityTable(activityData) {
  const rows = activityData?.results || activityData?.data || [];
  const slice = rows.slice(0, 50);
  if (!slice.length) {
    return "<p class=\"muted\">No recent activity.</p>";
  }
  const body = slice
    .map(
      (r) => `<tr>
      <td>${esc(fmtTime(r.at))}</td>
      <td>${esc(r.title)}</td>
      <td>${esc(r.subtitle || "—")}</td>
      <td>${esc(r.user?.name || "—")}</td>
    </tr>`,
    )
    .join("");
  return `
    <table class="data-table compact">
      <thead>
        <tr>
          <th>When</th>
          <th>Activity</th>
          <th>Detail</th>
          <th>User</th>
        </tr>
      </thead>
      <tbody>${body}</tbody>
    </table>`;
}

export function buildInsightsPrintHtml({
  workspaceName,
  generatedAt,
  periodLabel,
  filters,
  currency,
  summary,
  series,
  breakdowns,
  eventsData,
  membersData,
  activityData,
  performersData,
}) {
  const meta = [
    `<div><strong>Period</strong> ${esc(periodLabel)}</div>`,
    `<div><strong>Event</strong> ${esc(filters?.event)}</div>`,
    `<div><strong>Team</strong> ${esc(filters?.team)}</div>`,
    `<div><strong>Member</strong> ${esc(filters?.member)}</div>`,
  ].join("");

  const activitySvg = stackedActivitySvg(series);
  const hasActivity = Boolean(activitySvg);

  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8"/>
  <title>${esc(workspaceName || "Insights")} — Insights</title>
  <style>
    @page { size: A4 portrait; margin: 11mm; }
    html {
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    * { box-sizing: border-box; }
    body {
      font-family: ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
      font-size: 11px;
      line-height: 1.45;
      color: #111827;
      margin: 0;
      padding: 0;
      -webkit-print-color-adjust: exact !important;
      print-color-adjust: exact !important;
    }
    h1 { font-size: 20px; margin: 0 0 6px; font-weight: 700; break-after: avoid; page-break-after: avoid; }
    .muted { color: #6b7280; margin: 6px 0; }
    .meta { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 6px 16px; margin: 12px 0 16px; break-inside: avoid; page-break-inside: avoid; }
    .meta strong { color: #374151; }
    .kpi-grid {
      display: grid;
      grid-template-columns: repeat(4, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 18px;
      break-inside: auto;
      page-break-inside: auto;
    }
    .kpi-card {
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      padding: 12px 14px;
      break-inside: avoid;
      page-break-inside: avoid;
      box-shadow: 0 1px 2px rgba(0,0,0,0.04);
    }
    .kpi-title { font-size: 10px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: #4b5563; margin-bottom: 6px; }
    .kpi-value { font-size: 18px; font-weight: 700; color: #111827; }
    .kpi-subtitle { font-size: 10px; color: #6b7280; margin-top: 4px; }
    .kpi-growth { font-size: 11px; font-weight: 600; color: #059669; margin-top: 8px; }
    .kpi-growth.down { color: #dc2626; }
    .kpi-growth .vs { font-weight: 400; color: #9ca3af; }
    h2 {
      font-size: 15px;
      font-weight: 700;
      margin: 18px 0 10px;
      padding-bottom: 6px;
      border-bottom: 2px solid #e5e7eb;
      break-after: avoid;
      page-break-after: avoid;
      color: #111827;
    }
    h2:first-of-type { margin-top: 6px; }
    .widget {
      border: 1px solid #e5e7eb;
      border-radius: 14px;
      overflow: hidden;
      margin-bottom: 14px;
      background: #fff;
      break-inside: auto;
      page-break-inside: auto;
    }
    .widget-hd {
      padding: 12px 14px;
      background: linear-gradient(90deg, #f8fafc 0%, #ffffff 100%);
      border-bottom: 1px solid #f3f4f6;
      break-after: avoid;
      page-break-after: avoid;
    }
    .widget-hd h3 { margin: 0; font-size: 14px; font-weight: 600; color: #111827; }
    .widget-hd p { margin: 4px 0 0; font-size: 11px; color: #6b7280; }
    .widget-bd { padding: 12px 14px 14px; }
    .chart-legend {
      display: flex;
      flex-wrap: wrap;
      gap: 8px 14px;
      margin-top: 10px;
      font-size: 10px;
      color: #374151;
    }
    .chart-legend .lg-item { display: inline-flex; align-items: center; gap: 6px; }
    .chart-legend i {
      width: 10px; height: 10px; border-radius: 999px;
      display: inline-block;
    }
    .split-2 {
      display: grid;
      grid-template-columns: 1fr 1fr;
      gap: 12px;
      margin-bottom: 14px;
      align-items: start;
    }
    @media print {
      .split-2 { break-inside: auto; }
    }
    .bd-row {
      display: grid;
      grid-template-columns: repeat(3, minmax(0, 1fr));
      gap: 10px;
      margin-bottom: 14px;
    }
    .bd-widget {
      border: 1px solid #e5e7eb;
      border-radius: 12px;
      overflow: hidden;
      background: #fff;
      break-inside: avoid;
      page-break-inside: avoid;
    }
    .bd-widget .widget-hd { padding: 10px 12px; }
    .bd-widget .widget-hd h4 { margin: 0; font-size: 12px; font-weight: 600; }
    .bd-widget .widget-hd p { margin: 3px 0 0; font-size: 10px; color: #6b7280; }
    .bd-body { display: flex; gap: 10px; padding: 10px 12px; align-items: flex-start; }
    .bd-list { list-style: none; margin: 0; padding: 0; flex: 1; font-size: 10px; }
    .bd-list li { display: flex; align-items: center; justify-content: space-between; gap: 6px; padding: 4px 0; border-bottom: 1px solid #f3f4f6; }
    .bd-list i { width: 8px; height: 8px; border-radius: 99px; flex-shrink: 0; }
    .bd-list .pct { color: #9ca3af; font-weight: 400; }
    .bd-list .more { color: #9ca3af; border: none; }
    .bd-widget .inner { padding: 12px; }
    .donut-widget { display: flex; gap: 16px; align-items: center; flex-wrap: wrap; }
    .donut-svg-wrap { position: relative; flex-shrink: 0; }
    .donut-svg-wrap.small { width: 130px; }
    .donut-center {
      position: absolute;
      left: 50%;
      top: 50%;
      transform: translate(-50%, -50%);
      text-align: center;
      pointer-events: none;
    }
    .donut-center strong { display: block; font-size: 22px; color: #111827; }
    .donut-center span { font-size: 10px; color: #6b7280; }
    .donut-center.small strong { font-size: 17px; }
    .donut-legend { list-style: none; margin: 0; padding: 0; font-size: 11px; }
    .donut-legend li { display: flex; align-items: center; gap: 8px; margin-bottom: 6px; }
    .donut-legend i { width: 10px; height: 10px; border-radius: 99px; }
    .donut-legend .total { margin-top: 8px; padding-top: 8px; border-top: 1px solid #e5e7eb; color: #374151; }
    .data-table {
      width: 100%;
      border-collapse: collapse;
      font-size: 10px;
      margin-top: 8px;
      margin-bottom: 6px;
    }
    .data-table.subtle th { background: #f9fafb; }
    .data-table.compact { font-size: 9px; }
    .data-table th, .data-table td {
      border: 1px solid #e5e7eb;
      padding: 5px 6px;
      text-align: left;
      vertical-align: top;
    }
    .data-table th {
      background: #eef2ff;
      color: #3730a3;
      font-weight: 600;
    }
    .data-table tbody tr { break-inside: avoid; page-break-inside: avoid; }
    .data-table tr.note td { font-style: italic; color: #6b7280; background: #fafafa; }
    .data-table thead { display: table-header-group; }
    .data-table .num { text-align: right; font-variant-numeric: tabular-nums; }
    @media screen {
      body { padding: 16px; max-width: 210mm; margin: 0 auto; }
    }
  </style>
</head>
<body>
  <h1>${esc(workspaceName || "Workspace")} — Insights</h1>
  <p class="muted">Generated ${esc(fmtTime(generatedAt))}</p>
  <div class="meta">${meta}</div>

  <h2>Key metrics</h2>
  <div class="kpi-grid">${kpiCards(summary, currency)}</div>

  <h2>Activity over time</h2>
  <div class="widget">
    <div class="widget-hd">
      <h3>Activity over time</h3>
      <p>Daily leads, views, scans, contact saves and link taps (stacked).</p>
    </div>
    <div class="widget-bd">
      ${
        hasActivity
          ? `${activitySvg}${chartLegendHtml()}${seriesDetailTable(series)}`
          : `<p class="muted">No activity in this window.</p>`
      }
    </div>
  </div>

  <h2>Team engagement</h2>
  <div class="widget">
    <div class="widget-hd">
      <h3>Team engagement</h3>
      <p>Members with at least one captured lead or tracked card event.</p>
    </div>
    <div class="widget-bd">${engagementDonutBlock(breakdowns)}</div>
  </div>

  <h2>Breakdowns</h2>
  <div class="bd-row">
    ${breakdownDonutWidget("Lead source", "Where leads came from", breakdowns?.lead_source)}
    ${breakdownDonutWidget("Lead status", "Pipeline stages", breakdowns?.lead_status)}
    ${breakdownDonutWidget("Card view source", "How cards were opened", breakdowns?.view_source)}
  </div>

  <h2>Top performers</h2>
  <div class="widget">
    <div class="widget-hd">
      <h3>Top performers</h3>
      <p>Ranked by activity in the selected filters (leads-focused leaderboard).</p>
    </div>
    <div class="widget-bd">${performersTable(performersData)}</div>
  </div>

  <h2>Events</h2>
  ${eventsTable(eventsData, currency)}

  <h2>Members</h2>
  ${membersTable(membersData)}

  <h2>Recent activity</h2>
  <p class="muted">Up to 50 most recent items in this period.</p>
  ${activityTable(activityData)}
</body>
</html>`;
}

export function openInsightsPdfReport(payload) {
  let html;
  try {
    html = buildInsightsPrintHtml(payload);
  } catch (err) {
    console.error("Insights PDF build failed:", err);
    return false;
  }

  const blob = new Blob([html], { type: "text/html;charset=utf-8" });
  const url = URL.createObjectURL(blob);

  const w = window.open(url, "_blank");
  if (!w) {
    URL.revokeObjectURL(url);
    return false;
  }

  const cleanup = () => {
    try {
      URL.revokeObjectURL(url);
    } catch {
      /* ignore */
    }
  };

  const tryPrint = () => {
    try {
      w.focus();
      w.print();
    } catch {
      /* ignore */
    }
  };

  w.addEventListener(
    "load",
    () => {
      tryPrint();
      w.addEventListener("afterprint", cleanup, { once: true });
      setTimeout(cleanup, 120_000);
    },
    { once: true },
  );

  setTimeout(() => {
    try {
      if (w.document?.readyState === "complete") {
        tryPrint();
      }
    } catch {
      /* ignore */
    }
  }, 600);

  return true;
}
