/**
 * Date presets and inclusive YYYY-MM-DD ranges for the workspace dashboard.
 */

/** @typedef {'all' | 'last7' | 'last30' | 'quarter' | 'year' | 'custom'} DashboardDatePreset */

export function toYmd(d) {
  const x = d instanceof Date ? d : new Date(d);
  const y = x.getFullYear();
  const m = String(x.getMonth() + 1).padStart(2, "0");
  const day = String(x.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function startOfDayFromYmd(ymd) {
  const [y, m, d] = String(ymd).split("-").map(Number);
  return new Date(y, m - 1, d, 0, 0, 0, 0);
}

export function endOfDayFromYmd(ymd) {
  const [y, m, d] = String(ymd).split("-").map(Number);
  return new Date(y, m - 1, d, 23, 59, 59, 999);
}

export function countInclusiveDays(startStr, endStr) {
  const s = startOfDayFromYmd(startStr);
  const e = startOfDayFromYmd(endStr);
  const diff = Math.floor((e - s) / 86400000);
  return diff + 1;
}

/**
 * Previous period of the same length immediately before `startStr`.
 * @returns {{ startStr: string, endStr: string }}
 */
export function previousPeriodRange(startStr, endStr) {
  const days = countInclusiveDays(startStr, endStr);
  const startCurrent = startOfDayFromYmd(startStr);
  const endPrevDate = new Date(startCurrent);
  endPrevDate.setDate(endPrevDate.getDate() - 1);
  const prevEndStr = toYmd(endPrevDate);
  const startPrevDate = new Date(endPrevDate);
  startPrevDate.setDate(startPrevDate.getDate() - (days - 1));
  const prevStartStr = toYmd(startPrevDate);
  return { startStr: prevStartStr, endStr: prevEndStr };
}

/**
 * @param {DashboardDatePreset} preset
 * @param {Date} [refDate]
 * @returns {{ startStr: string, endStr: string }}
 */
export function getPresetRange(preset, refDate = new Date()) {
  const end = new Date(refDate);
  end.setHours(23, 59, 59, 999);
  let start = new Date(refDate);
  start.setHours(0, 0, 0, 0);

  if (preset === "all") {
    start = new Date(2000, 0, 1, 0, 0, 0, 0);
  } else if (preset === "last7") {
    start.setDate(start.getDate() - 6);
  } else if (preset === "last30") {
    start.setDate(start.getDate() - 29);
  } else if (preset === "quarter") {
    const q = Math.floor(refDate.getMonth() / 3);
    start = new Date(refDate.getFullYear(), q * 3, 1, 0, 0, 0, 0);
  } else if (preset === "year") {
    start = new Date(refDate.getFullYear(), 0, 1, 0, 0, 0, 0);
  } else {
    return getPresetRange("last30", refDate);
  }

  return { startStr: toYmd(start), endStr: toYmd(end) };
}

/**
 * @param {DashboardDatePreset} preset
 * @param {string} customStart YYYY-MM-DD
 * @param {string} customEnd YYYY-MM-DD
 */
export function resolveDashboardRange(preset, customStart, customEnd) {
  if (preset === "custom") {
    if (!customStart || !customEnd) {
      const fallback = getPresetRange("last30");
      return { rangeStartStr: fallback.startStr, rangeEndStr: fallback.endStr };
    }
    const a = customStart <= customEnd ? customStart : customEnd;
    const b = customStart <= customEnd ? customEnd : customStart;
    return { rangeStartStr: a, rangeEndStr: b };
  }
  const { startStr, endStr } = getPresetRange(preset);
  return { rangeStartStr: startStr, rangeEndStr: endStr };
}

/** Every calendar day from start through end (inclusive), as YYYY-MM-DD. */
export function eachYmdInRange(startStr, endStr) {
  const out = [];
  const cur = startOfDayFromYmd(startStr);
  const end = startOfDayFromYmd(endStr);
  while (cur <= end) {
    out.push(toYmd(cur));
    cur.setDate(cur.getDate() + 1);
  }
  return out;
}

export function isoToLocalYmd(iso) {
  if (!iso) return "";
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return "";
  return toYmd(t);
}

/**
 * Keep a local YYYY-MM-DD inside the dashboard range so chart buckets always match dayKeys
 * (avoids dropping points when UTC/local midnight pushes the calendar day outside the range).
 */
export function clampYmdToInclusiveRange(ymd, rangeStartStr, rangeEndStr) {
  if (!ymd) return "";
  if (ymd < rangeStartStr) return rangeStartStr;
  if (ymd > rangeEndStr) return rangeEndStr;
  return ymd;
}

/** Event `start_date` is YYYY-MM-DD and falls in [startStr, endStr] inclusive. */
export function eventStartsInYmdRange(event, startStr, endStr) {
  const sd = event?.start_date;
  if (!sd) return false;
  const ymd = String(sd).slice(0, 10);
  return ymd >= startStr && ymd <= endStr;
}
