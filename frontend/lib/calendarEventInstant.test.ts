import { workspaceCalendarRange } from "./calendarEventInstant";

function clock(
  value: string,
  timeZone: string,
): string {
  return new Date(value).toLocaleString("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  });
}

describe("workspaceCalendarRange", () => {
  const event = {
    start_date: "2026-10-20",
    end_date: "2026-10-20",
    start_time: "09:00",
    end_time: "17:00",
    timezone: "Asia/Kolkata",
  };

  it("keeps a 9:00 AM India event at 9:00 AM local and 3:30 AM UTC", () => {
    const range = workspaceCalendarRange(event);

    expect(range.allDay).toBe(false);
    expect(range.start).toBe("2026-10-20T09:00:00+05:30");
    expect(range.end).toBe("2026-10-20T17:00:00+05:30");
    expect(clock(range.start as string, "Asia/Kolkata")).toBe("9:00 AM");
    expect(clock(range.end as string, "Asia/Kolkata")).toBe("5:00 PM");
    expect(clock(range.start as string, "UTC")).toBe("3:30 AM");
    expect(clock(range.end as string, "UTC")).toBe("11:30 AM");
  });

  it("prefers the stored absolute instant when the API already derived one", () => {
    const range = workspaceCalendarRange({
      ...event,
      start_datetime: "2026-10-20T03:30:00Z",
      end_datetime: "2026-10-20T11:30:00Z",
    });

    expect(range.start).toBe("2026-10-20T03:30:00Z");
    expect(range.end).toBe("2026-10-20T11:30:00Z");
    expect(clock(range.start as string, "Asia/Kolkata")).toBe("9:00 AM");
    expect(clock(range.end as string, "Asia/Kolkata")).toBe("5:00 PM");
  });

  it("leaves an event with no clock time on its calendar date", () => {
    const range = workspaceCalendarRange({
      start_date: "2026-10-20",
      end_date: "2026-10-21",
      timezone: "Asia/Kolkata",
    });

    expect(range).toEqual({
      start: "2026-10-20",
      end: "2026-10-21",
      allDay: true,
    });
  });
});
