/**
 * Client for the AI outbound API (`/api/v1/<workspace_id>/outbound/…`).
 * Company profile → ICPs → autopilot campaigns → campaign leads, plus accounts.
 */
import apiClient from "@/lib/apiClient";

export type CompanyProfileStatus = "empty" | "analyzing" | "ready" | "failed";

export type CompanyProfile = {
  website_url: string;
  company_name: string;
  /** The site's own icon, found while Atlas read the homepage ("" if none). */
  logo_url?: string;
  summary: string;
  offering: string;
  value_props: string[];
  proof_points: string[];
  target_customers: string[];
  competitors: string[];
  tone: string;
  status: CompanyProfileStatus;
  error?: string | null;
  analyzed_at?: string | null;
  /** Used instead of a website when the customer has none. */
  description?: string;
  booking_url?: string;
  reply_mode?: ReplyMode;
};

export type ReplyMode = "auto" | "draft" | "off";

export type IcpFilters = {
  person_titles: string[];
  person_seniorities: string[];
  person_locations: string[];
  /** Apollo employee ranges, e.g. "51,200". */
  organization_num_employees_ranges: string[];
  organization_locations: string[];
  q_organization_keyword_tags: string[];
  organization_industries: string[];
  technologies: string[];
  /** Yes/no questions about each company's website, from a free-text search. */
  site_checks?: string[];
};

export type IcpPersona = { pains: string[]; angle: string };
export type IcpExclusions = {
  domains: string[];
  company_names: string[];
  /** Never email people located in, or at companies based in, these countries. */
  countries?: string[];
  /** Never email anyone these projects (websites) already found. */
  projects?: string[];
  /** Never email anyone on these uploaded lists (ids). */
  lists?: string[];
};

/** Email these people first, before searching. */
export type IcpIncludes = { projects?: string[]; lists?: string[] };

/** A CSV of people you uploaded, kept under the file's name. */
export type ProspectListSummary = {
  id: string;
  name: string;
  rows: number;
  /** Rows with an email: prospects already. */
  people: number;
  /** Rows with only a LinkedIn URL: looked up (paid) when a segment uses them. */
  linkedin_only?: number;
  created_at: string;
};

export type AudienceOptions = {
  projects: { site: string; segments: number; people: number; last_started: string }[];
  lists: ProspectListSummary[];
};

export type IcpDraft = {
  name: string;
  description: string;
  filters: IcpFilters;
  persona: IcpPersona;
  exclusions: IcpExclusions;
  includes?: IcpIncludes;
};

export type Icp = IcpDraft & {
  id: string;
  source: "website_ai" | "user" | "search";
  /** The website these people are emailed for (a search's segment goes under it). */
  seller_website?: string;
  estimated_total: number | null;
  is_exhausted: boolean;
  is_active: boolean;
  created_at: string;
  updated_at: string;
};

/** A free-text search turned into filters, website checks and honest notes. */
export type SearchPlan = {
  name: string;
  description: string;
  filters: Partial<IcpFilters>;
  persona: IcpPersona;
  exclusions: IcpExclusions;
  fit_score: number;
  site_checks: string[];
  notes: string[];
};

export type SearchPerson = {
  id: string;
  first_name: string;
  last_name: string;
  title: string;
  seniority: string;
  company: string;
  domain: string;
  industry: string;
  employees: number | null;
  location: string;
};

export type ProspectSearchResult = {
  plan: SearchPlan;
  total: number;
  page: number;
  per_page: number;
  has_more: boolean;
  people: SearchPerson[];
};

export type SiteCheckStatus = "match" | "no_match" | "unknown";

export type SiteCheck = {
  domain: string;
  status: SiteCheckStatus;
  results: { check: string; answer: "yes" | "no" | "unclear"; evidence: string }[];
  reason: string;
};

export type IcpPreview = {
  total: number;
  sample: {
    first_name: string;
    last_name: string;
    title: string;
    company: string;
    location: string;
  }[];
};

export type CampaignStatus = "draft" | "active" | "paused" | "completed" | "stopped";
export type CampaignMode = "review_first" | "autopilot" | "manual";

export const MODE_LABEL: Record<CampaignMode, string> = {
  autopilot: "Full autopilot",
  review_first: "Review first",
  manual: "Manual",
};

/** Tone presets offered for autopilot; anything else is typed by the user. */
export const TONE_PRESETS = ["Friendly", "Professional", "Direct", "Casual"] as const;

/** A person found for a segment who waits for you (manual: to write; review first: to approve). */
export type CampaignDraft = {
  id: string;
  lead_id: string;
  name: string;
  title: string;
  company: string;
  /** Hidden (t•••@s•••.io): the team sends from here, the address isn't for copying. */
  email: string;
  /** Quill's first line for this person (the {personalized_line}). */
  opener?: string;
  /** "you" once you edited this person's emails. */
  written_by?: string;
  /** "drafted" (waiting) or "enrolled" (in the sequence; listed with live). */
  stage?: string;
  /** sent: this email already went out (live only), so it can't change. */
  emails: { step: number; delay_days: number; subject: string; body: string; sent?: boolean }[];
};

export type CampaignBudget = {
  max_total_credits: number | null;
  max_daily_credits: number | null;
  max_leads_per_day: number | null;
  end_date: string | null;
};

export type CampaignStats = {
  sourced: number;
  enriched: number;
  enrolled: number;
  sent: number;
  replied: number;
  positive: number;
  meetings: number;
  /** Found and waiting for you (approval, or your emails in manual mode). */
  waiting?: number;
  /** Unsubscribed from this segment's emails (link or reply). */
  unsubscribed?: number;
  /** Stopped or skipped: on the do-not-contact list. */
  excluded?: number;
  credits_spent: number | string;
};

