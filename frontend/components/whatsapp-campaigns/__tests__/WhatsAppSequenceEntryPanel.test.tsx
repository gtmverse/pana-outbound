import React from "react";
import { fireEvent, render, screen, within } from "@testing-library/react";
import {
  WhatsAppSequenceEntryPanel,
  progressLabel,
} from "../WhatsAppSequenceEntryPanel";

// The panel runs several SWR calls at once; key off the cache key so each test
// can set the audience summary and the preview list independently.
let mockSummary: any;
let mockPreview: any;
let mockFilterMatch: any;
jest.mock("swr", () => ({
  __esModule: true,
  default: (key: any) => {
    const k = Array.isArray(key) ? key.join("") : String(key ?? "");
    if (k.includes("wa-audience-filter-preview")) {
      return { data: mockFilterMatch, mutate: jest.fn(), isLoading: false };
    }
    if (k.includes("wa-audience-summary")) {
      return { data: mockSummary, mutate: jest.fn(), isLoading: false };
    }
    if (k.includes("preview-audience")) {
      return { data: mockPreview, mutate: jest.fn(), isLoading: false };
    }
    return { data: undefined, mutate: jest.fn(), isLoading: false };
  },
  mutate: jest.fn(),
}));

// The list picker is the email builder's, and it fetches saved views of its own.
jest.mock("@/components/email-campaigns/CampaignAudienceFilter", () => ({
  CampaignAudienceFilter: () => <div data-testid="audience-filter" />,
}));

jest.mock("@/lib/apiClient", () => ({
  apiClient: {
    fetch: jest.fn(),
    get: jest.fn(),
    post: jest.fn(),
    getWhatsAppCampaignAudienceSummary: jest.fn(),
    enrollWhatsAppCampaignEligible: jest.fn(),
    exportWhatsAppCampaignAudience: jest.fn(),
    enrollWhatsAppCampaignAudience: jest.fn(),
    previewWhatsAppCampaignAudience: jest.fn(),
  },
}));

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: Object.assign(jest.fn(), { success: jest.fn(), error: jest.fn() }),
}));

function renderPanel(campaign: any = { id: "c1", trigger_type: "manual_enrollment", status: "active" }) {
  return render(<WhatsAppSequenceEntryPanel campaign={campaign} workspaceId="ws-1" />);
}

beforeEach(() => {
  mockSummary = { total: 40, enrolled: 25, addable: 15 };
  mockPreview = { results: [] };
  mockFilterMatch = undefined;
});


const RSVP = { id: "c1", trigger_type: "manual_enrollment", status: "active" };
const REGISTRATION = { id: "c1", trigger_type: "form_submitted", status: "active" };

const ENROLLED = {
  id: "l9",
  first_name: "Vicky",
  phone: "919000000009",
  is_enrolled: true,
  enrollment_status: "active",
  current_step_template: "event_invitation",
  preview_status: "Ready",
};

