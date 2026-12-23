/**
 * Sample event run used to preview the event flow before LinkedIn search (Apify)
 * and AI keys are set up. Nothing here is saved or sent.
 */
import type { EventPerson, EventProspectJob, EventRole, EventSequenceStep } from "@/lib/outbound";

export const SAMPLE_EVENT_ID = "sample";

/**
 * UI-first mode: the whole event flow runs on the mock data below and never
 * calls the backend, OpenAI, Apify or Apollo. Set to false to use the real API.
 */
export const MOCK_EVENT_FLOW = false;

export const MOCK_MAILBOXES = [
  { id: "mock-mailbox-1", email_address: "you@yourcompany.com", provider: "gmail", status: "connected" },
  { id: "mock-mailbox-2", email_address: "events@yourcompany.com", provider: "outlook", status: "connected" },
];

export const wait = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

const titleCase = (v: string) => v.replace(/\b\w/g, (c) => c.toUpperCase());

/** Event name and hashtags from what was typed: an event page or a name. */
export function mockEventFromInput(input: string): { name: string; url: string; hashtags: string[] } {
  const value = input.trim();
  const isUrl = value.includes(".") && !/\s/.test(value);
  let name = value;
  let url = "";
  if (isUrl) {
    url = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    let host = "";
    let path = "";
    try {
      const u = new URL(url);
      host = u.hostname.replace(/^www\./, "");
      path = u.pathname;
    } catch {
      host = value;
    }
    const label = host.split(".")[0] ?? "";
    const year = (path.match(/20\d\d/) ?? label.match(/20\d\d/) ?? [])[0] ?? "";
    name = /fieldmarketing/i.test(label)
      ? `Field Marketing Forum ${year || "2027"}`
      : `${titleCase(label.replace(/20\d\d/, "").replace(/[-_]+/g, " ").trim())}${year ? ` ${year}` : ""}`;
  }
  name = name || "Field Marketing Forum 2027";
  const words = name.split(/\s+/).filter(Boolean);
  const year = words.find((w) => /^20\d\d$/.test(w)) ?? "";
  const camel = words.filter((w) => w !== year).map((w) => titleCase(w.replace(/[^\p{L}\p{N}]/gu, ""))).join("");
  const acronym = words.filter((w) => w !== year).map((w) => w[0]?.toUpperCase() ?? "").join("");
  const hashtags = Array.from(
    new Set([acronym.length >= 2 ? `${acronym}${year}` : "", `${camel}${year}`, camel, "EventMarketing", "B2BEvents"].filter(Boolean)),
  ).slice(0, 5);
  return { name, url, hashtags };
}

export function isSetupMissing(message: string): boolean {
  return /not configured|API_KEY|APIFY|AI is not configured/i.test(message);
}

const GROUPS = [
  {
    id: "g1",
    name: "Field marketing leads at exhibiting B2B companies",
    description: "They run booths like you and feel the pain of lost event leads. Easiest demos to book.",
    who: "Head of Field Marketing, Event Manager",
    goal: "Demo at your booth",
    people: 118,
    companies: 92,
  },
  {
    id: "g2",
    name: "Marketing leaders at sponsor companies",
    description: "Sponsors spend the most on the event and need to prove ROI afterwards.",
    who: "VP Marketing, Head of Events",
    goal: "Demo at your booth",
    people: 42,
    companies: 31,
  },
  {
    id: "g3",
    name: "Speakers on events and GTM",
    description: "Speakers have a following and talk about event pipeline. Good for a coffee meeting.",
    who: "Field marketing and GTM speakers",
    goal: "Coffee meeting",
    people: 54,
    companies: 37,
  },
  {
    id: "g4",
    name: "Attendees who match your ideal customer",
    description: "People registered from companies that look like your best customers.",
    who: "Heads of Sales and Marketing",
    goal: "Booth visit",
    people: 38,
    companies: 33,
  },
];

