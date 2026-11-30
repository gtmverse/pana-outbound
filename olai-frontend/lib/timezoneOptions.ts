/**
 * IANA timezone options from countries-and-timezones (IANA tz database).
 */

import {
  getAllTimezones,
  getCountryForTimezone,
  getTimezone,
} from "countries-and-timezones";

export type TimezoneOption = {
  value: string;
  label: string;
  offsetMinutes: number;
  offsetLabel: string;
  countryName?: string;
  searchText: string;
};

export const DEFAULT_TIMEZONE = "UTC";

function getOffsetMinutesForTimezone(timeZone: string, date = new Date()): number {
  try {
    const formatter = new Intl.DateTimeFormat("en-US", {
      timeZone,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
      hour12: false,
    });
    const parts = formatter.formatToParts(date);
    const get = (type: string) =>
      Number(parts.find((part) => part.type === type)?.value ?? "0");

    const asUTC = Date.UTC(
      get("year"),
      get("month") - 1,
      get("day"),
      get("hour"),
      get("minute"),
      get("second"),
    );

    return Math.round((asUTC - date.getTime()) / 60000);
  } catch {
    return 0;
  }
}

export function formatOffsetLabel(minutes: number): string {
  const sign = minutes >= 0 ? "+" : "-";
  const abs = Math.abs(minutes);
  const hours = Math.floor(abs / 60);
  const mins = abs % 60;
  return `UTC${sign}${String(hours).padStart(2, "0")}:${String(mins).padStart(2, "0")}`;
}

function buildTimezoneOption(name: string): TimezoneOption {
  const offsetMinutes = getOffsetMinutesForTimezone(name);
  const offsetLabel = formatOffsetLabel(offsetMinutes);
  const country = getCountryForTimezone(name);
  const countryName = country?.name;

  return {
    value: name,
    offsetMinutes,
    offsetLabel,
    countryName,
    label: countryName
      ? `(${offsetLabel}) ${name} — ${countryName}`
      : `(${offsetLabel}) ${name}`,
    searchText: `${name} ${offsetLabel} ${countryName ?? ""}`.toLowerCase(),
  };
}

function buildTimezoneOptions(): TimezoneOption[] {
  const names = new Set(Object.keys(getAllTimezones()));
  names.add(DEFAULT_TIMEZONE);

  return [...names]
    .map((name) => buildTimezoneOption(name))
    .sort(
      (a, b) =>
        a.offsetMinutes - b.offsetMinutes || a.value.localeCompare(b.value),
    );
}

export const TIMEZONE_OPTIONS: TimezoneOption[] = buildTimezoneOptions();

const BY_VALUE = new Map(
  TIMEZONE_OPTIONS.map((option) => [option.value, option]),
);

export function getTimezoneOption(value: string): TimezoneOption | undefined {
  return BY_VALUE.get(value);
}

export function getTimezoneOptionOrFallback(value: string): TimezoneOption {
  const known = getTimezoneOption(value);
  if (known) return known;

  if (getTimezone(value)) {
    return buildTimezoneOption(value);
  }

  return {
    value,
    offsetMinutes: getOffsetMinutesForTimezone(value),
    offsetLabel: formatOffsetLabel(getOffsetMinutesForTimezone(value)),
    label: value,
    searchText: value.toLowerCase(),
  };
}

export function matchesTimezoneSearch(
  option: TimezoneOption,
  query: string,
): boolean {
  const q = query.trim().toLowerCase();
  if (!q) return true;
  return option.searchText.includes(q);
}
