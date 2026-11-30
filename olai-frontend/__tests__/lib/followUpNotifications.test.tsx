/**
 * Follow-up date + optional time (drives the 1-hour reminder), and links from
 * lead notifications.
 */
import { fireEvent, render, screen } from "@testing-library/react";
import { FollowUpDateTimeInput } from "@/components/leads/follow-up-datetime-input";
import {
  followUpFormValue,
  followUpPayload,
  followUpValueHasTime,
  formatFollowUpDate,
} from "@/lib/leadFieldOptions";
import { getNotificationTargetPath } from "@/lib/notificationTargetPath";

describe("follow-up time helpers", () => {
  test("date-only value is sent at 09:00 without a time", () => {
    const payload = followUpPayload("2026-11-30");
    expect(payload.next_follow_up_date).toBe("2026-11-30T09:00:00");
    expect(payload.follow_up_has_time).toBe(false);
    expect(typeof payload.follow_up_timezone).toBe("string");
  });

  test("value with a time is sent with the time and its zone", () => {
    const zone = Intl.DateTimeFormat().resolvedOptions().timeZone;
    expect(followUpPayload("2026-11-30T14:30")).toEqual({
      next_follow_up_date: "2026-11-30T14:30:00",
      follow_up_has_time: true,
      follow_up_timezone: zone,
    });
  });

  test("empty value clears the follow-up", () => {
    expect(followUpPayload("")).toEqual({
      next_follow_up_date: null,
      follow_up_has_time: false,
      follow_up_timezone: "",
    });
  });

  test("API value back to the form keeps the time only when one was picked", () => {
    expect(followUpFormValue("2026-11-30T14:30:00Z", true)).toBe("2026-11-30T14:30");
    expect(followUpFormValue("2026-11-30T09:00:00Z", false)).toBe("2026-11-30");
    expect(followUpFormValue(null, true)).toBe("");
  });

  test("display shows the picked time without shifting it", () => {
    expect(formatFollowUpDate("2026-11-30T14:30:00Z")).toBe("Nov 30, 2026");
    expect(formatFollowUpDate("2026-11-30T14:30:00Z", true)).toBe("Nov 30, 2026, 2:30 PM");
    expect(formatFollowUpDate("2026-11-30T09:00:00Z", false)).toBe("Nov 30, 2026");
  });

  test("detects a time in the form value", () => {
    expect(followUpValueHasTime("2026-11-30T14:30")).toBe(true);
    expect(followUpValueHasTime("2026-11-30")).toBe(false);
    expect(followUpValueHasTime("")).toBe(false);
  });
});

describe("FollowUpDateTimeInput", () => {
  test("offers 'Add time' for a date-only follow-up", () => {
    const onChange = jest.fn();
    render(<FollowUpDateTimeInput value="2026-11-30" onChange={onChange} />);
    fireEvent.click(screen.getByRole("button", { name: /add time/i }));
    expect(onChange).toHaveBeenCalledWith("2026-11-30T09:00");
  });

  test("removing the time keeps the date", () => {
    const onChange = jest.fn();
    render(<FollowUpDateTimeInput value="2026-11-30T14:30" onChange={onChange} />);
    expect(screen.queryByRole("button", { name: /add time/i })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /remove follow-up time/i }));
    expect(onChange).toHaveBeenCalledWith("2026-11-30");
  });

  test("no time controls until a date is picked", () => {
    render(<FollowUpDateTimeInput value="" onChange={jest.fn()} />);
    expect(screen.queryByRole("button", { name: /add time/i })).not.toBeInTheDocument();
  });
});

describe("lead notification links", () => {
  const ws = "11111111-1111-1111-1111-111111111111";
  const leadId = "22222222-2222-2222-2222-222222222222";
  const base = {
    category: "lead",
    target_type: "lead",
    target_id: leadId,
    target_url: `/events/${ws}/leads/taylor-lead`,
  };

  test("follow-up notifications open the lead with its follow-up in view", () => {
    for (const verb of ["follow_up_reminder", "follow_up_scheduled"]) {
      expect(getNotificationTargetPath(ws, { ...base, verb })).toBe(
        `/events/${ws}/leads/${leadId}?focus=follow-up`,
      );
    }
  });

  test("assignment and other lead notifications open the lead", () => {
    for (const verb of ["assigned_to_you", "status_changed", undefined]) {
      expect(getNotificationTargetPath(ws, { ...base, verb })).toBe(
        `/events/${ws}/leads/${leadId}`,
      );
    }
  });
});
