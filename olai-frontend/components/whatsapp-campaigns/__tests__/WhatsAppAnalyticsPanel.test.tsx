import React from "react";
import { render, screen, within } from "@testing-library/react";
import { WhatsAppAnalyticsPanel } from "../WhatsAppAnalyticsPanel";

// The panel gets everything from one SWR call; drive it by swapping what that
// call returns rather than by stubbing the network.
let mockData: any;
let mockError: any;
jest.mock("swr", () => ({
  __esModule: true,
  default: () => ({ data: mockData, error: mockError }),
}));

jest.mock("@/lib/apiClient", () => ({ apiClient: { fetch: jest.fn() } }));

const ANALYTICS = {
  pipeline: {
    total_enrolled: 40,
    active: 7,
    paused: 2,
    waiting: 5,
    completed: 21,
    expired: 3,
    failed: 2,
  },
  overall_metrics: { sent: 120, delivered: 111, read: 98, failed: 9 },
  steps_metrics: [
    {
      id: "s1",
      step_order: 1,
      template_type: "event_invitation",
      metrics: { sent: 40, delivered: 38, read: 33, failed: 2 },
    },
    {
      id: "s2",
      step_order: 2,
      template_type: "registration_confirmation",
      metrics: { sent: 30, delivered: 29, read: 25, failed: 1 },
    },
  ],
};

const OUTCOMES = {
  opted_out: 4,
  rsvp: { accepted: 15, declined: 12, registered: 3, no_response: 9 },
  registered_after_message: 17,
  conversion_pct: 42.5,
  // The registration-campaign half of the payload. The endpoint always returns
  // both; which half is worth showing is the panel's call.
  attended: 22,
  attendance_pct: 55.0,
  checkin_recorded: true,
  pass_delivered: 34,
  reminder_missed: 6,
};

function renderPanel(campaign: any = { id: "c1", trigger_type: "rsvp_accepted" }) {
  // Defaults to an RSVP campaign because most of these assert on the RSVP
  // tiles. A registration campaign is never asked the RSVP question, so it is
  // not shown the answer — see the trigger-specific block at the end.
  return render(
    <WhatsAppAnalyticsPanel campaign={campaign} workspaceId="ws-1" />,
  );
}

beforeEach(() => {
  mockData = ANALYTICS;
  mockError = undefined;
});

describe("WhatsAppAnalyticsPanel", () => {
  it("shows a loading state before the data arrives", () => {
    mockData = undefined;
    renderPanel();
    expect(screen.getByText(/loading analytics/i)).toBeInTheDocument();
  });

  it("shows an error state instead of a half-rendered dashboard", () => {
    mockData = undefined;
    mockError = new Error("boom");
    renderPanel();
    expect(screen.getByText(/failed to load analytics/i)).toBeInTheDocument();
    expect(screen.queryByText(/enrollment pipeline/i)).toBeNull();
  });

  it("renders every pipeline bucket", () => {
    renderPanel();
    for (const label of [
      "Enrolled",
      "Active",
      "Paused",
      "Waiting (RSVP)",
      "Completed",
      "Expired",
      "Failed",
    ]) {
      expect(screen.getAllByText(label).length).toBeGreaterThan(0);
    }
  });

  it("defaults the buckets an older payload omits to zero rather than blank", () => {
    // `waiting` and `expired` were added after the first version of this
    // endpoint; a campaign whose payload predates them must not render an empty
    // tile that reads as "no data".
    const { waiting, expired, ...rest } = ANALYTICS.pipeline;
    mockData = { ...ANALYTICS, pipeline: rest };
    renderPanel();
    const waitingTile = screen.getByText("Waiting (RSVP)").closest("div")!;
    expect(within(waitingTile).getByText("0")).toBeInTheDocument();
  });

  it("names each step by its template, not its internal key", () => {
    renderPanel();
    expect(screen.getByText(/Step 1: Event Invitation & RSVP/)).toBeInTheDocument();
    expect(screen.getByText(/Step 2: Registration Confirmation/)).toBeInTheDocument();
    expect(screen.queryByText(/event_invitation/)).toBeNull();
  });

  it("falls back to the raw template key for a step it does not know", () => {
    mockData = {
      ...ANALYTICS,
      steps_metrics: [
        {
          id: "s9",
          step_order: 9,
          template_type: "some_future_template",
          metrics: { sent: 1, delivered: 1, read: 1, failed: 0 },
        },
      ],
    };
    renderPanel();
    expect(screen.getByText(/Step 9: some_future_template/)).toBeInTheDocument();
  });

  // The panel used to open with message counts, which say what the campaign
  // did rather than what it achieved.
  describe("results", () => {
    it("leads with what the campaign achieved", () => {
      mockData = { ...ANALYTICS, outcomes: OUTCOMES };
      renderPanel();

      const tile = screen.getByText("Registered after messaging").closest("div")!;
      expect(within(tile).getByText("17")).toBeInTheDocument();
      expect(screen.getByText(/42.5% of everyone enrolled/)).toBeInTheDocument();
    });

    it("shows the RSVP split and the opt-outs", () => {
      mockData = { ...ANALYTICS, outcomes: OUTCOMES };
      renderPanel();

      expect(screen.getByText(/12 declined · 9 no reply/)).toBeInTheDocument();
      const optedOut = screen.getByText("Opted out").closest("div")!;
      expect(within(optedOut).getByText("4")).toBeInTheDocument();
    });

    it("says plainly that the attribution is a signal, not proof", () => {
      // Presenting a timing correlation as proven causation is how a dashboard
      // starts lying politely.
      mockData = { ...ANALYTICS, outcomes: OUTCOMES };
      renderPanel();
      expect(screen.getByText(/rather than proof/i)).toBeInTheDocument();
    });

    it("is left out entirely for a payload without outcomes", () => {
      // An older backend must not render an empty Results block.
      mockData = ANALYTICS;
      renderPanel();
      expect(screen.queryByText("Registered after messaging")).toBeNull();
      // The rest of the panel still renders.
      expect(screen.getByText("Enrollment Pipeline")).toBeInTheDocument();
    });

    it("defaults missing outcome fields to zero rather than blank", () => {
      mockData = { ...ANALYTICS, outcomes: { opted_out: 2 } };
      renderPanel();
      const tile = screen.getByText("Registered after messaging").closest("div")!;
      expect(within(tile).getByText("0")).toBeInTheDocument();
    });

    it("offers a drill-down on tiles that have people behind them", () => {
      mockData = { ...ANALYTICS, outcomes: OUTCOMES };
      renderPanel();
      // Four outcome tiles, all non-zero in this fixture.
      expect(screen.getAllByText("See who")).toHaveLength(4);
    });

    it("does not invite a click on a tile with nobody behind it", () => {
      // An empty list is a worse answer than no link.
      mockData = {
        ...ANALYTICS,
        outcomes: {
          opted_out: 0,
          rsvp: { accepted: 0, declined: 0, no_response: 0 },
          registered_after_message: 0,
          conversion_pct: 0,
        },
      };
      renderPanel();
      expect(screen.queryByText("See who")).toBeNull();
    });
  });
});

