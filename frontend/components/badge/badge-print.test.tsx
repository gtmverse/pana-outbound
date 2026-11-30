import { act, render, screen } from "@testing-library/react";
import { PrintBadge, printBadges } from "./badge-print";
import { BADGE_PRINT_SIZES, badgePrintSize } from "./badge-design";
import { participantBadgePass } from "@/lib/badgePass";

const eventInfo = { name: "Summit 2026", start_date: "2026-09-10", venue_name: "Hall A", organizer_name: "TCS", accent_hex: "#c2185b" };

beforeAll(() => {
  (global as any).ResizeObserver = class {
    observe() {}
    disconnect() {}
  };
});

describe("printed badges", () => {
  it("falls back to 3 × 4 in for unknown sizes", () => {
    expect(badgePrintSize("nope").id).toBe("3x4");
    expect(BADGE_PRINT_SIZES.map((s) => s.id)).toEqual(["3x4", "4x3", "4x6", "a6", "cr80"]);
  });

  it("prints the guest with their pass QR and role", () => {
    const pass = participantBadgePass(eventInfo, { id: "p1", display_name: "Alex Rivera", company: "Northwind", role: "vip", pass_code: "B26X7K2Q" }, "VIP");
    const { container } = render(<PrintBadge pass={pass} size={badgePrintSize("4x3")} />);
    expect(screen.getByText("Alex")).toBeTruthy();
    expect(screen.getByText("Northwind")).toBeTruthy();
    expect(screen.getByText("VIP")).toBeTruthy();
    expect(screen.getByText("B26X7K2Q")).toBeTruthy();
    expect(container.querySelector("svg path[fill='#000000']")).toBeTruthy();
  });

  it("never invents a QR when the guest has no pass code", () => {
    const pass = participantBadgePass(eventInfo, { id: "p2", display_name: "Sam Lee", role: "attendee" }, "Attendee");
    const { container } = render(<PrintBadge pass={pass} size={badgePrintSize("3x4")} />);
    expect(container.querySelector("svg path[fill='#000000']")).toBeNull();
  });

  it("printBadges renders one page per guest and opens the print dialog", async () => {
    const printSpy = jest.fn();
    window.print = printSpy;
    const passes = ["A1", "B2"].map((code, i) =>
      participantBadgePass(eventInfo, { id: `p${i}`, display_name: `Guest ${i}`, role: "attendee", pass_code: code }, "Attendee"),
    );
    await act(async () => {
      await printBadges(passes, "a6");
    });
    expect(document.querySelectorAll(".eb-print-root .eb-print-page")).toHaveLength(2);
    expect(document.querySelector(".eb-print-root style")?.textContent).toContain("size: 105mm 148mm");
    expect(printSpy).toHaveBeenCalledTimes(1);
  });
});