const FIRST = ["Priya", "Tom", "Aisha", "Marco", "Hannah", "Lukas", "Sofia", "Daniel", "Chloe", "Ravi", "Emma", "Jonas"];
const LAST = ["Shah", "Becker", "Okafor", "Rossi", "Clarke", "Weber", "Martins", "Kim", "Dubois", "Patel", "Novak", "Larsen"];
const COMPANIES = ["Northwind", "Brightline", "Cobalt Labs", "Fieldwise", "Eventory", "Loop CRM", "Atlas Freight", "Kitewire", "Peakform", "Mosaic HQ"];

function samplePeople(): EventPerson[] {
  const people: EventPerson[] = [];
  let id = 0;
  GROUPS.forEach((g, gi) => {
    for (let i = 0; i < g.people; i += 1) {
      const first = FIRST[(i + gi * 3) % FIRST.length];
      const last = LAST[(i * 7 + gi) % LAST.length];
      const company = `${COMPANIES[(i * 3 + gi) % COMPANIES.length]}${i >= COMPANIES.length ? ` ${Math.floor(i / COMPANIES.length) + 1}` : ""}`;
      const handle = `${first}-${last}-${id}`.toLowerCase();
      people.push({
        id,
        name: `${first} ${last}`,
        headline: `${g.who.split(",")[0]} at ${company}`,
        company_guess: i < g.companies ? company : COMPANIES[i % COMPANIES.length],
        profile_url: `https://www.linkedin.com/in/${handle}`,
        handle,
        post_url: "",
        hashtag: ["FMF2027", "FieldMarketingForum", "EventMarketing", "B2BEvents"][i % 4],
        engagement: 40 - (i % 40),
        group: g.id,
        status: "pending",
      });
      id += 1;
    }
  });
  return people;
}

export function sampleEventJob(opts: { name?: string; url?: string; hashtags?: string[] } = {}): EventProspectJob {
  const now = Date.now();
  const job: EventProspectJob = {
    id: SAMPLE_EVENT_ID,
    status: "ready",
    event_name: "Field Marketing Forum 2027",
    event_date: new Date(now + 24 * 86_400_000).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }),
    event_location: "London",
    event_url: "https://fieldmarketingforum2027.com",
    event_description: "Two days for B2B field and event marketers.",
    event_role: "exhibiting",
    booth: "B42",
    hashtags: ["FMF2027", "FieldMarketingForum", "EventMarketing", "B2BEvents"],
    max_people: 300,
    posts_found: 386,
    people_found: 268,
    prospects_added: 0,
    groups: GROUPS,
    steps: [
      { key: "search", label: "Search LinkedIn", status: "done" },
      { key: "group", label: "Pick who to meet", status: "done" },
      { key: "enrich", label: "Look up emails", status: "pending" },
      { key: "save", label: "Add to prospects", status: "pending" },
    ],
    campaign_ids: [],
    people: samplePeople(),
    started_at: new Date(now).toISOString(),
  };
  if (opts.name) job.event_name = opts.name;
  if (opts.url) job.event_url = opts.url;
  if (opts.hashtags?.length) job.hashtags = opts.hashtags;
  return job;
}

const ROLE_GOALS: Record<EventRole, [string, string]> = {
  exhibiting: ["Demo at your booth", "Booth visit"],
  sponsoring: ["Meeting at your stand", "Stand visit"],
  speaking: ["Come to your session", "Coffee after the talk"],
  attending: ["Coffee meeting", "15 minutes at the event"],
};

/** The sample run after the hashtags or role were changed and searched again. */
export function updatedSampleJob(job: EventProspectJob, hashtags: string[], role: EventRole, booth: string): EventProspectJob {
  const [main, other] = ROLE_GOALS[role];
  const seed = hashtags.join("").length;
  return {
    ...job,
    hashtags,
    event_role: role,
    booth,
    groups: job.groups.map((g, i) => ({
      ...g,
      goal: i === 2 ? (role === "speaking" ? other : "Coffee meeting") : i === 3 ? other : main,
      people: Math.max(8, g.people + ((seed * (i + 3)) % 17) - 8),
    })),
  };
}

