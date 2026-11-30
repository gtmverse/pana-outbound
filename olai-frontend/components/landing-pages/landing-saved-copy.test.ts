import { chosenBlockFill } from "./landing-section-surface";
import {
  landingBodyText,
  landingHeadingText,
  seedEventCopyIntoLandingSchema,
} from "./landing-live-helpers";

describe("landing heading and description", () => {
  it("leaves a cleared heading and description blank", () => {
    expect(landingHeadingText("", "Launch Night")).toBe("");
    expect(landingHeadingText("   ", "Launch Night")).toBe("");
    expect(landingBodyText("")).toBe("");
  });

  it("replaces only an original sample headline with the event name", () => {
    expect(landingHeadingText("An experience worth showing up for", "Launch Night")).toBe(
      "Launch Night",
    );
    expect(landingHeadingText("Our own headline", "Launch Night")).toBe("Our own headline");
  });

  it("does not write the event back into a cleared hero", () => {
    const next = seedEventCopyIntoLandingSchema(
      {
        sections: [
          {
            id: "h",
            type: "hero",
            props: { headline: "", subheadline: "", body: "Keep this" },
          },
        ],
      },
      { name: "Launch Night", description: "Bring the team." },
    );
    const props = next.sections[0].props as Record<string, unknown>;
    expect(props.headline).toBe("");
    expect(props.subheadline).toBe("");
    expect(props.body).toBe("Keep this");
  });
});

describe("chosenBlockFill", () => {
  it("uses a color the user picked instead of the designed wash", () => {
    expect(chosenBlockFill({ solidColor: "#2563EB" }, "#F3EFFF")).toBe("#2563EB");
    expect(chosenBlockFill({ backgroundColor: "#1D4ED8", solidColor: "#F3EFFF" }, "#F3EFFF")).toBe(
      "#1D4ED8",
    );
  });

  it("keeps the original wash when the block is still the template color", () => {
    expect(chosenBlockFill({ solidColor: "#F3EFFF", backgroundColor: "#FFFFFF" }, "#F3EFFF")).toBe(
      "",
    );
  });
});