export type Campaign = {
  id: string;
  name: string;
  icp: string;
  icp_name: string;
  status: CampaignStatus;
  pause_reason?: string | null;
  mode: CampaignMode;
  /** How Quill sounds for this segment; "" = the company profile's tone. */
  tone?: string;
  mailbox_ids: string[];
  email_sequence: string | null;
  budget: CampaignBudget;
  stats: CampaignStats;
  review_batch_size?: number;
  /** Before a mailbox: people to find and draft first (0 = the whole segment). */
  sample_size?: number;
  review_approved?: boolean;
  performance?: SegmentPerformance;
  capacity_weight?: number | string;
  auto_created?: boolean;
  fit_score?: number | null;
  /** Website whose run created the segment; "" when made by hand. */
  source_website?: string;
  /** Planned email + LinkedIn sequence; [] for classic email-only segments. */
  channel_steps?: ChannelStep[];
  linkedin_sequence?: string | null;
  created_at: string;
  updated_at: string;
};

/* ---------- Multichannel sequence ---------- */

export type ChannelKind = "email" | "linkedin";
export type ChannelAction = "email" | "view_profile" | "invite" | "message";
export type ChannelStep = {
  channel: ChannelKind;
  action: ChannelAction;
  wait_days: number;
  /** Email copy (Quill's brief; tailored to each prospect). */
  subject?: string;
  body?: string;
  /** LinkedIn note (invite; "" = no note) or message text. */
  text?: string;
};

export type LinkedInAccount = {
  id: string;
  label?: string;
  status: string;
  profile_name?: string | null;
  profile_image_url?: string | null;
  profile_headline?: string | null;
  linkedin_username?: string;
};

export type CampaignEstimate = {
  cost_per_lead: number | string;
  credits_available: number | string;
  estimated_leads: number;
  daily_capacity: number;
};

export type CampaignLeadStage =
  | "sourced"
  | "enriched"
  | "verified"
  | "drafted"
  | "enrolled"
  | "replied"
  | "interested"
  | "meeting"
  | "not_interested"
  | "bounced"
  | "unsubscribed"
  | "finished"
  | "skipped"
  | "excluded"
  | "failed";

export type CampaignLead = {
  id: string;
  lead_id: string | null;
  name: string;
  title: string;
  company: string;
  email: string;
  stage: CampaignLeadStage;
  personalization?: { opener?: string } | null;
  credits_spent: number | string;
  updated_at: string;
  error?: string | null;
  /** From the prospect's company, once unlocked ("" before). */
  domain?: string;
  country?: string;
  company_size?: string;
  linkedin_url?: string;
};

/** One company in a segment, with how many of its people the segment has. */
export type SegmentCompany = {
  id: string;
  name: string;
  domain: string;
  description: string;
  country: string;
  company_size: string;
  industry: string;
  linkedin_url: string;
  people: number;
};

export type InsightCount = { key: string; count: number };
export type ReplyRow = { key: string; contacted: number; replied: number; hot: number };

/** A segment's audience and results (Leads breakdown + Progress tab). */
export type SegmentInsights = {
  /** The company this segment's emails are written as. */
  seller?: { company_name: string; offering: string; from_project: boolean };
  people: number;
  companies: number;
  geography: InsightCount[];
  company_size: InsightCount[];
  reach: { emailable: number; unusable: number; checking: number };
  replies: { country: ReplyRow[]; company_size: ReplyRow[]; title: ReplyRow[] };
};

export type Account = {
  id: string;
  name: string;
  domain: string;
  industry: string;
  employee_count: number | null;
  city: string;
  country: string;
  linkedin_url: string;
  website_url: string;
  contacts_count: number;
  created_at: string;
};

export type Paginated<T> = {
  count: number;
  next: string | null;
  previous: string | null;
  results: T[];
};

export type Mailbox = {
  id: string;
  email_address: string;
  display_name?: string;
  provider: string;
  status: string;
  is_default?: boolean;
};

export const EMPTY_FILTERS: IcpFilters = {
  person_titles: [],
  person_seniorities: [],
  person_locations: [],
  organization_num_employees_ranges: [],
  organization_locations: [],
  q_organization_keyword_tags: [],
  organization_industries: [],
  technologies: [],
};

export const EMPTY_ICP_DRAFT: IcpDraft = {
  name: "",
  description: "",
  filters: EMPTY_FILTERS,
  persona: { pains: [], angle: "" },
  exclusions: { domains: [], company_names: [] },
};

export const EMPTY_BUDGET: CampaignBudget = {
  max_total_credits: null,
  max_daily_credits: null,
  max_leads_per_day: null,
  end_date: null,
};

/* ---------- Autostart: website in, running agent out ---------- */

export type AutostartStepKey = "learn" | "segments" | "prospects" | "emails" | "send";
export type AutostartStepStatus = "pending" | "running" | "done" | "failed" | "blocked" | "review";
export type AutostartJobStatus = "running" | "waiting" | "done" | "failed";
export type AutostartBlocker = "" | "mailbox" | "credits" | "review";

export type AutostartChatMessage = { role: "user" | "atlas"; text: string; at: string };

/** While autostart waits for you: the segments Atlas proposed, to pick, edit and approve. */
export type AutostartReview = {
  approved: boolean;
  segments: (Icp & { fit_score?: number | null })[];
  booking_url: string;
  chat: AutostartChatMessage[];
  max_segments: number;
  /** People to find per segment before a mailbox (0 = all). */
  sample_size?: number;
  cost_per_lead?: number;
  has_mailbox?: boolean;
};

export type AutostartStep = {
  key: AutostartStepKey;
  label: string;
  status: AutostartStepStatus;
  detail?: string;
};

export type AutostartJob = {
  id: string;
  status: AutostartJobStatus;
  blocker: AutostartBlocker;
  error?: string;
  website_url?: string;
  description?: string;
  started_at: string;
  finished_at?: string | null;
  campaign_ids: string[];
  steps: AutostartStep[];
  review?: AutostartReview | null;
  /** What Atlas learned about this run's company (the workspace profile holds only the latest site). */
  company?: Partial<CompanyProfile>;
};

