import React from "react";
import { render, screen } from "@testing-library/react";
import { WhatsAppAnalyticsPanel } from "../WhatsAppAnalyticsPanel";

let mockData: any;
let mockError: any;
jest.mock("swr", () => ({
  __esModule: true,
  default: () => ({ data: mockData, error: mockError }),
}));

jest.mock("@/lib/apiClient", () => ({ apiClient: { fetch: jest.fn() } }));

const ANALYTICS = {
  pipeline: { total_enrolled: 40, active: 7, paused: 2, completed: 21, expired: 3, failed: 2 },
  overall_metrics: { sent: 120, delivered: 111, read: 98, failed: 9 },
  steps_metrics: [
    { id: "s1", step_order: 1, template_name: "intro_v1", metrics: { sent: 40, delivered: 38, read: 33, failed: 2 } },
  ],
  outcomes: {
    opted_out: 4, opted_out_pct: 10,
    delivered: 36, delivered_pct: 90,
    read: 30, read_pct: 75,
    failed: 2, failed_pct: 5,
  },
};

const campaign = { id: "c1", trigger_type: "manual_enrollment" };

beforeEach(() => {
  mockData = ANALYTICS;
  mockError = undefined;
});

describe("WhatsAppAnalyticsPanel", () => {
  it("shows the four outcomes with their percentages", () => {
    render(<WhatsAppAnalyticsPanel campaign={campaign} workspaceId="ws-1" />);
    expect(screen.getByText("90% of everyone enrolled")).toBeTruthy();
    expect(screen.getByText("75% of everyone enrolled")).toBeTruthy();
    expect(screen.getByText("10% of everyone enrolled")).toBeTruthy();
  });

  it("names each step by its template name", () => {
    render(<WhatsAppAnalyticsPanel campaign={campaign} workspaceId="ws-1" />);
    expect(screen.getByText(/Step 1: intro_v1/)).toBeTruthy();
  });

  it("does not show a waiting bucket", () => {
    render(<WhatsAppAnalyticsPanel campaign={campaign} workspaceId="ws-1" />);
    expect(screen.queryByText(/waiting/i)).toBeNull();
  });

  it("reports a load failure", () => {
    mockData = undefined;
    mockError = new Error("boom");
    render(<WhatsAppAnalyticsPanel campaign={campaign} workspaceId="ws-1" />);
    expect(screen.getByText(/failed to load analytics/i)).toBeTruthy();
  });
});
