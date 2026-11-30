import {
  buildCompanies,
  companyMatch,
  contactFromEntity,
  contactFromSignal,
  contactFromSuggestion,
  countPerDay,
  dedupeContacts,
  evidenceKindOf,
  evidenceTierOf,
  fitBandOf,
  seniorityOf,
  statusGroupOf,
  draftOutreachEmail,
  parseHeadline,
  relevanceScore,
  sortContacts,
} from "./eventProspects";
import { emptyIcpProfile, type IcpProfile } from "./icpProfiles";

const profile = {
  ...emptyIcpProfile(),
  id: "p1",
  is_default: true,
  name: "Food",
  industries: ["Food manufacturing"],
  keywords: ["packaging"],
  named_accounts: ["northstar.com"],
  excluded_domains: ["blocked.com"],
} as IcpProfile;

const signal = (over: Record<string, unknown> = {}) => ({
  id: "s1",
  platform: "linkedin",
  signal_type: "hashtag_post",
  author_kind: "person",
  social_name: "Sarah Chen",
  social_headline: "VP Operations · Acme Foods",
  social_profile_url: "https://linkedin.com/in/sarah/",
  post_content: "Heading to PACK EXPO",
  icp_score: 96,
  review_status: "pending",
  enrichment_status: "",
  can_convert_to_lead: true,
  ...over,
});

describe("eventProspects", () => {
  it("labels hashtag posts as interest, not attendance", () => {
    const c = contactFromSignal(signal());
    expect(c.relationship).toBe("Event interest");
    expect(c.confirmedParticipation).toBe(false);
    expect(c.evidenceDetail).toMatch(/not confirmed attendance/);
    expect(c.title).toBe("VP Operations");
    expect(c.company).toBe("Acme Foods");
    expect(c.fitLabel).toBe("Strong match");
    expect(c.contactStatus).toBe("hidden");
  });

  it("marks an unlock with no email or phone as not found, not unlocked", () => {
    const empty = { review_status: "enriched_pending_review", enrichment_status: "completed" };
    expect(contactFromSignal(signal(empty)).contactStatus).toBe("failed");
    expect(contactFromSignal(signal({ ...empty, enriched_email: "a@b.com" })).contactStatus).toBe("unlocked");
    expect(contactFromSignal(signal({ ...empty, enriched_phone: "+1 555" })).contactStatus).toBe("unlocked");
  });

  it("does not use free-text headline fragments as the company", () => {
    const company = (h: string) => contactFromSignal(signal({ social_headline: h })).company;
    expect(company("Founder · Boopbop | Ex- Vodafone | Ex- Samsung")).toBe("Boopbop");
    expect(company("Investor (fintech · risk) | Co-founder of Blinko AI | SBC Funded")).toBe("");
  });

  it("treats RSVPs and speaker listings as confirmed participation", () => {
    expect(contactFromSignal(signal({ signal_type: "event_page_rsvp" })).confirmedParticipation).toBe(true);
    const speaker = contactFromEntity({ id: "e1", entity_type: "speaker", name: "Dana", company: "Acme Foods" });
    expect(speaker.confirmedParticipation).toBe(true);
    expect(speaker.fit).toBeNull();
  });

  it("hides redacted contact details and maps lead status", () => {
    const c = contactFromSignal(signal({ is_redacted: true, enriched_email: "x@y.com", enrichment_status: "completed" }));
    expect(c.email).toBe("");
    expect(contactFromSignal(signal({ lead: "l1" })).contactStatus).toBe("lead");
  });

  it("dedupes by profile URL and merges confirmed participation", () => {
    const a = contactFromSignal(signal());
    const b = contactFromEntity({
      id: "e1",
      entity_type: "speaker",
      name: "Sarah Chen",
      company: "Acme Foods",
      linkedin_url: "https://linkedin.com/in/sarah",
    });
    const out = dedupeContacts([a, b]);
    expect(out).toHaveLength(1);
    expect(out[0].confirmedParticipation).toBe(true);
    expect(out[0].relationship).toContain("Listed speaker");
  });

  it("sorts confirmed participation first, then fit", () => {
    const low = contactFromSignal(signal({ id: "a", social_name: "Low", icp_score: 20, social_profile_url: "" }));
    const high = contactFromSignal(signal({ id: "b", social_name: "High", icp_score: 90, social_profile_url: "" }));
    const speaker = contactFromEntity({ id: "e", entity_type: "speaker", name: "Speaker" });
    expect(sortContacts([low, high, speaker]).map((c) => c.name)).toEqual(["Speaker", "High", "Low"]);
  });

  it("flags competitors, excluded domains and named accounts", () => {
    const competitors = [{ id: "c1", name: "Rival", domain: "rival.com", additional_domains: [] }];
    expect(companyMatch("Rival Inc", "eu.rival.com", "", profile, competitors).excludedReason).toBe("Competitor");
    expect(companyMatch("Blocked", "blocked.com", "", profile, []).excludedReason).toBe("Excluded domain");
    const named = companyMatch("Northstar", "northstar.com", "Food manufacturing and packaging", profile, []);
    expect(named.tags).toEqual(["Named account", "Food manufacturing", "“packaging”"]);
    expect(companyMatch("X", "", "", null, competitors)).toEqual({ tags: [], excludedReason: "" });
  });

  it("builds companies from exhibitors and contact companies", () => {
    const contacts = [contactFromSignal(signal())];
    const companies = buildCompanies(
      [
        { id: "x", entity_type: "exhibitor", name: "Northstar Foods", website: "https://northstar.com", tier: "Gold" },
        { id: "y", entity_type: "speaker", name: "Ignored" },
      ],
      [],
      contacts,
      profile,
      [],
    );
    expect(companies.map((c) => c.name)).toEqual(["Northstar Foods", "Acme Foods"]);
    expect(companies[0].source).toBe("exhibitor");
    expect(companies[0].matchTags).toContain("Named account");
    expect(companies[1].contactCount).toBe(1);
  });

  it("asks about attendance unless every recipient is confirmed", () => {
    const interest = contactFromSignal(signal());
    const rsvp = contactFromSignal(signal({ signal_type: "event_page_rsvp" }));
    expect(draftOutreachEmail("PACK EXPO", [interest, rsvp]).asksAboutAttendance).toBe(true);
    const confirmed = draftOutreachEmail("PACK EXPO", [rsvp]);
    expect(confirmed.asksAboutAttendance).toBe(false);
    expect(confirmed.subject).toBe("Meeting at PACK EXPO?");
  });
});