export type ProjectRun = {
  id: string;
  agent: "atlas" | "scout" | "quill" | "relay" | "echo";
  label: string;
  detail: string;
  result: string;
  status: "running" | "done" | "failed";
  done: number;
  total: number | null;
  segment: string;
  started_at: string;
  finished_at: string | null;
};

export type ProjectSegmentStats = {
  id: string;
  name: string;
  status: CampaignStatus;
  auto_created: boolean;
  pause_reason: string;
  found: number;
  written: number;
  waiting: number;
  sent: number;
  opened: number;
  replied: number;
  positive: number;
  meetings: number;
  bounced: number;
  unsubscribed: number;
  credits_spent: string;
  last_run_at: string | null;
};

export type ProjectOverview = {
  site: string;
  segments: ProjectSegmentStats[];
  totals: Omit<ProjectSegmentStats, "id" | "name" | "status" | "auto_created" | "pause_reason" | "last_run_at"> & { segments: number; companies: number };
  daily: { date: string; found: number; sent: number; replies: number }[];
  running: ProjectRun[];
  finished: ProjectRun[];
  activity: { id: string; agent: ProjectRun["agent"]; kind: string; text: string; segment: string; at: string }[];
};

export type AutostartInput = {
  website_url?: string;
  description?: string;
  booking_url?: string;
  restart?: boolean;
};

export const AUTOSTART_STEPS: { key: AutostartStepKey; label: string }[] = [
  { key: "learn", label: "Learning what you sell" },
  { key: "segments", label: "Figuring out who buys it" },
  { key: "prospects", label: "Finding those exact people" },
  { key: "emails", label: "Writing each a personal email" },
  { key: "send", label: "Sending and handling replies" },
];

/* ---------- Event prospecting: hashtags → LinkedIn posts → Apollo → prospects ---------- */

export type EventDetails = {
  event_name: string;
  event_description?: string;
  event_url?: string;
  event_date?: string;
  event_location?: string;
};

export type EventRole = "attending" | "exhibiting" | "sponsoring" | "speaking";

export type EventPersonStatus = "pending" | "queued" | "added" | "existing" | "not_found" | "no_credits" | "failed";

export type EventPerson = {
  id: number;
  name: string;
  headline: string;
  company_guess?: string;
  profile_url: string;
  handle: string;
  post_url: string;
  post_text?: string;
  hashtag: string;
  engagement: number;
  /** Group id, "" when AI left the person out. */
  group: string;
  status: EventPersonStatus;
  lead_id?: string;
  email?: string;
  title?: string;
  company?: string;
};

export type EventGroup = {
  id: string;
  name: string;
  description: string;
  who: string;
  goal: string;
  people: number;
  companies: number;
};

export type EventStep = {
  key: "search" | "group" | "enrich" | "save";
  label: string;
  status: "pending" | "running" | "done" | "failed";
  detail?: string;
};

export type EventJobStatus = "searching" | "ready" | "adding" | "done" | "failed";

export type EventProspectJob = EventDetails & {
  id: string;
  status: EventJobStatus;
  error?: string;
  event_role: EventRole;
  booth: string;
  hashtags: string[];
  max_people: number;
  posts_found: number;
  people_found: number;
  prospects_added: number;
  groups: EventGroup[];
  steps: EventStep[];
  campaign_ids: string[];
  people?: EventPerson[];
  started_at: string;
  finished_at?: string | null;
};

export type EventSequenceStep = { delay_days: number; subject: string; body: string };

export type EventStartInput = EventDetails & {
  event_role?: EventRole;
  booth?: string;
  hashtags: string[];
  max_people?: number;
};

/* ---------- Overview (agent dashboard) ---------- */

export type SegmentPerformance = "learning" | "scaling" | "working" | "underperforming";

export type OverviewSegment = {
  campaign_id: string;
  icp_id: string;
  name: string;
  description?: string;
  fit_score: number | null;
  status: CampaignStatus;
  pause_reason?: string;
  performance: SegmentPerformance;
  capacity_weight?: number | string;
  prospects: number;
  sent: number;
  replies: number;
  hot_leads: number;
  reply_rate: number | null;
  credits_spent: number | string;
};

export type ReplyIntent =
  | "interested"
  | "meeting"
  | "question"
  | "objection"
  | "referral"
  | "not_interested"
  | "unsubscribe"
  | "out_of_office"
  | "auto_reply"
  | "other";

export type ReplyAction =
  | "pending"
  | "auto_replied"
  | "draft_ready"
  | "sent"
  | "stopped"
  | "rescheduled"
  | "dismissed"
  | "none"
  | "failed";

export type HotLead = {
  triage_id: string;
  lead_id: string | null;
  name: string;
  title: string;
  company: string;
  email: string;
  intent: ReplyIntent;
  summary: string;
  received_at: string | null;
  action: ReplyAction;
  campaign_id?: string | null;
  campaign_name?: string | null;
};

export type Overview = {
  profile: Pick<
    CompanyProfile,
    "company_name" | "website_url" | "status" | "booking_url" | "reply_mode"
  > | null;
  job: AutostartJob | null;
  credits: { available: number | string; spent_7d: number | string; spent_total: number | string };
  counts: { prospects: number; emailed: number; replies: number; hot_leads: number; meetings: number };
  cost_per_hot_lead: number | string | null;
  blocker: AutostartBlocker;
  mailboxes_connected: number;
  segments: OverviewSegment[];
  hot_leads: HotLead[];
  activity: { at: string; text: string; agent?: string }[];
};

export type AgentCommandAction = {
  type: "add_segment" | "pause_segment" | "resume_segment" | "set_reply_mode" | "set_booking_url" | "none";
  label: string;
  ok: boolean;
  campaign_id?: string | null;
};

export type AgentCommandResult = { reply: string; actions: AgentCommandAction[] };

