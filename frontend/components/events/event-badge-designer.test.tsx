import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";

const mockApi = {
  fetch: jest.fn().mockResolvedValue({ name: "TCS", logo_url: null }),
  // A current server echoes the stored design back.
  patch: jest.fn((url: string, body: Record<string, unknown>) => Promise.resolve({ id: "ev1", ...body })),
  get: jest.fn().mockResolvedValue([]),
  post: jest.fn((url: string, body: Record<string, unknown>) => Promise.resolve({ id: "tpl-new", created_at: "", updated_at: "", ...body })),
  delete: jest.fn().mockResolvedValue(undefined),
};
jest.mock("@/lib/apiClient", () => ({
  __esModule: true,
  get default() {
    return mockApi;
  },
}));
jest.mock("react-hot-toast", () => ({ __esModule: true, default: { success: jest.fn(), error: jest.fn() } }));

import toast from "react-hot-toast";
import { SWRConfig } from "swr";
import EventBadgeDesignerBase from "./event-badge-designer";

// Fresh SWR cache per render so tests don't see each other's data.
function EventBadgeDesigner(props: any) {
  return (
    <SWRConfig value={{ provider: () => new Map(), dedupingInterval: 0 }}>
      <EventBadgeDesignerBase {...props} />
    </SWRConfig>
  );
}

const event = {
  id: "ev1",
  name: "Quaterly Tech summit",
  start_date: "2026-11-21",
  end_date: "2026-11-24",
  venue_name: "Hilton Chennai",
  landing_document: { theme: { accent_hex: "#c2185b" } },
  badge_design: {},
};

beforeAll(() => {
  (global as any).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

beforeEach(() => {
  jest.clearAllMocks();
  window.confirm = jest.fn(() => true);
  mockApi.get.mockResolvedValue([]);
});

describe("Badge tab", () => {
  it("shows the saved badge on its own, edits in a separate full-screen editor, then shows the new saved badge", async () => {
    const onEventUpdated = jest.fn();
    render(<EventBadgeDesigner event={event} workspaceId="ws1" onEventUpdated={onEventUpdated} />);

    expect(screen.getByText("Default design")).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: /Edit design/ }));
    const dialog = screen.getByRole("dialog", { name: "Edit attendee badge" });
    fireEvent.click(within(dialog).getByRole("button", { name: /Midnight/ }));
    expect(screen.getByText("Unsaved changes")).toBeTruthy();

    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Save badge$/ }));
    });
    expect(mockApi.patch).toHaveBeenCalledWith("/v1/ws1/events/ev1/", { badge_design: { preset: "midnight" } });
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Edit attendee badge" })).toBeNull());
    expect(onEventUpdated).toHaveBeenCalled();
    expect(screen.getByText("Live for attendees")).toBeTruthy();
  });

  it("keeps the editor open and explains when the server didn't store the design", async () => {
    mockApi.patch.mockResolvedValueOnce({ id: "ev1", name: "Quaterly Tech summit" }); // old server: no badge_design
    render(<EventBadgeDesigner event={event} workspaceId="ws1" />);
    fireEvent.click(screen.getByRole("button", { name: /Edit design/ }));
    fireEvent.click(screen.getByRole("button", { name: /Bold/ }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /^Save badge$/ }));
    });
    expect((toast as any).error).toHaveBeenCalledWith(expect.stringContaining("Restart the backend"));
    expect(screen.getByRole("dialog", { name: "Edit attendee badge" })).toBeTruthy();
    expect(screen.queryByText("Live for attendees")).toBeNull();
  });

  it("asks before throwing away unsaved changes", () => {
    (window.confirm as jest.Mock).mockReturnValueOnce(false);
    render(<EventBadgeDesigner event={event} workspaceId="ws1" />);
    fireEvent.click(screen.getByRole("button", { name: /Edit design/ }));
    fireEvent.click(screen.getByRole("button", { name: /Bold/ }));
    fireEvent.click(screen.getByRole("button", { name: "Close editor" }));
    expect(window.confirm).toHaveBeenCalled();
    expect(screen.getByRole("dialog", { name: "Edit attendee badge" })).toBeTruthy();
  });

  it("opens straight into the editor when asked to", () => {
    render(<EventBadgeDesigner event={{ ...event, badge_design: { preset: "midnight", print: { size: "4x3" } } }} workspaceId="ws1" defaultEditing />);
    const dialog = screen.getByRole("dialog", { name: "Edit attendee badge" });
    fireEvent.click(within(dialog).getByRole("button", { name: "Printed badge" }));
    expect(within(dialog).getAllByText("4 × 3 in").length).toBeGreaterThan(0);
  });
});

