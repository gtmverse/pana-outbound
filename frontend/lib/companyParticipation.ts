export type CompanyParticipation = {
  attend: boolean;
  sponsor_exhibit: boolean;
  speak: boolean;
  sponsor_tier: string;
  booth_number: string;
  session_title: string;
  speaker_name: string;
  session_date: string;
  session_time: string;
  session_location: string;
};

const PARTICIPATION_TEXT_FIELDS = [
  "sponsor_tier",
  "booth_number",
  "session_title",
  "speaker_name",
  "session_date",
  "session_time",
  "session_location",
] as const;

export const PARTICIPATION_MODE_OPTIONS = [
  {
    key: "attend" as const,
    label: "Attending",
    description: "Team members attending without sponsoring or speaking",
  },
  {
    key: "sponsor_exhibit" as const,
    label: "Sponsoring / exhibiting",
    description: "Booth, sponsorship package, or exhibitor presence",
  },
  {
    key: "speak" as const,
    label: "Speaking",
    description: "Presenting a session, panel, or keynote",
  },
];

export function defaultCompanyParticipation(): CompanyParticipation {
  return {
    attend: false,
    sponsor_exhibit: false,
    speak: false,
    sponsor_tier: "",
    booth_number: "",
    session_title: "",
    speaker_name: "",
    session_date: "",
    session_time: "",
    session_location: "",
  };
}

/** Merge API/form state without trimming — safe while the user is typing. */
export function mergeCompanyParticipation(
  raw: CompanyParticipation | null | undefined,
): CompanyParticipation {
  const base = defaultCompanyParticipation();
  if (!raw || typeof raw !== "object") return base;
  const row = raw as Record<string, unknown>;
  const merged = { ...base };
  merged.attend = Boolean(row.attend);
  merged.sponsor_exhibit = Boolean(row.sponsor_exhibit);
  merged.speak = Boolean(row.speak);
  for (const key of PARTICIPATION_TEXT_FIELDS) {
    merged[key] = String(row[key] ?? "");
  }
  return merged;
}

export function normalizeCompanyParticipation(
  raw: unknown,
): CompanyParticipation {
  const merged = mergeCompanyParticipation(
    raw as CompanyParticipation | null | undefined,
  );
  const normalized = { ...merged };
  for (const key of PARTICIPATION_TEXT_FIELDS) {
    normalized[key] = merged[key].trim();
  }
  return normalized;
}

export function hasParticipationMode(
  participation: CompanyParticipation | null | undefined,
): boolean {
  if (!participation) return false;
  return (
    participation.attend ||
    participation.sponsor_exhibit ||
    participation.speak
  );
}

export function participationModeLabels(
  participation: CompanyParticipation | null | undefined,
): string[] {
  const normalized = normalizeCompanyParticipation(participation);
  return PARTICIPATION_MODE_OPTIONS.filter((opt) => normalized[opt.key]).map(
    (opt) => opt.label,
  );
}

export function companyParticipationPayload(
  participation: CompanyParticipation | null | undefined,
): CompanyParticipation {
  return normalizeCompanyParticipation(participation);
}

/** Human-readable session schedule for overview cards. */
export function formatSessionSchedule(
  participation: CompanyParticipation | null | undefined,
  legacySessionTiming?: string,
): string {
  const merged = mergeCompanyParticipation(participation);
  const parts: string[] = [];
  if (merged.session_date) {
    const parsed = new Date(`${merged.session_date}T12:00:00`);
    parts.push(
      Number.isNaN(parsed.getTime())
        ? merged.session_date
        : parsed.toLocaleDateString(undefined, { dateStyle: "medium" }),
    );
  }
  if (merged.session_time) {
    const [hours, minutes] = merged.session_time.split(":");
    const parsed = new Date();
    parsed.setHours(Number(hours), Number(minutes), 0, 0);
    parts.push(
      Number.isNaN(parsed.getTime())
        ? merged.session_time
        : parsed.toLocaleTimeString(undefined, {
            hour: "numeric",
            minute: "2-digit",
          }),
    );
  }
  if (parts.length > 0) {
    return parts.join(" at ");
  }
  return (legacySessionTiming || "").trim();
}
