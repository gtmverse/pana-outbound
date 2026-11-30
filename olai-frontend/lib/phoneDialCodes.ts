/**
 * International dial codes for phone UI (E.164-style storage).
 * Built from libphonenumber-js metadata (aligned with ITU / countrycode.org).
 */

import {
  getCountries,
  getCountryCallingCode,
  parsePhoneNumberFromString,
} from "libphonenumber-js/min";
import type { CountryCode } from "libphonenumber-js";

export type DialOption = {
  iso2: CountryCode;
  code: string;
  country: string;
  label: string;
};

const displayNames =
  typeof Intl !== "undefined"
    ? new Intl.DisplayNames(["en"], { type: "region" })
    : null;

/** Regional indicator emoji flag from ISO 3166-1 alpha-2. */
export function isoToFlag(iso2: string): string {
  const upper = iso2.toUpperCase();
  if (!/^[A-Z]{2}$/.test(upper)) return "🏳️";
  return String.fromCodePoint(
    ...[...upper].map((char) => 0x1f1e6 - 65 + char.charCodeAt(0)),
  );
}

function buildDialOptions(): DialOption[] {
  return getCountries()
    .map((iso2) => {
      const code = `+${getCountryCallingCode(iso2)}`;
      const country = displayNames?.of(iso2) ?? iso2;
      return {
        iso2,
        code,
        country,
        label: `${isoToFlag(iso2)} ${country} (${code})`,
      };
    })
    .sort((a, b) => a.country.localeCompare(b.country, "en"));
}

export const PHONE_DIAL_CODES: DialOption[] = buildDialOptions();

export const DEFAULT_PHONE_COUNTRY_ISO: CountryCode = "US";

const BY_ISO = new Map(PHONE_DIAL_CODES.map((option) => [option.iso2, option]));

const BY_CODE = new Map<string, DialOption[]>();
for (const option of PHONE_DIAL_CODES) {
  const list = BY_CODE.get(option.code) ?? [];
  list.push(option);
  BY_CODE.set(option.code, list);
}

const SORTED_BY_CODE_LENGTH = [...PHONE_DIAL_CODES].sort(
  (a, b) => b.code.length - a.code.length,
);

export function getDialOptionByIso(iso2: string): DialOption | undefined {
  return BY_ISO.get(iso2 as CountryCode);
}

export function getDialCodeForIso(iso2: string): string {
  return getDialOptionByIso(iso2)?.code ?? "+1";
}

/** Preferred country for dial codes shared by multiple countries (flag display). */
const PREFERRED_ISO_BY_CODE: Record<string, CountryCode> = {
  "+1": "US",
  "+7": "RU",
  "+39": "IT",
  "+44": "GB",
  "+61": "AU",
  "+212": "MA",
  "+262": "RE",
  "+590": "GP",
  "+599": "CW",
};

/** Best-effort ISO2 for a stored dial code (e.g. "+91" → "IN"). */
export function getIsoForDialCode(code: string): CountryCode {
  const normalized = (code || "").trim();
  const withPlus = normalized.startsWith("+") ? normalized : `+${normalized}`;
  const preferred = PREFERRED_ISO_BY_CODE[withPlus];
  if (preferred) return preferred;
  return BY_CODE.get(withPlus)?.[0]?.iso2 ?? DEFAULT_PHONE_COUNTRY_ISO;
}

/** Parse stored phone into country, dial code, and national digits for the form. */
export function parsePhoneForForm(stored: string): {
  iso2: CountryCode;
  dial: string;
  national: string;
} {
  const raw = (stored || "").trim().replace(/[\s-]/g, "");
  if (!raw) {
    return {
      iso2: DEFAULT_PHONE_COUNTRY_ISO,
      dial: "+1",
      national: "",
    };
  }

  const e164Candidate = raw.startsWith("+") ? raw : `+${raw}`;
  const parsed = parsePhoneNumberFromString(e164Candidate);
  if (parsed?.country) {
    return {
      iso2: parsed.country,
      dial: `+${parsed.countryCallingCode}`,
      national: parsed.nationalNumber,
    };
  }

  for (const { code } of SORTED_BY_CODE_LENGTH) {
    if (e164Candidate.startsWith(code)) {
      const national = e164Candidate.slice(code.length).replace(/\D/g, "");
      const iso2 =
        BY_CODE.get(code)?.[0]?.iso2 ?? DEFAULT_PHONE_COUNTRY_ISO;
      return { iso2, dial: code, national };
    }
  }

  const digitsOnly = raw.replace(/\D/g, "");
  if (digitsOnly.length === 10) {
    return {
      iso2: DEFAULT_PHONE_COUNTRY_ISO,
      dial: "+1",
      national: digitsOnly,
    };
  }
  if (digitsOnly.length === 11 && digitsOnly.startsWith("1")) {
    return {
      iso2: DEFAULT_PHONE_COUNTRY_ISO,
      dial: "+1",
      national: digitsOnly.slice(1),
    };
  }

  if (digitsOnly.length > 0) {
    return {
      iso2: DEFAULT_PHONE_COUNTRY_ISO,
      dial: "+1",
      national: digitsOnly,
    };
  }

  return {
    iso2: DEFAULT_PHONE_COUNTRY_ISO,
    dial: "+1",
    national: "",
  };
}

/** Build value for API: E.164-style string or empty if no national digits. */
export function combinePhoneForApi(dial: string, national: string): string {
  const digits = (national || "").replace(/\D/g, "");
  if (!digits) return "";
  const code = dial.startsWith("+") ? dial : `+${dial}`;
  return `${code}${digits}`;
}

export function combinePhoneForApiFromIso(
  iso2: string,
  national: string,
): string {
  return combinePhoneForApi(getDialCodeForIso(iso2), national);
}