export type ActivityItem = {
  id?: string;
  at: string;
  text: string;
  agent?: string;
  kind?: string;
  campaign_id?: string | null;
  lead_id?: string | null;
};

export type ActivityPage = { results: ActivityItem[]; next: string | null };

export type LiveAgentStatus = "running" | "idle" | "waiting" | "blocked";

export type AgentStep = { at: string; kind: string; text: string };

export type LiveAgent = {
  id: "atlas" | "scout" | "quill" | "relay" | "echo";
  status: LiveAgentStatus;
  current: {
    label: string;
    detail: string;
    started_at: string;
    progress: { done: number; total: number | null } | null;
    steps?: AgentStep[];
    cost_usd?: number;
  } | null;
  last_run: {
    label: string;
    result: string;
    finished_at: string;
    status: "done" | "failed";
    /** What the agent did, step by step (agents that work in a loop). */
    steps?: AgentStep[];
    cost_usd?: number;
  } | null;
  queue: { key: string; label: string; count: number }[];
  next_run_at: string | null;
  note: string;
  capacity: { used: number; limit: number } | null;
  recent: { id: string; at: string; text: string; kind: string }[];
};

export type LiveHandoff = {
  id: string;
  from: LiveAgent["id"] | "you";
  to: LiveAgent["id"] | "you";
  at: string;
  text: string;
};

export type AgentsLive = {
  now: string;
  paused: boolean;
  scheduler: { interval_seconds: number; last_tick_at: string | null; next_tick_at: string | null };
  summary: { working: number; waiting_on_you: number; blocked?: number };
  agents: LiveAgent[];
  handoffs: LiveHandoff[];
  /** Only on pause/resume: segments that couldn't be resumed, and why. */
  problems?: string[];
};

export type ProspectEmail = {
  id: string;
  direction: "out" | "in";
  kind: "sequence" | "agent_reply" | "reply" | "manual";
  /** Who on the team wrote a manual email. */
  author?: string;
  new_thread?: boolean;
  agent: "quill" | "echo" | null;
  step: number | null;
  at: string | null;
  status: string;
  from: string;
  to: string;
  subject: string;
  body_html: string;
  body_text: string;
  opened_at?: string | null;
  replied_at?: string | null;
  bounced?: boolean;
  error?: string;
  intent?: ReplyIntent | "";
  summary?: string;
  action?: ReplyAction | "";
  segment: { id: string; name: string } | null;
};

/** A written email that is waiting for its send time. */
export type UpcomingEmail = {
  step: number;
  subject: string;
  body_html?: string;
  to?: string;
  from?: string;
  at: string;
  segment: { id: string; name: string } | null;
  /** The prospect's IANA zone when the send is timed to their local hours. */
  recipient_timezone?: string;
};

/** Emails Quill wrote that aren't scheduled yet, and why. */
export type DraftedSequence = {
  segment: { id: string; name: string };
  blocker: "mailbox" | "segment" | "manual" | "approval" | "next_run";
  to: string;
  emails: { step: number; delay_days: number; subject: string; body_html: string }[];
};

/** What Quill read on the prospect's company website before writing. */
export type CompanyResearch = {
  company: string;
  source_url: string;
  /** Pages Quill's research agent read the facts on. */
  sources?: string[];
  researched_at: string | null;
  by_agent?: boolean;
  what_they_do: string;
  who_they_sell_to: string;
  details: string[];
  angles: string[];
  /** Public facts about the person's work, each with where it was found. */
  person?: { text: string; source_url: string }[];
};

export type ProspectEmails = {
  messages: ProspectEmail[];
  upcoming: UpcomingEmail[];
  drafts?: DraftedSequence[];
  research?: CompanyResearch | null;
  summary: { sent: number; opened: number; replies: number; answered: number; by_you?: number };
};

/* ---------- Insights ---------- */

export type InsightsTotals = {
  found: number;
  sent: number;
  replies: number;
  hot_leads: number;
  meetings: number;
  credits: number;
  reply_rate: number | null;
  cost_per_hot_lead: number | null;
};

export type InsightsSegment = {
  id: string;
  name: string;
  status: CampaignStatus;
  performance: SegmentPerformance;
  fit_score: number | null;
  found: number;
  sent: number;
  replies: number;
  hot: number;
  meetings: number;
  reply_rate: number | null;
  credits: number;
  cost_per_hot: number | null;
};

export type Insights = {
  days: number;
  start: string;
  end: string;
  totals: InsightsTotals;
  previous: InsightsTotals;
  daily: { date: string; sent: number; replies: number; hot_leads: number }[];
  segments: InsightsSegment[];
  agents: { agent: string; total: number; kinds: { kind: string; count: number }[] }[];
  intents: { intent: ReplyIntent; count: number }[];
};

/* ---------- Reply agent ---------- */

export type TriagedReply = {
  id: string;
  thread_id: string | null;
  intent: ReplyIntent | "";
  confidence: number | null;
  summary: string;
  action: ReplyAction;
  draft: string;
  sent_body: string;
  error?: string;
  /** A time the prospect asked for that Echo confirmed is free; booked when the reply is sent. */
  meeting_at?: string | null;
  meeting_link?: string;
  received_at: string | null;
  snippet: string;
  lead: { id: string | null; slug?: string; name: string; title: string; company: string; email: string };
  campaign: { id: string; name: string } | null;
};

export const INTENT_LABEL: Record<ReplyIntent, string> = {
  interested: "Interested",
  meeting: "Wants to meet",
  question: "Question",
  objection: "Objection",
  referral: "Referral",
  not_interested: "Not interested",
  unsubscribe: "Unsubscribe",
  out_of_office: "Out of office",
  auto_reply: "Auto-reply",
  other: "Other",
};