/* ---------- event plan (screen 3) ---------- */

export type PlanPhase = "before" | "during" | "after";

export type EventPlanEmail = {
  id: string;
  phase: PlanPhase;
  title: string;
  /** Days from the first event day: -21 = three weeks before, 0 = event day. */
  offset_days: number;
  timing: string;
  description: string;
  subject: string;
  body: string;
};

/** Six emails timed around the event, as Quill would plan them. */
export function eventPlan(job: EventProspectJob): EventPlanEmail[] {
  const atBooth = job.booth && (job.event_role === "exhibiting" || job.event_role === "sponsoring");
  const where = atBooth ? `booth ${job.booth}` : "the event";
  const place = atBooth ? job.booth : "the event";
  const ev = job.event_name;
  return [
    {
      id: "invite",
      phase: "before",
      title: `Invite to ${where}`,
      offset_days: -21,
      timing: "21 days before",
      description: "A personal note about their company and the problem they're bringing to the event.",
      subject: `${ev}: 15 minutes at ${place}?`,
      body: `Hi {lead_first_name},\n\nSaw your post about ${ev}. We'll be at ${where} and help teams like {lead_company} turn event conversations into pipeline the same week.\n\nWorth a 15-minute demo while you're there?\n\n{sender_name}`,
    },
    {
      id: "slot",
      phase: "before",
      title: "Book a demo slot",
      offset_days: -7,
      timing: "7 days before",
      description: "A nudge with three open slots, for anyone who hasn't replied yet.",
      subject: "",
      body: `Hi {lead_first_name}, a few demo slots are still open at ${where}: day one at 11:00, 14:30 or day two at 10:00. Want one?\n\n{sender_name}`,
    },
    {
      id: "tomorrow",
      phase: "before",
      title: "See you tomorrow",
      offset_days: -1,
      timing: "1 day before",
      description: "A short reminder with the booth number and their meeting time.",
      subject: "",
      body: `Hi {lead_first_name}, looking forward to tomorrow. You'll find us at ${where}. Reply here if your plans change.\n\n{sender_name}`,
    },
    {
      id: "reminder",
      phase: "during",
      title: "Booth reminder",
      offset_days: 0,
      timing: "At the event · 9 am",
      description: `Morning nudge to people who haven't booked: come to ${where} for a demo.`,
      subject: `We're at ${place} today`,
      body: `Hi {lead_first_name}, we're at ${where} all day. Drop by for a 10-minute demo, coffee's on us.\n\n{sender_name}`,
    },
    {
      id: "met",
      phase: "after",
      title: "Great to meet you",
      offset_days: 1,
      timing: "1 day after",
      description: "Follow-up for everyone who stopped by, with the next step.",
      subject: `Great to meet you at ${ev}`,
      body: `Hi {lead_first_name}, thanks for stopping by. As promised, here's a short recap and a link to book a proper walkthrough with your team.\n\n{sender_name}`,
    },
    {
      id: "missed",
      phase: "after",
      title: "Sorry we missed you",
      offset_days: 3,
      timing: "3 days after",
      description: "For people who didn't make it, with a 15-minute demo link.",
      subject: "",
      body: `Hi {lead_first_name}, sorry we didn't catch you at ${ev}. Here's a 15-minute slot to see what you missed, whenever suits you.\n\n{sender_name}`,
    },
  ];
}

/** The plan as campaign steps: delays between emails, first one at 0. */
export function planToSteps(plan: EventPlanEmail[]): EventSequenceStep[] {
  return plan.map((e, i) => ({
    delay_days: i === 0 ? 0 : Math.max(1, e.offset_days - plan[i - 1].offset_days),
    subject: e.subject,
    body: e.body,
  }));
}