describe("WhatsAppSequenceEntryPanel — how people join (RSVP)", () => {
  // An RSVP audience is chosen rather than derived, so it gets the same two
  // ways in the email builder offers. Trigger is not one of them: a WhatsApp
  // campaign's trigger_type is what makes it an RSVP campaign, so binding a
  // mode switch to it would delete the invitation step.
  it("offers List and Manual, and nothing else", () => {
    renderPanel(RSVP);
    expect(screen.getByRole("button", { name: "List" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Manual" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Trigger" })).toBeNull();
  });

  it("opens on Manual when no list has been chosen", () => {
    renderPanel(RSVP);
    expect(screen.queryByTestId("audience-filter")).toBeNull();
    expect(screen.getByText("Add people")).toBeInTheDocument();
  });

  it("opens on List when the campaign already has one saved", () => {
    // Reopening on an empty picker, beside people the filter already enrolled,
    // reads as the choice having been lost.
    renderPanel({ ...RSVP, audience_filter: { view_id: "v1" } });
    expect(screen.getByTestId("audience-filter")).toBeInTheDocument();
  });

  it("switches between the two", () => {
    renderPanel(RSVP);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(screen.getByTestId("audience-filter")).toBeInTheDocument();
    expect(screen.queryByText("Add people")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Manual" }));
    expect(screen.queryByTestId("audience-filter")).toBeNull();
  });
});

describe("WhatsAppSequenceEntryPanel — List mode", () => {
  it("will not add a list nobody has chosen yet", () => {
    renderPanel(RSVP);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(screen.getByRole("button", { name: /add all/i })).toBeDisabled();
    expect(screen.getByText(/choose a list or a filter/i)).toBeInTheDocument();
  });

  it("says how many match, and lists them", () => {
    mockFilterMatch = {
      count: 2,
      sample: [
        { id: "m1", display_name: "Ada", phone: "919000000001", company: "Acme" },
        { id: "m2", display_name: "Grace", whatsapp_phone: "919000000002" },
      ],
    };
    renderPanel({ ...RSVP, audience_filter: { view_id: "v1" } });

    expect(screen.getByRole("tab", { name: /leads \(2\)/i })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /add all \(2\)/i })).toBeEnabled();
    expect(screen.getByText("Ada")).toBeInTheDocument();
    expect(screen.getByText("919000000002")).toBeInTheDocument();
  });

  it("counts what you ticked", () => {
    mockFilterMatch = {
      count: 2,
      sample: [
        { id: "m1", display_name: "Ada", phone: "919000000001" },
        { id: "m2", display_name: "Grace", phone: "919000000002" },
      ],
    };
    renderPanel({ ...RSVP, audience_filter: { view_id: "v1" } });

    expect(screen.getByRole("button", { name: /add selected \(0\)/i })).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /select ada/i }));
    expect(screen.getByRole("button", { name: /add selected \(1\)/i })).toBeEnabled();
  });
});

// Who is in the campaign now lives behind its own tab.
function openCampaignTab() {
  fireEvent.click(screen.getByRole("tab", { name: /in this campaign/i }));
}

describe("WhatsAppSequenceEntryPanel — the list says what it is showing", () => {
  it("says so when the table is only the first page of the matches", () => {
    // The count is the true total but the table is capped, so "500 matching"
    // above fifty rows read as a bug.
    mockFilterMatch = {
      count: 500,
      sample: [{ id: "m1", display_name: "Ada", phone: "919000000001" }],
    };
    renderPanel({ ...RSVP, audience_filter: { view_id: "v1" } });
    expect(screen.getByText(/showing the first 1/i)).toBeInTheDocument();
    expect(screen.getByText(/all 500/i)).toBeInTheDocument();
  });

  it("does not print the same count twice", () => {
    mockFilterMatch = {
      count: 2,
      sample: [
        { id: "m1", display_name: "Ada", phone: "919000000001" },
        { id: "m2", display_name: "Grace", phone: "919000000002" },
      ],
    };
    renderPanel({ ...RSVP, audience_filter: { view_id: "v1" } });
    expect(screen.getByText(/everyone matching is listed/i)).toBeInTheDocument();
    expect(screen.queryByText("2 matching")).toBeNull();
  });
});

describe("WhatsAppSequenceEntryPanel — in this campaign", () => {
  it("leaves out people who are only candidates", () => {
    // Being listed as a match is not being in the campaign; showing both in one
    // table is what made "the contact is there" read as "they will be messaged".
    mockPreview = {
      results: [ENROLLED, { id: "l1", first_name: "Ada", is_enrolled: false }],
    };
    renderPanel(RSVP);
    openCampaignTab();
    expect(screen.queryByText("Ada")).toBeNull();
  });

  it("offers to add a typed number that matches nobody", () => {
    // The normal case for an invite list: a number the workspace has never
    // captured. "Nobody matches that" would be a dead end.
    renderPanel(RSVP);
    fireEvent.change(screen.getByPlaceholderText(/type a phone number/i), {
      target: { value: "919000000001" },
    });
    expect(screen.getByText("919000000001")).toBeInTheDocument();
    expect(screen.getByText(/not a contact yet/i)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: /^add$/i })).toBeEnabled();
  });

  it("still takes a long list as a file", () => {
    renderPanel(RSVP);
    expect(screen.getByRole("button", { name: /upload a csv/i })).toBeInTheDocument();
  });

  it("keeps number entry out of List mode", () => {
    renderPanel(RSVP);
    fireEvent.click(screen.getByRole("button", { name: "List" }));
    expect(screen.queryByPlaceholderText(/type a phone number/i)).toBeNull();
    expect(screen.queryByRole("button", { name: /upload a csv/i })).toBeNull();
  });

  it("offers the list as a file", () => {
    renderPanel(RSVP);
    openCampaignTab();
    expect(screen.getByRole("button", { name: /export csv/i })).toBeInTheDocument();
  });

  it("warns that a draft campaign sends nothing", () => {
    renderPanel({ ...RSVP, status: "draft" });
    openCampaignTab();
    expect(screen.getByText(/nothing\s+sends until you Activate/i)).toBeInTheDocument();
  });
});