export const ACTION_LABEL: Record<ReplyAction, string> = {
  pending: "Analyzing",
  auto_replied: "AI replied",
  draft_ready: "Draft ready",
  sent: "Sent",
  stopped: "Sequence stopped",
  rescheduled: "Follow-ups rescheduled",
  dismissed: "Dismissed",
  none: "No action",
  failed: "Failed",
};

export const PERFORMANCE_LABEL: Record<SegmentPerformance, string> = {
  learning: "Learning",
  scaling: "Scaling",
  working: "Working",
  underperforming: "Underperforming",
};

/** Hot = a reply worth a human's attention. */
export const HOT_INTENTS: ReplyIntent[] = ["interested", "meeting", "question", "referral"];

function isNotFound(err: unknown): boolean {
  const e = err as { status?: number; response?: { status?: number } } | null;
  return e?.status === 404 || e?.response?.status === 404;
}

/** Longest "describe your ideal customer" text the API takes (ICPFromTextSerializer). */
export const ICP_TEXT_LIMIT = 2000;

const base = (workspaceId: string) => `/v1/${workspaceId}/outbound`;

/** Lists come back paginated or as a bare array depending on the endpoint. */
export function listResults<T>(data: Paginated<T> | T[] | null | undefined): T[] {
  if (!data) return [];
  return Array.isArray(data) ? data : data.results ?? [];
}

/** Normalises an ICP from the API so every filter array exists. */
export function normalizeIcpDraft<T extends Partial<IcpDraft>>(icp: T): T & IcpDraft {
  return {
    ...icp,
    name: icp.name ?? "",
    description: icp.description ?? "",
    filters: { ...EMPTY_FILTERS, ...(icp.filters ?? {}) },
    persona: { pains: [], angle: "", ...(icp.persona ?? {}) },
    exclusions: { domains: [], company_names: [], ...(icp.exclusions ?? {}) },
  } as T & IcpDraft;
}

export type LockedProspect = {
  id: string;
  name: string;
  title: string;
  company: string;
  segment_id: string;
  segment: string;
  reason: string;
  found_at: string;
};

export type LockedProspects = { count: number; results: LockedProspect[] };

/* ------------------------------------------------------------------ */
/* Do not contact                                                      */
/* ------------------------------------------------------------------ */

export type ExclusionKind = "email" | "domain";

export type Exclusion = {
  id: string;
  kind: ExclusionKind;
  value: string;
  source: "upload" | "manual";
  list_name: string;
  created_at: string;
};

export type ExclusionSummary = {
  emails: number;
  domains: number;
  unsubscribed: number;
  /** Prospects stopped or skipped because of the list. */
  excluded_prospects: number;
};

export type ExclusionPreview = {
  emails: number;
  domains: number;
  new: number;
  already: number;
  unreadable: number;
  personal_domains: string[];
  truncated: boolean;
  matched_prospects: number;
  sample: string[];
};

export type ExclusionResult = {
  added: number;
  already: number;
  unreadable: number;
  personal_domains: string[];
  truncated: boolean;
  stopped_prospects: number;
  summary: ExclusionSummary;
};

export type Unsubscribe = {
  id: string;
  email: string;
  source: "link" | "manual" | "bounce" | "reply";
  unsubscribed_at: string | null;
  lead_id: string | null;
  name: string;
  company: string;
  title: string;
  segment: { id: string; name: string } | null;
  step_order: number | null;
  subject: string;
  sent_at: string | null;
};

export type ExclusionInput = { file?: File; text?: string; list_name?: string };

function exclusionBody(input: ExclusionInput, dryRun: boolean): FormData | Record<string, unknown> {
  if (input.file) {
    const form = new FormData();
    form.append("file", input.file);
    if (input.list_name) form.append("list_name", input.list_name);
    if (dryRun) form.append("dry_run", "1");
    return form;
  }
  return { text: input.text ?? "", list_name: input.list_name ?? "", ...(dryRun ? { dry_run: true } : {}) };
}

function query(params: Record<string, string | number | undefined>): string {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== "") qs.set(k, String(v));
  const s = qs.toString();
  return s ? `?${s}` : "";
}