describe("contactFromSuggestion", () => {
  const suggestion = {
    id: "s1",
    status: "suggested",
    search_scope: "city",
    display_name: "Priya Ra***n",
    full_name: "",
    title: "VP Operations",
    company: "Acme",
    email: "",
    linkedin_url: "",
    icp_score: null,
    lead: null,
  };

  it("is a hidden, fit-only nearby contact until unlocked", () => {
    const c = contactFromSuggestion(suggestion);
    expect(c.source).toBe("nearby");
    expect(c.name).toBe("Priya Ra***n");
    expect(c.relationship).toBe("Nearby ICP match");
    expect(c.confirmedParticipation).toBe(false);
    expect(c.contactStatus).toBe("hidden");
    expect(c.fitLabel).toBe("Unlock to score");
    expect(c.canConvertToLead).toBe(false);
    expect(c.suggestionId).toBe("s1");
  });

  it("can be saved as a lead once unlocked", () => {
    const c = contactFromSuggestion({
      ...suggestion,
      status: "unlocked",
      full_name: "Priya Raman",
      email: "priya@acme.com",
      icp_score: 75,
    });
    expect(c.name).toBe("Priya Raman");
    expect(c.contactStatus).toBe("unlocked");
    expect(c.fitLabel).toBe("Strong match");
    expect(c.canConvertToLead).toBe(true);
  });

  it("loses to a signal for the same person when deduplicating", () => {
    const fromSuggestion = contactFromSuggestion({
      ...suggestion,
      status: "unlocked",
      full_name: "Priya Raman",
      linkedin_url: "https://www.linkedin.com/in/priya",
    });
    const fromSignal = { ...fromSuggestion, key: "signal:x", source: "signal" as const, suggestionId: undefined };
    const out = dedupeContacts([fromSignal, fromSuggestion]);
    expect(out).toHaveLength(1);
    expect(out[0].source).toBe("signal");
  });
});

