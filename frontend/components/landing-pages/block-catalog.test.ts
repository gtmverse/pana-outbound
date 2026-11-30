import { getBlockLayouts } from "./block-catalog";

describe("getBlockLayouts", () => {
  it("lists public why-meet-us layouts without template-only leftovers", () => {
    expect(getBlockLayouts("why_meet_us", "icon_grid").map((l) => l.id)).toEqual([
      "icon_grid",
      "two_column",
      "how_to_win",
      "stats_plus_copy",
    ]);
  });

  it("hides download-card layouts when using meetup highlights", () => {
    expect(getBlockLayouts("resources", "meetup_highlights").map((l) => l.id)).toEqual([
      "meetup_highlights",
    ]);
  });

  it("lists public venue layouts including copy + map", () => {
    expect(getBlockLayouts("venue", "photo_plus_map").map((l) => l.id)).toEqual([
      "photo_plus_map",
      "venue_map_split",
      "details_with_photo",
    ]);
  });

  it("keeps the conference venue card as the only picker option when active", () => {
    expect(getBlockLayouts("venue", "conference_venue_card").map((l) => l.id)).toEqual([
      "conference_venue_card",
    ]);
  });

  it("lists public book-demo layouts when the RSVP panel is no longer used", () => {
    expect(getBlockLayouts("book_demo", "form_card").map((l) => l.id)).toEqual([
      "form_card",
      "split_bullets_form",
      "sticky_sidebar_form",
    ]);
  });
});