describe("WhatsAppAnalyticsPanel — each trigger gets its own analytics", () => {
  // A registration campaign is built without an Event Invitation step, so no
  // EventInvitation rows can exist for it. Its RSVP tiles were not "none yet",
  // they were a question the campaign never asked, reported as a zero result.
  const REGISTRATION = { id: "c1", trigger_type: "form_submitted" };

  beforeEach(() => {
    // Outcomes must be present, or the whole Results block is absent and every
    // "the RSVP tile is hidden" assertion below would pass for the wrong reason.
    mockData = { ...ANALYTICS, outcomes: OUTCOMES };
  });

  it("hides the RSVP tiles on a registration campaign", () => {
    renderPanel(REGISTRATION);
    expect(screen.queryByText("RSVP accepted")).toBeNull();
    expect(screen.queryByText("Reached but no reply")).toBeNull();
  });

  it("drops Registered after messaging, which can never count here", () => {
    // A form_submitted campaign enrols people *because* they registered, so the
    // submission always predates the enrolment and registration_outcome — which
    // deliberately only counts submissions dated at or after it — is always 0.
    renderPanel(REGISTRATION);
    expect(screen.queryByText("Registered after messaging")).toBeNull();
  });

  it("asks the question this campaign can actually answer", () => {
    renderPanel(REGISTRATION);
    expect(screen.getByText("Attended")).toBeInTheDocument();
    expect(screen.getByText("Pass delivered")).toBeInTheDocument();
    expect(screen.getByText("Reminder missed")).toBeInTheDocument();
    expect(screen.getByText("Opted out")).toBeInTheDocument();
  });

  it("hides Attended when the event records no check-ins at all", () => {
    // Otherwise an organiser who never scans anybody in reads a hard 0 as
    // "nobody came" — the same trap the RSVP tiles fell into here.
    mockData = {
      ...ANALYTICS,
      outcomes: { ...OUTCOMES, checkin_recorded: false },
    };
    renderPanel(REGISTRATION);
    expect(screen.queryByText("Attended")).toBeNull();
    // The other three still stand.
    expect(screen.getByText("Pass delivered")).toBeInTheDocument();
  });

  it("explains the two registration tiles that are not self-evident", () => {
    renderPanel(REGISTRATION);
    expect(screen.getByText(/its moment had gone by/i)).toBeInTheDocument();
    expect(screen.queryByText(/rather than proof/i)).toBeNull();
  });

  it("drops Waiting (RSVP) from the pipeline too", () => {
    // waiting_for_condition only arises from the step that waits on an RSVP
    // reply, which a registration campaign has not got.
    renderPanel(REGISTRATION);
    expect(screen.queryByText("Waiting (RSVP)")).toBeNull();
    expect(screen.getByText("Enrolled")).toBeInTheDocument();
  });

  it("still shows all of it on an RSVP campaign", () => {
    renderPanel({ id: "c1", trigger_type: "rsvp_accepted" });
    expect(screen.getByText("RSVP accepted")).toBeInTheDocument();
    expect(screen.getByText("Reached but no reply")).toBeInTheDocument();
    expect(screen.getByText("Waiting (RSVP)")).toBeInTheDocument();
  });

  it("treats an unknown trigger as not-RSVP rather than guessing", () => {
    renderPanel({ id: "c1", trigger_type: "manual_enrollment" });
    expect(screen.queryByText("RSVP accepted")).toBeNull();
  });
});
