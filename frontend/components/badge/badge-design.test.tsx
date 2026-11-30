import { render, screen } from "@testing-library/react";
import { EventBadge } from "./EventBadge";
import { badgeContrastWarnings, resolveBadgeDesign } from "./badge-design";

const pass = {
  badge_slug: "B26X7K2Q",
  qr_value: "B26X7K2Q",
  attendee_name: "Alex Rivera",
  attendee: { company: "Northwind", job_title: "Head of Growth", role: "speaker", role_label: "Speaker" },
  event: {
    name: "Summit 2026",
    start_date: "2026-09-10",
    end_date: "2026-09-11",
    venue_name: "Hall A",
    organizer_name: "TCS",
    accent_hex: "#c2185b",
  },
};

beforeAll(() => {
  // jsdom has no ResizeObserver.
  (global as any).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

describe("resolveBadgeDesign", () => {
  it("with no design keeps the original ticket look in the event colour", () => {
    const r = resolveBadgeDesign(pass);
    expect(r.preset).toBe("ticket");
    expect(r.accent).toBe("#c2185b");
    expect(r.headerStyle).toBe("pattern");
    expect(r.bodyColor).toBe("#ffffff");
    expect(r.texts).toEqual({ organizer: "TCS", admit: "Admit one", scan: "Scan at entry" });
    expect(Object.values(r.show).every(Boolean)).toBe(true);
  });

  it("applies preset, colour and text overrides", () => {
    const r = resolveBadgeDesign(pass, {
      preset: "midnight",
      accent: "#22c55e",
      texts: { admit: "VIP access" },
      show: { lanyard: false },
    });
    expect(r.preset).toBe("midnight");
    expect(r.accent).toBe("#22c55e");
    expect(r.bodyDark).toBe(true);
    expect(r.texts.admit).toBe("VIP access");
    expect(r.show.lanyard).toBe(false);
  });

  it("renames and recolours a role band", () => {
    const r = resolveBadgeDesign(pass, { roles: { speaker: { label: "Keynote", color: "#0ea5e9" } } });
    const band = r.role("speaker", "Speaker");
    expect(band.label).toBe("KEYNOTE");
    expect(band.bg).toContain("linear-gradient");
  });

  it("warns when the name would be unreadable", () => {
    const r = resolveBadgeDesign(pass, { body: { color: "#ffffff", ink: "#f4f4f5" } });
    expect(badgeContrastWarnings(r)).toEqual(["The attendee's name is hard to read on the body colour."]);
  });
});

describe("EventBadge with a design", () => {
  it("renders custom texts, hides switched-off details and keeps the QR black on white", () => {
    const { container } = render(
      <EventBadge
        pass={pass}
        design={{
          texts: { admit: "All access", scan: "Show at the door" },
          roles: { speaker: { label: "Keynote" } },
          show: { company: false, venue: false },
        }}
      />,
    );
    expect(screen.getByText("All access")).toBeTruthy();
    expect(screen.getByText("Show at the door")).toBeTruthy();
    expect(screen.getByText("KEYNOTE")).toBeTruthy();
    expect(screen.queryByText("Northwind")).toBeNull();
    expect(screen.queryByText("Hall A")).toBeNull();
    const qrPaths = container.querySelectorAll("svg[role='img'] path");
    const fills = Array.from(qrPaths).map((p) => p.getAttribute("fill"));
    expect(fills).toEqual(expect.arrayContaining(["#ffffff", "#09090b"]));
  });
});
