import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { WhatsAppSequenceBuilder } from "../WhatsAppSequenceBuilder";
import { apiClient } from "@/lib/apiClient";

// The builder reads its steps through SWR; feed them in directly so each test
// renders a known sequence without touching the network.
let mockSteps: any[] = [];
jest.mock("swr", () => ({
  __esModule: true,
  default: () => ({ data: mockSteps, mutate: jest.fn() }),
  mutate: jest.fn(),
}));

jest.mock("@/lib/apiClient", () => ({
  apiClient: { fetch: jest.fn(), post: jest.fn(), patch: jest.fn(), delete: jest.fn() },
}));

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
}));

const FULL_SEQUENCE = [
  { id: "s1", step_order: 1, template_type: "event_invitation", delay_days: 0, delay_hours: 0, delay_minutes: 0, delay_anchor: "previous_step", wait_for_condition: null },
  { id: "s2", step_order: 2, template_type: "registration_confirmation", delay_days: 0, delay_hours: 0, delay_minutes: 0, delay_anchor: "previous_step", wait_for_condition: "rsvp_accepted" },
  { id: "s3", step_order: 3, template_type: "pre_event_reminder", delay_days: 1, delay_hours: 0, delay_minutes: 0, delay_anchor: "before_event_start", wait_for_condition: null },
  { id: "s4", step_order: 4, template_type: "post_event_thank_you", delay_days: 0, delay_hours: 2, delay_minutes: 0, delay_anchor: "after_event_end", wait_for_condition: null },
];

function renderBuilder(campaign: any = { id: "c1", trigger_type: "rsvp_accepted" }) {
  return render(
    <WhatsAppSequenceBuilder campaign={campaign} workspaceId="ws-1" canManage />,
  );
}

beforeEach(() => {
  mockSteps = FULL_SEQUENCE;
});

describe("WhatsAppSequenceBuilder — the flow is fixed", () => {
  // A campaign is created with its full set of steps in the right order, and
  // each of the four templates is usable once, so editing the shape of the
  // sequence only ever produced a broken campaign.
  it("offers no way to add a step", () => {
    renderBuilder();
    expect(screen.queryByRole("button", { name: /add whatsapp step/i })).toBeNull();
  });

  it("offers no way to delete a step", () => {
    renderBuilder();
    expect(screen.queryByRole("button", { name: /delete step/i })).toBeNull();
  });

  it("offers no way to reorder steps", () => {
    renderBuilder();
    expect(screen.queryByRole("button", { name: /move earlier/i })).toBeNull();
    expect(screen.queryByRole("button", { name: /move later/i })).toBeNull();
  });

  it("shows every step in step_order", () => {
    renderBuilder();
    const labels = screen
      .getAllByText(/Event Invitation & RSVP|Registration Confirmation|Pre-Event Reminder|Post-Event Thank You/)
      .map((n) => n.textContent);
    // The invitation opens the sequence — everything after it is gated on the
    // RSVP it asks for, so it appearing later means the flow thanks people
    // before it invites them.
    expect(labels[0]).toMatch(/Event Invitation & RSVP/);
  });
});

describe("WhatsAppSequenceBuilder — template is read-only", () => {
  it("renders the template as text, not a picker", () => {
    renderBuilder();
    // Selecting a step opens the config panel; the Start card is selected by
    // default, so assert on the list label that is always present.
    expect(screen.queryByRole("combobox", { name: /template/i })).toBeNull();
  });

  it("says why, once a step's panel is open", () => {
    // A read-only Template field with no explanation beside it reads as a bug.
    renderBuilder();
    fireEvent.click(screen.getByText("Registration Confirmation"));
    expect(screen.getByText(/approved by Meta/i)).toBeInTheDocument();
    expect(screen.getByText(/edit when each one is sent/i)).toBeInTheDocument();
  });

  it("keeps the note off the start panel", () => {
    // Nothing on the Start card is a Meta template, so the note has nothing to
    // explain there.
    renderBuilder();
    expect(screen.queryByText(/approved by Meta/i)).toBeNull();
  });
});

