import React from "react";
import { act, fireEvent, render, screen } from "@testing-library/react";
import { WhatsAppSequenceBuilder } from "../WhatsAppSequenceBuilder";
import { apiClient } from "@/lib/apiClient";

let mockSteps: any[] = [];
jest.mock("swr", () => ({
  __esModule: true,
  default: () => ({ data: mockSteps, mutate: jest.fn(), isLoading: false }),
  mutate: jest.fn(),
}));

jest.mock("@/lib/apiClient", () => ({
  apiClient: {
    fetch: jest.fn(),
    post: jest.fn().mockResolvedValue({}),
    patch: jest.fn().mockResolvedValue({}),
    delete: jest.fn().mockResolvedValue({}),
    reorderWhatsAppCampaignStep: jest.fn().mockResolvedValue({}),
  },
}));

jest.mock("react-hot-toast", () => ({
  __esModule: true,
  default: { success: jest.fn(), error: jest.fn() },
}));

const STEPS = [
  { id: "s2", step_order: 2, template_name: "followup_v1", language_code: "en", body_variables: ["first_name"], header_variables: [], delay_days: 2, delay_hours: 0, delay_minutes: 0, is_enabled: true },
  { id: "s1", step_order: 1, template_name: "intro_v1", language_code: "en", body_variables: ["first_name", "text:Acme"], header_variables: [], delay_days: 0, delay_hours: 0, delay_minutes: 0, is_enabled: true },
];

function renderBuilder(canManage = true) {
  return render(
    <WhatsAppSequenceBuilder campaign={{ id: "c1", trigger_type: "manual_enrollment" }} workspaceId="ws-1" canManage={canManage} />,
  );
}

beforeEach(() => {
  mockSteps = STEPS;
  jest.clearAllMocks();
});

describe("WhatsAppSequenceBuilder", () => {
  it("shows steps in step_order with their template names", () => {
    renderBuilder();
    const inputs = screen.getAllByLabelText(/approved template name/i) as HTMLInputElement[];
    expect(inputs.map((i) => i.value)).toEqual(["intro_v1", "followup_v1"]);
    expect(screen.getByText("WhatsApp 1")).toBeTruthy();
    expect(screen.getByText("WhatsApp 2")).toBeTruthy();
  });

  it("shows body variables as chips", () => {
    renderBuilder();
    expect(screen.getByText("text:Acme")).toBeTruthy();
  });

  it("adds a step through the steps endpoint", async () => {
    renderBuilder();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /add whatsapp step/i }));
    });
    expect(apiClient.post).toHaveBeenCalledWith(
      "/v1/ws-1/whatsapp-campaigns/c1/steps/",
      expect.objectContaining({ language_code: "en", body_variables: ["first_name"] }),
    );
  });

  it("deletes a step", async () => {
    renderBuilder();
    await act(async () => {
      fireEvent.click(screen.getAllByRole("button", { name: /delete step/i })[0]);
    });
    expect(apiClient.delete).toHaveBeenCalledWith("/v1/ws-1/whatsapp-campaigns/c1/steps/s1/");
  });

  it("is read-only without manage rights", () => {
    renderBuilder(false);
    expect(screen.queryByRole("button", { name: /add whatsapp step/i })).toBeNull();
    expect((screen.getAllByLabelText(/approved template name/i)[0] as HTMLInputElement).disabled).toBe(true);
  });

  it("explains how to start when there are no steps", () => {
    mockSteps = [];
    renderBuilder();
    expect(screen.getByText(/no steps yet/i)).toBeTruthy();
  });
});