export const outbound = {
  /** Projects and uploaded lists a segment can include or leave out. */
  audienceOptions: (ws: string): Promise<AudienceOptions> => apiClient.get(`${base(ws)}/audience-options/`),
  listProspectLists: (ws: string): Promise<ProspectListSummary[]> => apiClient.get(`${base(ws)}/prospect-lists/`),
  /** Store a CSV (email or LinkedIn URL per row) as a list named after the file. */
  uploadProspectList: (ws: string, file: File, name?: string): Promise<ProspectListSummary> => {
    const form = new FormData();
    form.append("file", file);
    if (name) form.append("name", name);
    return apiClient.post(`${base(ws)}/prospect-lists/`, form);
  },
  deleteProspectList: (ws: string, id: string) => apiClient.delete(`${base(ws)}/prospect-lists/${id}/`),
  /** The do-not-contact list, with counts for the whole workspace. */
  listExclusions: (
    ws: string,
    params: { q?: string; kind?: ExclusionKind | ""; page?: number } = {},
  ): Promise<Paginated<Exclusion> & { summary: ExclusionSummary }> =>
    apiClient.get(`${base(ws)}/exclusions/${query(params)}`),
  /** What adding this list would do. Changes nothing. */
  previewExclusions: (ws: string, input: ExclusionInput): Promise<ExclusionPreview> =>
    apiClient.post(`${base(ws)}/exclusions/`, exclusionBody(input, true)),
  /** Save the list; prospects on it stop at once. */
  addExclusions: (ws: string, input: ExclusionInput): Promise<ExclusionResult> =>
    apiClient.post(`${base(ws)}/exclusions/`, exclusionBody(input, false)),
  removeExclusions: (ws: string, ids: string[]): Promise<{ removed: number; summary: ExclusionSummary }> =>
    apiClient.delete(`${base(ws)}/exclusions/`, { body: JSON.stringify({ ids }) }),
  listUnsubscribes: (
    ws: string,
    params: { q?: string; page?: number } = {},
  ): Promise<Paginated<Unsubscribe> & { summary: ExclusionSummary }> =>
    apiClient.get(`${base(ws)}/unsubscribes/${query(params)}`),
  /** Icons the websites behind this workspace's segments declare for themselves. */
  siteIcons: (ws: string): Promise<{ icons: Record<string, string> }> => apiClient.get(`${base(ws)}/site-icons/`),
  getCompanyProfile: (ws: string): Promise<CompanyProfile> =>
    apiClient.get(`${base(ws)}/company-profile/`),
  saveCompanyProfile: (ws: string, data: Partial<CompanyProfile>): Promise<CompanyProfile> =>
    apiClient.put(`${base(ws)}/company-profile/`, data),
  analyzeWebsite: (ws: string, website_url: string): Promise<{ status: CompanyProfileStatus }> =>
    apiClient.post(`${base(ws)}/company-profile/analyze/`, { website_url }),

  listIcps: (ws: string): Promise<Paginated<Icp> | Icp[]> => apiClient.get(`${base(ws)}/icps/`),
  getIcp: (ws: string, id: string): Promise<Icp> => apiClient.get(`${base(ws)}/icps/${id}/`),
  createIcp: (ws: string, data: Partial<IcpDraft> & { source?: Icp["source"] }): Promise<Icp> =>
    apiClient.post(`${base(ws)}/icps/`, data),
  updateIcp: (ws: string, id: string, data: Partial<Icp>): Promise<Icp> =>
    apiClient.patch(`${base(ws)}/icps/${id}/`, data),
  deleteIcp: (ws: string, id: string) => apiClient.delete(`${base(ws)}/icps/${id}/`),
  icpFromText: (ws: string, text: string): Promise<IcpDraft & { includes?: IcpIncludes; audience_summary?: string }> =>
    apiClient.post(`${base(ws)}/icps/from-text/`, { text }),
  /** Run a saved segment on autopilot now: every connected mailbox, no review step.
   * Without a mailbox the campaign waits and starts once one is connected. */
  autostartSegment: (ws: string, icpId: string): Promise<Campaign> =>
    apiClient.post(`${base(ws)}/icps/${icpId}/autostart/`, {}),
  previewIcp: (ws: string, id: string): Promise<IcpPreview> =>
    apiClient.post(`${base(ws)}/icps/${id}/preview/`, {}),
  /** {text}: AI plans the search. {plan, page}: re-run an edited plan or page on (no AI). */
  searchProspects: (
    ws: string,
    body: { text: string } | { plan: SearchPlan; page?: number },
  ): Promise<ProspectSearchResult> => apiClient.post(`${base(ws)}/prospects/search/`, body),
  checkSites: (
    ws: string,
    checks: string[],
    domains: string[],
  ): Promise<{ results: SiteCheck[]; credits_charged: string }> =>
    apiClient.post(`${base(ws)}/prospects/check-sites/`, { checks, domains }),

  listCampaigns: (ws: string): Promise<Paginated<Campaign> | Campaign[]> =>
    apiClient.get(`${base(ws)}/campaigns/`),
  getCampaign: (ws: string, id: string): Promise<Campaign> =>
    apiClient.get(`${base(ws)}/campaigns/${id}/`),
  updateCampaign: (ws: string, id: string, data: Partial<Campaign>): Promise<Campaign> =>
    apiClient.patch(`${base(ws)}/campaigns/${id}/`, data),
  deleteCampaign: (ws: string, id: string) => apiClient.delete(`${base(ws)}/campaigns/${id}/`),
  autoCreateCampaign: (
    ws: string,
    data: {
      icp_id: string;
      mailbox_ids: string[];
      mode: CampaignMode;
      tone?: string;
      /** Save as draft: no mailbox needed yet. */
      draft?: boolean;
      budget: CampaignBudget;
      name?: string;
      channel_steps?: ChannelStep[];
      linkedin_connection_ids?: string[];
    },
  ): Promise<Campaign> => apiClient.post(`${base(ws)}/campaigns/auto-create/`, data),
  writeCopy: (ws: string, data: { icp_id: string; channel_steps: ChannelStep[]; tone?: string }): Promise<{ steps: ChannelStep[] }> =>
    apiClient.post(`${base(ws)}/campaigns/write-copy/`, data),
  listLinkedInAccounts: (ws: string): Promise<LinkedInAccount[]> =>
    apiClient
      .get(`/v1/${ws}/linkedin-connections/`)
      .then((r: unknown) => listResults(r as Paginated<LinkedInAccount> | LinkedInAccount[])),
  launchCampaign: (ws: string, id: string): Promise<Campaign> =>
    apiClient.post(`${base(ws)}/campaigns/${id}/launch/`, {}),
  pauseCampaign: (ws: string, id: string): Promise<Campaign> =>
    apiClient.post(`${base(ws)}/campaigns/${id}/pause/`, {}),
  resumeCampaign: (ws: string, id: string): Promise<Campaign> =>
    apiClient.post(`${base(ws)}/campaigns/${id}/resume/`, {}),
  /** Review-first: approve the drafted batch, enroll it and switch to autopilot. */
  approveCampaign: (ws: string, id: string): Promise<Campaign> =>
    apiClient.post(`${base(ws)}/campaigns/${id}/approve/`, {}),
  /** The segment's steps as the sequence builder edits them; locked = people are in it. */
  getCampaignSequence: (ws: string, id: string): Promise<{ steps: ChannelStep[]; locked: boolean }> =>
    apiClient.get(`${base(ws)}/campaigns/${id}/sequence/`),
  saveCampaignSequence: (ws: string, id: string, steps: ChannelStep[]): Promise<{ steps: ChannelStep[]; locked: boolean }> =>
    apiClient.put(`${base(ws)}/campaigns/${id}/sequence/`, { channel_steps: steps }),
  /** People waiting for you in a segment, with their emails. */
  /** live: also people already in the sequence, whose unsent emails can still change. */
  listCampaignDrafts: (ws: string, id: string, opts?: { live?: boolean }): Promise<{
    mode: CampaignMode;
    drafts: CampaignDraft[];
    /** Credits "Send now" takes for one person. */
    send_cost?: string;
    /** Credits finding one person took (already spent). */
    lead_cost?: string;
    /** A mailbox can send for this segment. */
    can_send?: boolean;
  }> =>
    apiClient.get(`${base(ws)}/campaigns/${id}/drafts/${opts?.live ? "?live=1" : ""}`),
  /** Manual: save the emails you wrote for one person; send=true schedules them. */
  saveCampaignDraft: (
    ws: string,
    id: string,
    draftId: string,
    data: { emails: { step: number; subject: string; body: string }[]; send: boolean },
  ): Promise<{ id: string; stage: string }> =>
    apiClient.post(`${base(ws)}/campaigns/${id}/drafts/${draftId}/`, data),
  /** Send this person's next email now (they join the sequence if they were waiting). */
  sendDraftNow: (ws: string, id: string, draftId: string): Promise<{ id: string; stage: string; step: number; cost: string }> =>
    apiClient.post(`${base(ws)}/campaigns/${id}/drafts/${draftId}/send-now/`, {}),
  getCampaignEstimate: (ws: string, id: string): Promise<CampaignEstimate> =>
    apiClient.get(`${base(ws)}/campaigns/${id}/estimate/`),
  listCampaignLeads: (
    ws: string,
    id: string,
    params: { stage?: string; page?: number; q?: string; page_size?: number },
  ): Promise<Paginated<CampaignLead> & { stage_counts?: Partial<Record<CampaignLeadStage, number>> }> =>
    apiClient.get(`${base(ws)}/campaigns/${id}/leads/`, {
      params: Object.fromEntries(
        Object.entries(params).filter(([, v]) => v !== undefined && v !== "" && v !== "all"),
      ),
    }),

  getCampaignInsights: (ws: string, id: string): Promise<SegmentInsights> =>
    apiClient.get(`${base(ws)}/campaigns/${id}/insights/`),
  listCampaignCompanies: (
    ws: string,
    id: string,
    params: { page?: number; q?: string },
  ): Promise<Paginated<SegmentCompany>> =>
    apiClient.get(`${base(ws)}/campaigns/${id}/companies/`, {
      params: Object.fromEntries(Object.entries(params).filter(([, v]) => v !== undefined && v !== "")),
    }),

  listAccounts: (
    ws: string,
    params: { search?: string; page?: number },
  ): Promise<Paginated<Account>> =>
    apiClient.get(`${base(ws)}/accounts/`, {
      params: Object.fromEntries(
        Object.entries(params).filter(([, v]) => v !== undefined && v !== ""),
      ),
    }),
  getAccount: (ws: string, id: string): Promise<Account> =>
    apiClient.get(`${base(ws)}/accounts/${id}/`),

  /** Current autostart job, or null when none has run (404 also maps to null). */
  /** The newest setup run; with site (a host like "acme.io"), the newest for that website. */
  getAutostart: async (ws: string, opts?: { site?: string | null }): Promise<AutostartJob | null> => {
    try {
      const data = await apiClient.get(`${base(ws)}/autostart/${opts?.site ? `?site=${encodeURIComponent(opts.site)}` : ""}`);
      return data && (data as AutostartJob).id ? (data as AutostartJob) : null;
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  },
  /** Run these segments (and save the meeting link; "" clears it). */
  approveAutostart: (ws: string, jobId: string, data: { icp_ids: string[]; booking_url?: string; sample_size?: number }): Promise<AutostartJob> =>
    apiClient.post(`${base(ws)}/autostart/${jobId}/approve/`, data),
  /** Ask Atlas to change, add or drop the proposed segments. */
  /** One project (a website's segments): running now, done, analytics. */
  getProjectOverview: (ws: string, site: string): Promise<ProjectOverview> =>
    apiClient.get(`${base(ws)}/project/?site=${encodeURIComponent(site)}`),
  /** Change what one project (setup run) knows about its company. */
  saveAutostartCompany: (ws: string, jobId: string, data: Partial<CompanyProfile>): Promise<AutostartJob> =>
    apiClient.post(`${base(ws)}/autostart/${jobId}/company/`, data),
  chatAutostart: (ws: string, jobId: string, message: string): Promise<{ reply: string; review: AutostartReview }> =>
    apiClient.post(`${base(ws)}/autostart/${jobId}/chat/`, { message }),
  startAutostart: (ws: string, data: AutostartInput): Promise<AutostartJob> =>
    apiClient.post(`${base(ws)}/autostart/`, data),

  suggestEventHashtags: (ws: string, event: EventDetails): Promise<{ hashtags: string[] }> =>
    apiClient.post(`${base(ws)}/events/hashtags/`, event),
  readEventPage: (ws: string, event_url: string): Promise<Required<EventDetails> & { hashtags: string[] }> =>
    apiClient.post(`${base(ws)}/events/read/`, { event_url }),
  listEventJobs: (ws: string): Promise<{ results: EventProspectJob[] }> =>
    apiClient.get(`${base(ws)}/events/`),
  getEventJob: (ws: string, id: string): Promise<EventProspectJob> =>
    apiClient.get(`${base(ws)}/events/${id}/`),
  startEventJob: (ws: string, data: EventStartInput): Promise<EventProspectJob> =>
    apiClient.post(`${base(ws)}/events/`, data),
  addEventProspects: (ws: string, id: string, group_ids: string[]): Promise<EventProspectJob> =>
    apiClient.post(`${base(ws)}/events/${id}/add-prospects/`, { group_ids }),
  draftEventSequence: (ws: string, id: string, group_ids: string[]): Promise<{ steps: EventSequenceStep[] }> =>
    apiClient.post(`${base(ws)}/events/${id}/sequence/`, { group_ids }),
  createEventCampaign: (
    ws: string,
    id: string,
    data: {
      group_ids: string[];
      steps: EventSequenceStep[];
      mailbox_ids: string[];
      mode: CampaignMode;
      budget: CampaignBudget;
      name?: string;
    },
  ): Promise<Campaign> => apiClient.post(`${base(ws)}/events/${id}/campaign/`, data),
  getOverview: async (ws: string): Promise<Overview | null> => {
    try {
      return await apiClient.get(`${base(ws)}/overview/`);
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
  },
  /** Team activity, newest first, keyset-paginated (pass the previous page's `next`). */
  listActivity: (
    ws: string,
    cursor?: string | null,
    limit = 15,
    filters: { lead?: string; campaign?: string } = {},
  ): Promise<ActivityPage> =>
    apiClient.get(`${base(ws)}/activity/`, {
      params: {
        limit,
        ...(cursor ? { cursor } : {}),
        ...(filters.lead ? { lead: filters.lead } : {}),
        ...(filters.campaign ? { campaign: filters.campaign } : {}),
      },
    }),
  /** People Scout found but couldn't unlock yet (Apollo blocked the unlock). */
  listLockedProspects: (ws: string): Promise<LockedProspects> =>
    apiClient.get(`${base(ws)}/prospects/locked/`),
  /** Every email between the team and one prospect (Emails tab). */
  getProspectEmails: (ws: string, leadId: string): Promise<ProspectEmails> =>
    apiClient.get(`${base(ws)}/prospects/${leadId}/emails/`),
  /** Send an email to the prospect: a reply in the latest thread, or a new email (needs a subject). */
  sendProspectEmail: (
    ws: string,
    leadId: string,
    data: { body: string; subject?: string; new_thread?: boolean },
  ): Promise<ProspectEmails> => apiClient.post(`${base(ws)}/prospects/${leadId}/emails/`, data),
  /** Outreach analytics for the last 7, 30 or 90 days. */
  getInsights: (ws: string, days: 7 | 30 | 90 = 30): Promise<Insights> =>
    apiClient.get(`${base(ws)}/insights/`, { params: { days } }),
  /** What every agent is doing right now (poll every few seconds). */
  getAgentsLive: (ws: string): Promise<AgentsLive> => apiClient.get(`${base(ws)}/agents/live/`),
  /** Pause or resume the whole team (all live segments). */
  setTeamPaused: (ws: string, paused: boolean): Promise<AgentsLive> =>
    apiClient.post(`${base(ws)}/agents/pause/`, { paused }),
  /** Natural-language instruction to the agent ("target schools in Pune", "pause UK"). */
  agentCommand: (ws: string, text: string): Promise<AgentCommandResult> =>
    apiClient.post(`${base(ws)}/agent/command/`, { text }),
  listReplies: async (
    ws: string,
    params: { intent?: string; action?: string; campaign?: string } = {},
  ): Promise<TriagedReply[]> => {
    try {
      const data = await apiClient.get(`${base(ws)}/replies/`, {
        params: Object.fromEntries(
          Object.entries(params).filter(([, v]) => v !== undefined && v !== "" && v !== "all"),
        ),
      });
      return listResults<TriagedReply>(data as Paginated<TriagedReply> | TriagedReply[]);
    } catch (err) {
      if (isNotFound(err)) return [];
      throw err;
    }
  },
  sendReply: (ws: string, id: string, body?: string): Promise<TriagedReply> =>
    apiClient.post(`${base(ws)}/replies/${id}/send/`, body ? { body } : {}),
  dismissReply: (ws: string, id: string): Promise<TriagedReply> =>
    apiClient.post(`${base(ws)}/replies/${id}/dismiss/`, {}),
  retriageReply: (ws: string, id: string): Promise<TriagedReply> =>
    apiClient.post(`${base(ws)}/replies/${id}/retriage/`, {}),

  listMailboxes: async (ws: string): Promise<Mailbox[]> => {
    const data = await apiClient.getMailboxConnections(ws);
    return listResults<Mailbox>(data);
  },
};

export function formatCredits(raw: number | string | null | undefined): string {
  const n = typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? ""));
  if (!Number.isFinite(n)) return "0";
  return (Math.round(n * 10) / 10).toLocaleString();
}