describe("WhatsAppSequenceBuilder — start card wording", () => {
  it.each([
    ["rsvp_accepted", "RSVP Accepted"],
    ["form_submitted", "Registration form submitted"],
    ["manual_enrollment", "People you enrol manually"],
    ["event_scheduled", "Event scheduled"],
  ])("describes the %s trigger", (trigger, expected) => {
    renderBuilder({ id: "c1", trigger_type: trigger });
    // The wording appears twice — on the Start card and in the panel beside it.
    // Asserting on both keeps the two from drifting apart.
    expect(screen.getAllByText(expected)).toHaveLength(2);
  });

  it("falls back to the audience wording for an unknown trigger", () => {
    renderBuilder({ id: "c1", trigger_type: "audience" });
    expect(screen.getAllByText("Configured on Audience")).toHaveLength(2);
  });
});

describe("WhatsAppSequenceBuilder — the wait is editable in the flow", () => {
  // The flow used to state the wait and send you to the detail panel to change
  // it, so the number you read was never the number you could touch. These
  // cover the inputs the email builder has had all along.
  const patch = () => (apiClient as any).patch as jest.Mock;

  beforeEach(() => {
    patch().mockClear();
    patch().mockResolvedValue({});
  });

  it("puts day, hour and minute inputs on every delay-bearing step", () => {
    renderBuilder();
    // s3 (pre-event reminder) and s4 (thank-you). The invitation and the
    // confirmation fire on arrival, so neither offers a delay to set.
    expect(screen.getAllByLabelText("Wait days")).toHaveLength(2);
    expect(screen.getAllByLabelText("Wait hours")).toHaveLength(2);
    expect(screen.getAllByLabelText("Wait minutes")).toHaveLength(2);
  });

  it("states the wait for a step that fires on arrival, rather than offering inputs", () => {
    mockSteps = [FULL_SEQUENCE[0]];
    renderBuilder();
    expect(screen.queryByLabelText("Wait days")).toBeNull();
    expect(screen.getByText("Immediately")).toBeInTheDocument();
  });

  it("saves the new wait on blur", async () => {
    renderBuilder();
    const days = screen.getAllByLabelText("Wait days")[0];
    fireEvent.change(days, { target: { value: "3" } });
    // Wrapped because commit awaits the PATCH and then clears its saving flag —
    // an unwrapped blur leaves that second update outside act().
    await act(async () => {
      fireEvent.blur(days);
    });

    expect(patch()).toHaveBeenCalledWith(
      "/v1/ws-1/whatsapp-campaigns/c1/steps/s3/",
      { delay_days: 3, delay_hours: 0, delay_minutes: 0 },
    );
  });

  it("does not save when the number is left as it was", () => {
    renderBuilder();
    // s3 already waits 1 day; re-entering it is not an edit.
    const days = screen.getAllByLabelText("Wait days")[0];
    fireEvent.change(days, { target: { value: "1" } });
    fireEvent.blur(days);
    expect(patch()).not.toHaveBeenCalled();
  });

  it("reads a cleared box as zero rather than sending NaN", async () => {
    renderBuilder();
    const days = screen.getAllByLabelText("Wait days")[0];
    fireEvent.change(days, { target: { value: "" } });
    await act(async () => {
      fireEvent.blur(days);
    });
    expect(patch()).toHaveBeenCalledWith(
      "/v1/ws-1/whatsapp-campaigns/c1/steps/s3/",
      { delay_days: 0, delay_hours: 0, delay_minutes: 0 },
    );
  });

  it("names what an event-anchored wait counts from", () => {
    renderBuilder();
    // "1d 0h" beside a reminder reads as "in a day". It is a day *before the
    // event*, and the difference is a reminder arriving after the event.
    expect(screen.getAllByText("before event start").length).toBeGreaterThan(0);
    expect(screen.getAllByText("after event end").length).toBeGreaterThan(0);
  });

  it("falls back to a read-only summary for someone who cannot manage", () => {
    render(
      <WhatsAppSequenceBuilder
        campaign={{ id: "c1", trigger_type: "rsvp_accepted" }}
        workspaceId="ws-1"
        canManage={false}
      />,
    );
    expect(screen.queryByLabelText("Wait days")).toBeNull();
    expect(screen.getByText("1d 0h 0m before event start")).toBeInTheDocument();
  });
});