describe("WhatsAppSequenceEntryPanel — the two lists are separate tabs", () => {
  // Candidates and members mean different things, and stacking them made the
  // second sit below the fold on any audience worth having.
  it("opens on the leads to pick from", () => {
    mockPreview = { results: [ENROLLED] };
    renderPanel(RSVP);
    expect(screen.getByRole("tab", { name: /^leads/i })).toHaveAttribute(
      "aria-selected",
      "true",
    );
    expect(screen.queryByText("Vicky")).toBeNull();
  });

  it("shows one list at a time", () => {
    mockFilterMatch = {
      count: 1,
      sample: [{ id: "m1", display_name: "Ada", phone: "919000000001" }],
    };
    mockPreview = { results: [ENROLLED] };
    renderPanel({ ...RSVP, audience_filter: { view_id: "v1" } });

    expect(screen.getByText("Ada")).toBeInTheDocument();
    openCampaignTab();
    expect(screen.queryByText("Ada")).toBeNull();
    expect(screen.getByText("Vicky")).toBeInTheDocument();
  });

  it("counts each tab on the tab itself", () => {
    mockFilterMatch = { count: 7, sample: [] };
    mockPreview = { results: [ENROLLED] };
    renderPanel({ ...RSVP, audience_filter: { view_id: "v1" } });

    expect(screen.getByRole("tab", { name: /leads \(7\)/i })).toBeInTheDocument();
    expect(
      screen.getByRole("tab", { name: /in this campaign \(1\)/i }),
    ).toBeInTheDocument();
  });

  it("keeps the picker out of the campaign tab", () => {
    // The tab answers "who will be messaged", not "who could be".
    renderPanel({ ...RSVP, audience_filter: { view_id: "v1" } });
    openCampaignTab();
    expect(screen.queryByTestId("audience-filter")).toBeNull();
    expect(screen.queryByRole("button", { name: /add all/i })).toBeNull();
  });
});

describe("WhatsAppSequenceEntryPanel — the preview drops its repeated columns", () => {
  // "In campaign" said what Progress already says by reading "Not added", and
  // Eligibility's skip reason now shows in Progress, so both columns repeated
  // the one beside them on every row.
  it("keeps a row's skip reason once Eligibility is gone", () => {
    expect(
      progressLabel({ preview_status: "Skipped - no phone", is_enrolled: true }),
    ).toEqual({ text: "No phone", tone: "warn" });
  });

  it("reports an opted-out lead even while the enrolment still reads active", () => {
    // The lead-level flag and the enrolment status are different things: an
    // enrolment can sit at "Next: reminder" for somebody who has opted out.
    expect(
      progressLabel({
        preview_status: "Skipped - opted out",
        is_enrolled: true,
        enrollment_status: "active",
        current_step_order: 2,
      }),
    ).toEqual({ text: "Opted out", tone: "warn" });
  });

  it("still reads Not added for a lead nobody enrolled", () => {
    expect(progressLabel({ preview_status: "Ready", is_enrolled: false }))
      .toEqual({ text: "Not added", tone: "muted" });
  });

  it("leaves a normal enrolment's progress alone", () => {
    expect(
      progressLabel({
        preview_status: "Ready",
        is_enrolled: true,
        enrollment_status: "completed",
      }),
    ).toEqual({ text: "All messages sent", tone: "good" });
  });
});

describe("WhatsAppSequenceEntryPanel — the new skip reason reads properly", () => {
  it("renders the no-WhatsApp-number skip in plain words", () => {
    // The preview used to accept either number, so somebody who gave only a
    // phone showed a green "Ready" and was then refused at enrolment.
    expect(
      progressLabel({
        preview_status: "Skipped - no WhatsApp number",
        is_enrolled: false,
      }),
    ).toEqual({ text: "No WhatsApp number", tone: "warn" });
  });
});