export function errorMessage(err: unknown, fallback: string): string {
  const e = err as { message?: string } | null;
  return (e && typeof e.message === "string" && e.message) || fallback;
}

export const CAMPAIGN_STATUS_LABEL: Record<CampaignStatus, string> = {
  draft: "Draft",
  active: "Running",
  paused: "Paused",
  completed: "Completed",
  stopped: "Stopped",
};

export const STAGE_LABEL: Record<CampaignLeadStage, string> = {
  sourced: "Sourced",
  enriched: "Enriched",
  verified: "Verified",
  drafted: "Drafted",
  enrolled: "Enrolled",
  replied: "Replied",
  interested: "Interested",
  meeting: "Meeting booked",
  not_interested: "Not interested",
  bounced: "Bounced",
  unsubscribed: "Unsubscribed",
  finished: "Finished",
  skipped: "Skipped",
  excluded: "Do not contact",
  failed: "Failed",
};

export const SENIORITY_OPTIONS = [
  "owner",
  "founder",
  "c_suite",
  "partner",
  "vp",
  "head",
  "director",
  "manager",
  "senior",
  "entry",
];

export const EMPLOYEE_RANGE_OPTIONS = [
  { value: "1,10", label: "1–10" },
  { value: "11,50", label: "11–50" },
  { value: "51,200", label: "51–200" },
  { value: "201,500", label: "201–500" },
  { value: "501,1000", label: "501–1,000" },
  { value: "1001,5000", label: "1,001–5,000" },
  { value: "5001,10000", label: "5,001–10,000" },
  { value: "10001,1000000", label: "10,001+" },
];