describe("WhatsAppSequenceBuilder — the wait is edited in one place", () => {
  it("states the wait in the detail panel instead of offering a second set of inputs", () => {
    // Two controls for one value is how they drift. The flow owns the editing;
    // the panel has the room to explain, so it keeps the sentence.
    renderBuilder();
    fireEvent.click(screen.getByText("Pre-Event Reminder"));

    expect(screen.getByText(/edit this in the flow on the left/i)).toBeInTheDocument();
    // Six inputs: three each for the two delay-bearing steps in the flow, and
    // none in the panel that just opened.
    expect(
      document.querySelectorAll('input[type="number"]'),
    ).toHaveLength(6);
  });

  it("keeps the missing-event-date warning, which is said nowhere else", () => {
    // An event-anchored step with no event date quietly counts from the
    // previous message instead, so a reminder set for the day before the event
    // fires whenever the last message happened to go out.
    renderBuilder();
    fireEvent.click(screen.getByText("Pre-Event Reminder"));
    expect(screen.getByText(/falls back to counting from the previous message/i)).toBeInTheDocument();
  });

  it("does not warn about the event date on a step that is not anchored to it", () => {
    renderBuilder();
    fireEvent.click(screen.getByText("Event Invitation & RSVP"));
    expect(screen.queryByText(/falls back to counting/i)).toBeNull();
  });
});

describe("WhatsAppSequenceBuilder — Start panel audience shortcut", () => {
  it("offers a way through to the Audience tab", () => {
    // The panel already tells you to change who joins on the Audience tab, then
    // used to leave you to go and find it.
    const onOpenAudience = jest.fn();
    render(
      <WhatsAppSequenceBuilder
        campaign={{ id: "c1", trigger_type: "rsvp_accepted" }}
        workspaceId="ws-1"
        canManage
        onOpenAudience={onOpenAudience}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /edit audience/i }));
    expect(onOpenAudience).toHaveBeenCalledTimes(1);
  });

  it("hides the button when there is nowhere to send you", () => {
    renderBuilder();
    expect(screen.queryByRole("button", { name: /edit audience/i })).toBeNull();
  });
});

describe("WhatsAppSequenceBuilder — warns when a wait is already unreachable", () => {
  // "3 days before" on an event 1 day away is not sent late, it is dropped:
  // step_window_missed skips it and the sequence moves on. Nothing said so.
  const EVENT_IN_A_DAY = {
    start_datetime: new Date(Date.now() + 24 * 3600 * 1000).toISOString(),
  };

  function renderWithEvent(event: any) {
    return render(
      <WhatsAppSequenceBuilder
        campaign={{ id: "c1", trigger_type: "rsvp_accepted" }}
        workspaceId="ws-1"
        canManage
        event={event}
      />,
    );
  }

  it("flags a reminder whose moment has gone by", () => {
    // s3 waits 1 day before start, and the event is 1 day away — the moment is
    // now or just past.
    mockSteps = [
      { ...FULL_SEQUENCE[2], delay_days: 3 },
    ];
    renderWithEvent(EVENT_IN_A_DAY);
    expect(screen.getAllByText(/already passed/i).length).toBeGreaterThan(0);
  });

  it("stays quiet when the wait still fits", () => {
    mockSteps = [{ ...FULL_SEQUENCE[2], delay_days: 0, delay_hours: 1 }];
    renderWithEvent(EVENT_IN_A_DAY);
    expect(screen.queryByText(/already passed/i)).toBeNull();
  });

  it("stays quiet when there is no event date to judge against", () => {
    // It never guesses — an event with no date falls back to counting from the
    // previous message, which cannot be missed.
    mockSteps = [{ ...FULL_SEQUENCE[2], delay_days: 3 }];
    renderWithEvent(undefined);
    expect(screen.queryByText(/already passed/i)).toBeNull();
  });

  it("never flags a thank-you, which is still a thank-you late", () => {
    mockSteps = [{ ...FULL_SEQUENCE[3], delay_days: 99 }];
    renderWithEvent(EVENT_IN_A_DAY);
    expect(screen.queryByText(/already passed/i)).toBeNull();
  });

  it("warns as the number is typed, before it is saved", () => {
    mockSteps = [{ ...FULL_SEQUENCE[2], delay_days: 0, delay_hours: 1 }];
    renderWithEvent(EVENT_IN_A_DAY);
    expect(screen.queryByText(/already passed/i)).toBeNull();

    fireEvent.change(screen.getByLabelText("Wait days"), {
      target: { value: "5" },
    });
    expect(screen.getAllByText(/already passed/i).length).toBeGreaterThan(0);
  });
});
