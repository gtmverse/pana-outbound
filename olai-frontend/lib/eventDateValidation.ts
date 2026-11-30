export type EventDateTimeFields = {
  start_date?: string;
  start_time?: string;
  end_date?: string;
  end_time?: string;
};

export function localDateString(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function localTimeString(date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function parseLocalDateTime(
  dateStr: string,
  timeStr?: string,
): Date | null {
  if (!dateStr?.trim()) return null;
  const [y, mo, d] = dateStr.split("-").map((n) => parseInt(n, 10));
  const [hh, mm] = (timeStr?.trim() || "00:00").split(":").map((n) =>
    parseInt(n, 10),
  );
  if (
    [y, mo, d, hh, mm].some((n) => Number.isNaN(n)) ||
    mo < 1 ||
    mo > 12 ||
    d < 1 ||
    d > 31
  ) {
    return null;
  }
  const dt = new Date(y, mo - 1, d, hh, mm, 0, 0);
  return Number.isNaN(dt.getTime()) ? null : dt;
}

/** Pass through date/time fields — validation is toast + submit only. */
export function normalizeEventDateTimes(
  fields: EventDateTimeFields,
): EventDateTimeFields {
  const {
    start_date = "",
    start_time = "",
    end_date = "",
    end_time = "",
  } = fields;
  return { start_date, start_time, end_date, end_time };
}

export function validateEventDateTimes(
  formData: EventDateTimeFields,
  now = new Date(),
): { ok: boolean; errors: Record<string, string>; message?: string } {
  const errors: Record<string, string> = {};
  const today = localDateString(now);
  const { start_date, start_time, end_date, end_time } = formData;

  const hasAnyDate = Boolean(start_date || end_date);
  if (!hasAnyDate) {
    return { ok: true, errors: {} };
  }

  if (start_date) {
    if (start_date < today) {
      errors.start_date = "Start date cannot be in the past";
    } else if (start_date === today && start_time) {
      const startDt = parseLocalDateTime(start_date, start_time);
      if (startDt && startDt < now) {
        errors.start_time = "Start time cannot be in the past";
      }
    }
  }

  if (end_date) {
    const endDateFloor =
      start_date && start_date > today ? start_date : today;
    if (end_date < endDateFloor) {
      errors.end_date = start_date
        ? "End date cannot be before start date"
        : "End date cannot be in the past";
    } else if (end_date === today && end_time) {
      const endDt = parseLocalDateTime(end_date, end_time);
      if (endDt && endDt < now) {
        errors.end_time = "End time cannot be in the past";
      }
    }
  }

  if (start_date && end_date) {
    const startDt = parseLocalDateTime(start_date, start_time || "00:00");
    const endDt = parseLocalDateTime(end_date, end_time || "23:59");
    if (startDt && endDt && endDt <= startDt) {
      if (end_date === start_date && (start_time || end_time)) {
        errors.end_time = "End time must be after start time";
      } else {
        errors.end_date = "End date and time must be after start date and time";
      }
    }
  }

  if (Object.keys(errors).length > 0) {
    const message =
      errors.end_time ||
      errors.end_date ||
      errors.start_time ||
      errors.start_date ||
      "Please fix the event date and time";
    return { ok: false, errors, message };
  }

  return { ok: true, errors: {} };
}

const DATE_TIME_FIELD_KEYS = [
  "start_date",
  "start_time",
  "end_date",
  "end_time",
] as const;

/** Toast message for the field the user just edited (and related coupled fields). */
export function eventDateTimeChangeToastMessage(
  changedField: string,
  formData: EventDateTimeFields,
  now = new Date(),
): string | undefined {
  const { errors } = validateEventDateTimes(formData, now);
  if (errors[changedField]) return errors[changedField];

  const relatedFields: Record<string, string[]> = {
    start_date: ["start_time", "end_date", "end_time"],
    start_time: ["end_time"],
    end_date: ["end_time"],
    end_time: [],
  };

  for (const key of relatedFields[changedField] || []) {
    if (errors[key]) return errors[key];
  }

  return undefined;
}

export { DATE_TIME_FIELD_KEYS };
