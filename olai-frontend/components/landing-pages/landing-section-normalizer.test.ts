import { normaliseSection } from "./landing-section-normalizer";

describe("normaliseSection", () => {
  it("assigns fallback layout for faq when missing", () => {
    const section = normaliseSection({
      id: "f1",
      type: "faq",
      props: { title: "Questions" },
    });
    expect(section.props.layout).toBe("accordion");
  });

  it("assigns team photo cards as default layout", () => {
    const section = normaliseSection({
      id: "tm1",
      type: "team",
      props: { title: "Meet the team" },
    });
    expect(section.props.layout).toBe("card_grid");
  });

  it("assigns why meet us icon grid as default layout", () => {
    const section = normaliseSection({
      id: "w1",
      type: "why_meet_us",
      props: { title: "Why meet us" },
    });
    expect(section.props.layout).toBe("icon_grid");
  });

  it("keeps why meet us items when numbered-steps layout is already set", () => {
    const items = [{ title: "Keep me", body: "Still here" }];
    const section = normaliseSection({
      id: "w2",
      type: "why_meet_us",
      props: { layout: "how_to_win", items },
    });
    expect(section.props.layout).toBe("how_to_win");
    expect(section.props.items).toEqual(items);
  });

  it("fixes invalid layout to fallback for testimonials", () => {
    const section = normaliseSection({
      id: "t1",
      type: "testimonials",
      props: { layout: "not_a_layout", heading: "Quotes" },
    });
    expect(section.props.layout).toBe("cards");
  });

  it("keeps a split hero side image separate from the background photo", () => {
    const section = normaliseSection({
      id: "h2",
      type: "hero",
      props: {
        layout: "split_image_right",
        variant: "gradient",
        backgroundImageUrl: "https://example.com/column.jpg",
      },
    });
    expect(section.props.sideImageUrl).toBe("https://example.com/column.jpg");
    expect(section.props.backgroundImageUrl).toBe("https://example.com/column.jpg");
  });

  it("does not copy a centered hero photo into a side image", () => {
    const section = normaliseSection({
      id: "h3",
      type: "hero",
      props: {
        layout: "centered_gradient",
        variant: "image",
        backgroundImageUrl: "https://example.com/bg.jpg",
      },
    });
    expect(section.props.sideImageUrl).toBeUndefined();
  });

  it("maps legacy hero variant to catalog layout", () => {
    const section = normaliseSection({
      id: "h1",
      type: "hero",
      props: { variant: "image", contentAlign: "left" },
    });
    expect(section.props.layout).toBe("full_bleed_image");
  });

  it("assigns schedule timeline as default layout", () => {
    const section = normaliseSection({
      id: "s1",
      type: "schedule",
      props: { title: "Agenda" },
    });
    expect(section.props.layout).toBe("timeline");
  });

  it("assigns speakers card grid as default layout", () => {
    const section = normaliseSection({
      id: "sp1",
      type: "speakers",
      props: {},
    });
    expect(section.props.layout).toBe("card_grid");
  });

  it("assigns booth map layout as default", () => {
    const section = normaliseSection({
      id: "b1",
      type: "booth",
      props: { boothNumber: "A12" },
    });
    expect(section.props.layout).toBe("map_plus_details");
  });

  it("assigns giveaways prize cards as default layout", () => {
    const items = [{ name: "Keep me", description: "Still here" }];
    const section = normaliseSection({
      id: "g1",
      type: "giveaways",
      props: { title: "Win at the booth", items },
    });
    expect(section.props.layout).toBe("prize_showcase");
    expect(section.props.items).toEqual(items);
  });

  it("assigns resources download cards as default layout", () => {
    const items = [{ title: "Keep me", description: "Still here", url: "" }];
    const section = normaliseSection({
      id: "r1",
      type: "resources",
      props: { title: "Take this with you", items },
    });
    expect(section.props.layout).toBe("download_cards");
    expect(section.props.items).toEqual(items);
  });

  it("assigns book demo form card as default layout", () => {
    const section = normaliseSection({
      id: "d1",
      type: "book_demo",
      props: { title: "Book a demo", form_id: "form-1", embedUrl: "https://calendly.com/demo" },
    });
    expect(section.props.layout).toBe("form_card");
    expect(section.props.form_id).toBe("form-1");
    expect(section.props.embedUrl).toBe("https://calendly.com/demo");
  });

  it("assigns meeting booking embed layout as default", () => {
    const section = normaliseSection({
      id: "m1",
      type: "meeting_booking",
      props: {},
    });
    expect(section.props.layout).toBe("embed_calendly");
  });

  it("assigns contact form plus info as default layout", () => {
    const section = normaliseSection({
      id: "c1",
      type: "contact",
      props: { headline: "Contact" },
    });
    expect(section.props.layout).toBe("form_plus_info");
  });

  it("preserves saved nav style props over layout defaults", () => {
    const section = normaliseSection({
      id: "n1",
      type: "site_navigation",
      props: {
        layout: "logo_left_menu_right",
        variant: "light",
        sticky: false,
        backgroundColor: "#ffffff",
        overlap_next: false,
      },
    });
    expect(section.props.layout).toBe("logo_left_menu_right");
    expect(section.props.variant).toBe("light");
    expect(section.props.sticky).toBe(false);
    expect(section.props.backgroundColor).toBe("#ffffff");
  });

  it("maps over-hero layout without wiping custom CTA color", () => {
    const section = normaliseSection({
      id: "n2",
      type: "site_navigation",
      props: {
        layout: "transparent_over_hero",
        cta_color: "#00a651",
      },
    });
    expect(section.props.layout).toBe("transparent_over_hero");
    expect(section.props.cta_color).toBe("#00a651");
  });

  it("maps leftover template-only layouts onto public catalog layouts", () => {
    expect(
      normaliseSection({
        id: "h1",
        type: "hero",
        props: { layout: "community_meetup", headline: "Meetup" },
      }).props.layout,
    ).toBe("split_image_right");
    expect(
      normaliseSection({
        id: "sp1",
        type: "speakers",
        props: { layout: "speaker_profile" },
      }).props.layout,
    ).toBe("card_grid");
    expect(
      normaliseSection({
        id: "v1",
        type: "venue",
        props: { layout: "conference_venue_card" },
      }).props.layout,
    ).toBe("details_with_photo");
  });

  it("maps leftover registration blocks onto book a demo", () => {
    const section = normaliseSection({
      id: "r0",
      type: "registration",
      props: { title: "RSVP now", form_id: "form-1" },
    });
    expect(section.type).toBe("book_demo");
    expect(section.props.layout).toBe("form_card");
    expect(section.props.form_id).toBe("form-1");
  });

  it("maps leftover meetup highlights onto featured resource", () => {
    const section = normaliseSection({
      id: "r1",
      type: "resources",
      props: { layout: "meetup_highlights", title: "Past meetup highlights" },
    });
    expect(section.props.layout).toBe("featured_resource");
  });

  it("passes through unknown block types unchanged", () => {
    const input = {
      id: "x1",
      type: "about",
      props: { title: "About" },
    };
    expect(normaliseSection(input)).toEqual(input);
  });
});