describe("ranking and estimates", () => {
  it("marks an estimated fit and carries attend likelihood", () => {
    const c = contactFromSignal(
      signal({
        icp_score: 68,
        icp_score_breakdown: { score_basis: "estimate" },
        attend_likelihood: { score: 73, band: "high" },
      }),
    );
    expect(c.fitIsEstimate).toBe(true);
    expect(c.fitLabel).toBe("Partial match (est.)");
    expect(c.likelihood).toBe(73);
  });

  it("ranks by ICP fit and likelihood together", () => {
    const keen = contactFromSignal(
      signal({ id: "a", social_name: "Keen", icp_score: 60, attend_likelihood: { score: 90 } }),
    );
    const fitButUnlikely = contactFromSignal(
      signal({
        id: "b",
        social_name: "Fit",
        social_profile_url: "https://linkedin.com/in/fit/",
        icp_score: 75,
        attend_likelihood: { score: 10 },
      }),
    );
    expect(relevanceScore(keen)).toBeGreaterThan(relevanceScore(fitButUnlikely));
    expect(sortContacts([fitButUnlikely, keen]).map((c) => c.name)).toEqual(["Keen", "Fit"]);
  });

  it("shows an estimated fit for a nearby suggestion before unlock", () => {
    const c = contactFromSuggestion({
      id: "n1",
      status: "suggested",
      first_name: "Priya",
      last_name_hint: "Ra***n",
      title: "VP Operations",
      company: "Acme",
      icp_score: 72,
      icp_score_breakdown: { score_basis: "estimate" },
      lead: null,
    });
    expect(c.fit).toBe(72);
    expect(c.fitLabel).toBe("Strong match (est.)");
  });

  it("lists nearby companies separately, after event evidence", () => {
    const nearby = contactFromSuggestion({
      id: "n1",
      status: "suggested",
      first_name: "Priya",
      title: "VP Operations",
      company: "Harbor Brands",
      lead: null,
    });
    const both = contactFromSuggestion({
      id: "n2",
      status: "suggested",
      first_name: "Sam",
      title: "VP Operations",
      company: "Acme Foods",
      lead: null,
    });
    const fromSignal = contactFromSignal(signal());
    const companies = buildCompanies([], [], [fromSignal, nearby, both], null, []);
    const byName = Object.fromEntries(companies.map((c) => [c.name, c.source]));
    expect(byName["Harbor Brands"]).toBe("nearby");
    expect(byName["Acme Foods"]).toBe("contacts");
  });
});

describe("parseHeadline", () => {
  it("drops LinkedIn tagline noise after a pipe", () => {
    expect(
      parseHeadline("Strategic Client Partner/AVP · Quest Global | Helping Japan's Top Semiconductor & Auto Co."),
    ).toEqual({ title: "Strategic Client Partner/AVP", company: "Quest Global" });
  });

  it("splits '@Company' handles out of the title", () => {
    expect(parseHeadline("Head of Sales EMEA IAM @AUMOVIO | Ex-Continental")).toEqual({
      title: "Head of Sales EMEA IAM",
      company: "AUMOVIO",
    });
    expect(parseHeadline("Founder at Seven Story Studio")).toEqual({
      title: "Founder",
      company: "Seven Story Studio",
    });
  });

  it("keeps a plain title with no company", () => {
    expect(parseHeadline("Marketing Coordinator Sales")).toEqual({
      title: "Marketing Coordinator Sales",
      company: "",
    });
  });
});

