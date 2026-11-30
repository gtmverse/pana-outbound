import { render, screen, waitFor } from "@testing-library/react";
import { SectionPreviewBlock } from "./landing-editor-section-preview";
import { mergeSectionProps } from "./landing-section-registry";

const ticketsPayload = {
  currency: "INR",
  registration_open: true,
  invite_only: false,
  spots_left: null,
  ticket_types: [
    { id: "t1", name: "Early bird", description: "Expo floor\nKeynotes", price_cents: 249900, remaining: 4, state: "on_sale" },
    { id: "t2", name: "VIP", description: "Lounge access", price_cents: 999900, remaining: null, state: "sold_out" },
  ],
};

const boothsPayload = {
  currency: "USD",
  packages: [
    { id: "b1", name: "Pod", description: "", tier: "gold", price_cents: 150000, includes: ["Counter"], team_size: 2, remaining: 1, sold_out: false },
  ],
};

function mockFetch(payload: unknown, ok = true) {
  global.fetch = jest.fn().mockResolvedValue({ ok, status: ok ? 200 : 404, json: async () => payload }) as jest.Mock;
}

function renderBlock(type: string, layout: string, isPublic: boolean) {
  const section = { id: `${type}-1`, type, props: mergeSectionProps(type, { layout }) };
  return render(
    <SectionPreviewBlock
      section={section}
      accentHex="#ea580c"
      previewLayout="desktop"
      live={{ event: { id: "ev1", name: "Summit" }, formsById: {}, isPublic }}
    />,
  );
}

describe("tickets block", () => {
  for (const layout of ["ticket_stubs", "pricing_columns", "pass_rows"]) {
    it(`${layout}: shows real tickets and links to checkout`, async () => {
      mockFetch(ticketsPayload);
      renderBlock("tickets", layout, true);
      await screen.findByText("Early bird");
      expect(screen.getByText(/Expo floor/)).toBeTruthy();
      expect(screen.getByText("Sold out")).toBeTruthy();
      expect(document.querySelector('a[href="/e/ev1/tickets?t=t1"]')).toBeTruthy();
    });
  }

  it("editor shows samples when the event has no tickets", async () => {
    mockFetch({}, false);
    renderBlock("tickets", "ticket_stubs", false);
    await screen.findByText("General admission");
    expect(screen.getByText(/Sample tickets/)).toBeTruthy();
  });

  it("public page hides the block when there is nothing to sell", async () => {
    mockFetch({}, false);
    const { container } = renderBlock("tickets", "ticket_stubs", true);
    await waitFor(() => expect(container.textContent).toBe(""));
  });
});

describe("exhibitors block", () => {
  for (const layout of ["tier_showcase", "exhibit_pitch"]) {
    it(`${layout}: shows packages and links to booth checkout`, async () => {
      mockFetch(boothsPayload);
      renderBlock("exhibitors", layout, true);
      await screen.findByText("Pod");
      expect(document.querySelector('a[href="/e/ev1/exhibit?package=b1"]')).toBeTruthy();
    });
  }
});