describe("Print size", () => {
  it("can be chosen from the saved badge's printed view and is saved for check-in", async () => {
    render(<EventBadgeDesigner event={event} workspaceId="ws1" />);
    fireEvent.click(screen.getByRole("button", { name: "Printed badge" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("radio", { name: "4 × 6 in" }));
    });
    expect(mockApi.patch).toHaveBeenCalledWith("/v1/ws1/events/ev1/", { badge_design: { print: { size: "4x6" } } });
    await waitFor(() => expect(screen.getByRole("radio", { name: "4 × 6 in" }).getAttribute("aria-checked")).toBe("true"));
  });

  it("can be chosen in the editor's Printing section", () => {
    render(<EventBadgeDesigner event={event} workspaceId="ws1" defaultEditing />);
    const dialog = screen.getByRole("dialog", { name: "Edit attendee badge" });
    fireEvent.click(within(dialog).getByRole("button", { name: /ID card \(CR80\)/ }));
    expect(screen.getByText("Unsaved changes")).toBeTruthy();
  });
});

describe("My badges", () => {
  const tpl = { id: "t1", name: "Dark gala", design: { version: 1, preset: "midnight" }, created_at: "", updated_at: "" };

  it("lists saved badges and uses one for the event", async () => {
    mockApi.get.mockResolvedValue([tpl]);
    render(<EventBadgeDesigner event={event} workspaceId="ws1" />);
    expect(await screen.findByText("Dark gala")).toBeTruthy();
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Use for this event" }));
    });
    expect(mockApi.patch).toHaveBeenCalledWith("/v1/ws1/events/ev1/", { badge_design: { preset: "midnight" } });
    await waitFor(() => expect(screen.getByRole("button", { name: "Used for this event" })).toBeTruthy());
    expect(screen.getByText("In use")).toBeTruthy();
  });

  it("saves the event's current badge to My badges", async () => {
    render(<EventBadgeDesigner event={{ ...event, badge_design: { version: 1, preset: "bold" } }} workspaceId="ws1" />);
    fireEvent.click(screen.getByRole("button", { name: /Save this event's badge/ }));
    const nameBox = await screen.findByPlaceholderText(/Dark gala/);
    fireEvent.change(nameBox, { target: { value: "Bold summit" } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: "Save badge" }));
    });
    expect(mockApi.post).toHaveBeenCalledWith("/v1/ws1/events/badge-templates/", { name: "Bold summit", design: { preset: "bold" } });
  });

  it("saves the draft from the editor to My badges", async () => {
    render(<EventBadgeDesigner event={event} workspaceId="ws1" defaultEditing />);
    fireEvent.click(screen.getByRole("button", { name: /Minimal/ }));
    fireEvent.click(screen.getByRole("button", { name: /Save to My badges/ }));
    const nameBox = await screen.findByPlaceholderText(/Dark gala/);
    fireEvent.change(nameBox, { target: { value: "Clean" } });
    const form = nameBox.closest("form")!;
    await act(async () => {
      fireEvent.click(within(form).getByRole("button", { name: "Save badge" }));
    });
    expect(mockApi.post).toHaveBeenCalledWith("/v1/ws1/events/badge-templates/", { name: "Clean", design: { preset: "minimal" } });
  });
});