describe("prospecting classification", () => {
  it("maps signal types and sources to evidence kinds", () => {
    expect(evidenceKindOf(contactFromSignal(signal({ signal_type: "event_page_rsvp" })))).toBe("rsvp");
    expect(evidenceKindOf(contactFromSignal(signal({ signal_type: "speaker_post" })))).toBe("speaker");
    expect(evidenceKindOf(contactFromSignal(signal({ signal_type: "speaker_engagement" })))).toBe("engaged");
    expect(evidenceKindOf(contactFromSignal(signal({ signal_type: "comment" })))).toBe("interest");
    expect(evidenceKindOf(contactFromEntity({ id: "e1", entity_type: "speaker", name: "A" }))).toBe("speaker");
    expect(evidenceKindOf(contactFromEntity({ id: "e2", entity_type: "attendee", name: "B" }))).toBe("listed");
    expect(evidenceKindOf(contactFromSuggestion({ id: "x1", full_name: "C" }))).toBe("nearby");
  });

  it("tiers evidence as confirmed, social signal or fit only", () => {
    expect(evidenceTierOf(contactFromSignal(signal({ signal_type: "event_page_rsvp" })))).toBe("confirmed");
    expect(evidenceTierOf(contactFromSignal(signal({ signal_type: "hashtag_post" })))).toBe("signal");
    expect(evidenceTierOf(contactFromSuggestion({ id: "x1", full_name: "C" }))).toBe("fit");
  });

  it("bands ICP fit with the same thresholds as the fit label", () => {
    expect(fitBandOf(null)).toBe("unscored");
    expect(fitBandOf(70)).toBe("strong");
    expect(fitBandOf(69)).toBe("partial");
    expect(fitBandOf(40)).toBe("partial");
    expect(fitBandOf(39)).toBe("weak");
  });

  it("reads seniority from the title", () => {
    expect(seniorityOf("VP Operations")).toBe("executive");
    expect(seniorityOf("Chief Procurement Officer")).toBe("executive");
    expect(seniorityOf("Head of Supply Chain")).toBe("director");
    expect(seniorityOf("Director of Packaging")).toBe("director");
    expect(seniorityOf("Plant Manager")).toBe("manager");
    expect(seniorityOf("Packaging Engineer")).toBe("other");
  });

  it("groups contact states into not revealed, revealed and in leads", () => {
    expect(statusGroupOf("hidden")).toBe("new");
    expect(statusGroupOf("enriching")).toBe("revealed");
    expect(statusGroupOf("failed")).toBe("revealed");
    expect(statusGroupOf("unlocked")).toBe("revealed");
    expect(statusGroupOf("lead")).toBe("lead");
  });

  it("counts dated items per day inside the window only", () => {
    const today = new Date(2026, 10, 26, 15, 0);
    const at = (d: number) => new Date(2026, 10, d, 9, 30).toISOString();
    const days = countPerDay([at(26), at(26), at(25), at(20), at(1), "not a date"], 7, today);
    expect(days).toHaveLength(7);
    expect(days[6].count).toBe(2);
    expect(days[5].count).toBe(1);
    expect(days[0].date.getDate()).toBe(20);
    expect(days[0].count).toBe(1);
    expect(days.reduce((s, d) => s + d.count, 0)).toBe(4);
  });
});

describe("parseHeadline: title, company", () => {
  it("splits 'Title, Company' when the left side is a role", () => {
    expect(parseHeadline("CEO, NextGenSoft")).toEqual({ title: "CEO", company: "NextGenSoft" });
    expect(parseHeadline("Sales Director – Acme Foods")).toEqual({ title: "Sales Director", company: "Acme Foods" });
  });

  it("does not treat a region or a non-role phrase as a company", () => {
    expect(parseHeadline("Regional Head – EMEA").company).toBe("");
    expect(parseHeadline("Cybersecurity and Telecommunications, Cloud").company).toBe("");
    expect(parseHeadline("Hunan Dlsum Technology Co., Ltd").company).toBe("");
  });
});
