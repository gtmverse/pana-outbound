/**
 * Event prospecting: merges pre-event signals and event intelligence (speakers,
 * exhibitors, sponsors) into one deduplicated list of contacts and companies.
 *
 * Labels are deliberately attendance-honest: only direct evidence (RSVP,
 * speaker listing) is described as participation; everything else is interest.
 */

import { domainOf, type Competitor, type IcpProfile } from "@/lib/icpProfiles";

export type ProspectSource = "signal" | "speaker" | "attendee" | "nearby";
export type CompanySource = "exhibitor" | "sponsor" | "signal" | "contacts" | "nearby";

export type ContactStatus = "hidden" | "enriching" | "unlocked" | "failed" | "lead";

export type ProspectContact = {
  key: string;
  source: ProspectSource;
  name: string;
  title: string;
  company: string;
  relationship: string;
  /** True only when the evidence directly confirms participation. */
  confirmedParticipation: boolean;
  fit: number | null;
  /** True when fit is estimated from title and company before the contact is unlocked. */
  fitIsEstimate: boolean;
  fitLabel: string;
  /** Attend likelihood 0–100 from the post evidence; null when not analysed. */
  likelihood: number | null;
  evidence: string;
  /** Short excerpt of the source post, when there is one. */
  quote?: string;
  evidenceDetail: string;
  nextStep: string;
  profileUrl: string;
  avatarUrl: string;
  email: string;
  phone: string;
  contactStatus: ContactStatus;
  leadSlug: string;
  signalId?: string;
  entityId?: string;
  suggestionId?: string;
  canConvertToLead: boolean;
  platform?: string;
  /** Raw signal type (event_page_rsvp, speaker_post, …) for signal contacts. */
  signalType?: string;
  /** ISO date of the post or RSVP behind a signal contact. */
  signalDate?: string;
  signalScore?: number | null;
  engagementCount?: number | null;
  postCount?: number;
  posts?: any[];
  roleLabels?: string[];
  attendLikelihood?: { score?: number; band?: string } | null;
  industry?: string;
  companySize?: string;
  annualRevenue?: string;
  fundingStage?: string;
  /** City, country, or both, when the source gives one. */
  location?: string;
  /** When we first found this person (scraped, imported or suggested). */
  foundAt?: string;
};

export type ProspectCompany = {
  key: string;
  source: CompanySource;
  name: string;
  domain: string;
  relationship: string;
  tier: string;
  detail: string;
  contactCount: number;
  matchTags: string[];
  excludedReason: string;
  /** Directory entity behind an exhibitor or sponsor, which can be enriched. */
  entityId?: string;
  enrichmentStatus?: string;
};

const SIGNAL_RELATIONSHIP: Record<string, string> = {
  event_page_rsvp: "RSVP’d on event page",
  speaker_post: "Speaker post",
  speaker_engagement: "Engaged with a speaker",
  hashtag_post: "Event interest",
  comment: "Event interest",
  repost: "Event interest",
  like: "Event interest",
  profile_mention: "Event mention",
};

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

/** Drop LinkedIn tagline noise after the first "|" (e.g. "Quest Global | Helping…"). */
function firstSegment(value: string): string {
  return value.split(/\s+\|\s+|\s*\|\s*/)[0].trim();
}

/** A headline fragment like "risk)" or a 120-char tagline is not a company name. */
function nameLike(company: string): string {
  return company.length >= 2 && company.length <= 50 && /^[A-Z0-9]/.test(company) ? company : "";
}

/** Words that mark the left side of "Title, Company" as a job title. */
const ROLE_WORDS =
  /\b(ceo|cto|cfo|coo|cmo|cro|cio|ciso|cpo|vp|svp|evp|avp|founder|co-?founder|owner|president|chair(man|woman)?|director|head|manager|lead|leader|partner|principal|engineer|developer|architect|consultant|analyst|specialist|officer|executive|associate|advisor|strategist|designer|recruiter|buyer|administrator|coordinator)\b/i;

/** Region or team names that follow a title but are not employers. */
const NOT_A_COMPANY =
  /^(emea|apac|amer|americas|latam|mena|dach|nordics|benelux|uk|us|usa|india|europe|asia|global|worldwide|international|north america|south asia|middle east|sales|marketing|operations|engineering|hr|it|product)$/i;

/** "CEO, NextGenSoft" or "Sales Director – Acme": a short title, then a separator, then the employer. */
function splitTitleCompany(head: string): { title: string; company: string } | null {
  const m = head.match(/^(.{2,60}?)\s*(?:,|\s[–—-]\s)\s*(.+)$/);
  if (!m) return null;
  const [, title, rest] = m;
  const company = nameLike(rest.split(/\s*[,–—]\s*|\s-\s/)[0].trim());
  if (!company || NOT_A_COMPANY.test(company) || !ROLE_WORDS.test(title) || title.split(/\s+/).length > 6) {
    return null;
  }
  return { title: title.trim(), company };
}

export function parseHeadline(headline: string) {
  if (!headline) return { title: "", company: "" };
  const parts = headline.split("·").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { title: firstSegment(parts[0]), company: nameLike(firstSegment(parts[parts.length - 1])) };
  }
  const head = firstSegment(headline);
  const at = head.match(/^(.+?)\s*(?:@|\sat\s)\s*(.+)$/i);
  if (at) return { title: at[1].trim(), company: nameLike(at[2].trim()) };
  return splitTitleCompany(head) ?? { title: head, company: "" };
}

export function fitLabel(score: number | null, estimate = false): string {
  if (score == null) return "Not scored";
  const label = score >= 70 ? "Strong match" : score >= 40 ? "Partial match" : "Weak match";
  return estimate ? `${label} (est.)` : label;
}

function isEstimate(breakdown: any): boolean {
  return breakdown?.score_basis === "estimate";
}

function likelihoodOf(s: any): number | null {
  const v = s?.attend_likelihood?.score;
  return typeof v === "number" ? v : null;
}

/**
 * Ranking score for "Highest relevance": ICP fit and attend likelihood weigh
 * the same. A missing value counts as 30 so unanalysed rows sit mid-low.
 */
export function relevanceScore(c: Pick<ProspectContact, "fit" | "likelihood">): number {
  return (c.fit ?? 30) * 0.5 + (c.likelihood ?? 30) * 0.5;
}

function relativeDate(iso: string): string {
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return "";
  const days = Math.max(0, Math.round((Date.now() - t) / 86_400_000));
  if (days === 0) return "today";
  if (days === 1) return "1 day ago";
  if (days < 60) return `${days} days ago`;
  return new Date(t).toLocaleDateString();
}

function signalContactStatus(s: any): ContactStatus {
  if (s.lead || s.review_status === "approved") return "lead";
  const status = str(s.enrichment_status);
  if (s.enriched_email || s.enriched_phone) return "unlocked";
  // Apollo matched the person but had no email or phone on file.
  if (status === "completed") return "failed";
  if (status === "pending" || status === "in_progress") return "enriching";
  if (status === "failed") return "failed";
  return "hidden";
}

export function contactFromSignal(s: any): ProspectContact {
  const headline = parseHeadline(str(s.social_headline));
  const confirmed = s.signal_type === "event_page_rsvp" || s.signal_type === "speaker_post";
  const when = relativeDate(str(s.signal_date || s.scraped_at));
  const relationship = SIGNAL_RELATIONSHIP[s.signal_type] || "Event interest";
  const score = typeof s.icp_score === "number" ? s.icp_score : null;
  const company = str(s.enriched_company) || headline.company;
  const post = str(s.post_content);
  return {
    key: `signal:${s.id}`,
    source: "signal",
    name: str(s.social_name) || str(s.social_handle) || "Unknown",
    title: headline.title,
    company,
    relationship,
    confirmedParticipation: confirmed,
    fit: score,
    fitIsEstimate: score != null && isEstimate(s.icp_score_breakdown),
    fitLabel: fitLabel(score, isEstimate(s.icp_score_breakdown)),
    likelihood: likelihoodOf(s),
    evidence: `Public ${s.platform === "twitter" ? "X" : "LinkedIn"} ${
      s.signal_type === "event_page_rsvp" ? "RSVP" : "post"
    }${when ? ` · ${when}` : ""}`,
    quote: post.replace(/\s+/g, " ").slice(0, 200),
    evidenceDetail:
      (post ? `“${post.length > 280 ? `${post.slice(0, 280)}…` : post}” ` : "") +
      (confirmed
        ? "This is direct evidence of participation."
        : "This indicates interest, not confirmed attendance."),
    nextStep: confirmed
      ? "Reference their participation and suggest a short meeting at the event."
      : "Ask whether they are attending and suggest a short meeting.",
    profileUrl: str(s.social_profile_url),
    avatarUrl: str(s.avatar_url),
    email: s.is_redacted ? "" : str(s.enriched_email),
    phone: s.is_redacted ? "" : str(s.enriched_phone),
    contactStatus: signalContactStatus(s),
    leadSlug: str(s.lead_slug),
    signalId: str(s.id),
    canConvertToLead: Boolean(s.can_convert_to_lead) && !s.lead,
    platform: str(s.platform),
    signalType: str(s.signal_type),
    signalDate: str(s.signal_date || s.scraped_at),
    signalScore: typeof s.signal_score === "number" ? s.signal_score : null,
    engagementCount: typeof s.engagement_count === "number" ? s.engagement_count : null,
    postCount: typeof s.post_count === "number" ? s.post_count : 0,
    posts: Array.isArray(s.posts) ? s.posts : [],
    roleLabels: Array.isArray(s.role_labels) ? s.role_labels : [],
    attendLikelihood: s.attend_likelihood ?? null,
    industry: str(s.enriched_industry),
    companySize:
      str(s.enriched_company_size) ||
      (s.enriched_employee_count ? `${s.enriched_employee_count} employees` : ""),
    annualRevenue: str(s.enriched_annual_revenue),
    fundingStage: str(s.enriched_funding_stage),
    foundAt: str(s.scraped_at),
  };
}

function joinLocation(...parts: unknown[]): string {
  return [...new Set(parts.map(str).filter(Boolean))].join(", ");
}

function entityContactStatus(e: any): ContactStatus {
  const status = str(e.enrichment_status);
  const data = e.enrichment_data || {};
  if (status === "completed") return data.email || data.phone || data.phone_number ? "unlocked" : "failed";
  if (status === "pending" || status === "in_progress") return "enriching";
  if (status === "failed") return "failed";
  return "hidden";
}

export function contactFromEntity(e: any): ProspectContact {
  const isSpeaker = e.entity_type === "speaker";
  const data = e.enrichment_data || {};
  const name = str(e.name_en) || str(e.name);
  const title = str(e.title_en) || str(e.title);
  const company = str(e.company_en) || str(e.company);
  return {
    key: `entity:${e.id}`,
    source: isSpeaker ? "speaker" : "attendee",
    name,
    title,
    company,
    relationship: isSpeaker ? "Listed speaker" : "Listed attendee",
    confirmedParticipation: true,
    fit: null,
    fitIsEstimate: false,
    fitLabel: "Not scored",
    likelihood: null,
    evidence: isSpeaker ? "Official event agenda" : "Event website listing",
    evidenceDetail: `${name} is listed on the event website${
      company ? ` with ${company}` : ""
    }. Listings can change before the event.`,
    nextStep: isSpeaker
      ? "Reference their session and ask for a meeting before or after it."
      : "Reference the event and suggest meeting there.",
    profileUrl: str(e.linkedin_url) || str(e.twitter_url),
    avatarUrl: str(e.photo_url),
    email: str(data.email),
    phone: str(data.phone) || str(data.phone_number),
    contactStatus: entityContactStatus(e),
    leadSlug: "",
    entityId: str(e.id),
    canConvertToLead: false,
    roleLabels: isSpeaker ? ["Speaker"] : str(e.tier_en || e.tier) ? [str(e.tier_en || e.tier)] : [],
    industry: str(data.industry),
    companySize:
      str(data.company_size) || (data.employee_count ? `${data.employee_count} employees` : ""),
    location: joinLocation(data.city, data.state, data.country),
    foundAt: str(e.created_at),
  };
}

function suggestionContactStatus(s: any): ContactStatus {
  if (s.status === "lead" || s.lead) return "lead";
  if (s.status === "unlocked") return "unlocked";
  return "hidden";
}

/** People-search match for the event's ICP near the venue. Fit only, no event evidence. */
export function contactFromSuggestion(s: any): ProspectContact {
  const score = typeof s.icp_score === "number" ? s.icp_score : null;
  const name = str(s.full_name) || str(s.display_name) || "Unknown";
  const company = str(s.company);
  const where = s.search_scope === "country" ? "the event's country" : "the event city";
  return {
    key: `suggestion:${s.id}`,
    source: "nearby",
    name,
    title: str(s.title),
    company,
    relationship: "Nearby ICP match",
    confirmedParticipation: false,
    fit: score,
    fitIsEstimate: score != null && isEstimate(s.icp_score_breakdown),
    fitLabel: score == null ? "Unlock to score" : fitLabel(score, isEstimate(s.icp_score_breakdown)),
    likelihood: null,
    evidence: `ICP match · based in ${where}`,
    evidenceDetail:
      `${name}${company ? ` at ${company}` : ""} matches your ICP and is based in ${where}. ` +
      "Nothing shows they are attending; treat this as a fit-based suggestion.",
    nextStep: "Invite them to meet at the event or nearby without assuming attendance.",
    profileUrl: str(s.linkedin_url),
    avatarUrl: str(s.photo_url),
    email: str(s.email),
    phone: str(s.phone),
    contactStatus: suggestionContactStatus(s),
    leadSlug: str(s.lead_slug),
    suggestionId: str(s.id),
    canConvertToLead: s.status === "unlocked" && !s.lead,
    location: joinLocation(s.city, s.country),
    foundAt: str(s.created_at),
  };
}

function normName(v: string) {
  return v.toLowerCase().replace(/[^a-z0-9]/g, "");
}

/** Deduplicate contacts by profile URL, then by name + company. Signals win (they carry fit scores). */
export function dedupeContacts(contacts: ProspectContact[]): ProspectContact[] {
  const seen = new Map<string, ProspectContact>();
  const out: ProspectContact[] = [];
  for (const c of contacts) {
    const keys = [
      c.profileUrl ? `url:${c.profileUrl.toLowerCase().replace(/\/+$/, "")}` : "",
      c.name ? `nc:${normName(c.name)}|${normName(c.company)}` : "",
    ].filter(Boolean);
    const existing = keys.map((k) => seen.get(k)).find(Boolean);
    if (existing) {
      if (c.confirmedParticipation && !existing.confirmedParticipation) {
        existing.confirmedParticipation = true;
        existing.relationship = `${existing.relationship} · ${c.relationship}`;
      }
      continue;
    }
    keys.forEach((k) => seen.set(k, c));
    out.push(c);
  }
  return out;
}

function matchesDomain(domain: string, list: string[]) {
  return Boolean(domain) && list.some((d) => domain === d || domain.endsWith(`.${d}`));
}

/** Rule-based match tags for a company against the event's ICP; no fake precision. */
export function companyMatch(
  name: string,
  domain: string,
  text: string,
  profile: IcpProfile | null,
  competitors: Competitor[],
): { tags: string[]; excludedReason: string } {
  const tags: string[] = [];
  let excludedReason = "";
  if (!profile) return { tags, excludedReason };
  const hay = `${name} ${text}`.toLowerCase();
  const n = normName(name);

  if (
    profile.exclude_competitors &&
    competitors.some(
      (c) => matchesDomain(domain, [c.domain, ...(c.additional_domains || [])]) || normName(c.name) === n,
    )
  ) {
    excludedReason = "Competitor";
  } else if (matchesDomain(domain, profile.excluded_domains || [])) {
    excludedReason = "Excluded domain";
  } else if ((profile.excluded_industries || []).some((i) => hay.includes(i.toLowerCase()))) {
    excludedReason = "Excluded industry";
  }

  if (
    (profile.named_accounts || []).some((a) => {
      const d = domainOf(a);
      return d ? matchesDomain(domain, [d]) : normName(a) === n;
    })
  ) {
    tags.push("Named account");
  }
  const industry = (profile.industries || []).find((i) => hay.includes(i.toLowerCase()));
  if (industry) tags.push(industry);
  const keyword = (profile.keywords || []).find((k) => hay.includes(k.toLowerCase()));
  if (keyword) tags.push(`“${keyword}”`);
  return { tags, excludedReason };
}

export function buildCompanies(
  entities: any[],
  signals: any[],
  contacts: ProspectContact[],
  profile: IcpProfile | null,
  competitors: Competitor[],
): ProspectCompany[] {
  const byName = new Map<string, ProspectCompany>();
  const contactCounts = new Map<string, number>();
  for (const c of contacts) {
    if (!c.company) continue;
    const k = normName(c.company);
    contactCounts.set(k, (contactCounts.get(k) ?? 0) + 1);
  }

  const add = (
    source: CompanySource,
    name: string,
    website: string,
    relationship: string,
    tier: string,
    detail: string,
    entity?: any,
  ) => {
    const k = normName(name);
    if (!k) return;
    const existing = byName.get(k);
    if (existing) {
      if (source === "exhibitor" || source === "sponsor") {
        existing.source = source;
        existing.relationship = relationship;
        existing.tier = existing.tier || tier;
        if (entity?.id && !existing.entityId) {
          existing.entityId = str(entity.id);
          existing.enrichmentStatus = str(entity.enrichment_status);
        }
      }
      return;
    }
    const domain = domainOf(website);
    const { tags, excludedReason } = companyMatch(name, domain, detail, profile, competitors);
    byName.set(k, {
      key: `${source}:${k}`,
      source,
      name,
      domain,
      relationship,
      tier,
      detail,
      contactCount: contactCounts.get(k) ?? 0,
      matchTags: tags,
      excludedReason,
      entityId: entity?.id ? str(entity.id) : undefined,
      enrichmentStatus: entity ? str(entity.enrichment_status) : undefined,
    });
  };

  for (const e of entities) {
    if (e.entity_type !== "exhibitor" && e.entity_type !== "sponsor") continue;
    const name = str(e.company_en) || str(e.company) || str(e.name_en) || str(e.name);
    add(
      e.entity_type,
      name,
      str(e.website),
      e.entity_type === "exhibitor" ? "Exhibitor" : "Sponsor",
      str(e.tier_en) || str(e.tier),
      str(e.bio_en) || str(e.bio),
      e,
    );
  }
  for (const s of signals) {
    if (s.author_kind !== "company") continue;
    add("signal", str(s.social_name) || str(s.social_handle), "", "Event interest", "", str(s.enriched_industry));
  }
  // Nearby suggestions go last so a company that also has event evidence keeps it.
  // Revealed people carry their employer's industry and size; use it as the company detail.
  const firmographics = new Map<string, string>();
  for (const c of contacts) {
    const detail = [c.industry, c.companySize].filter(Boolean).join(" · ");
    if (c.company && detail && !firmographics.has(normName(c.company))) firmographics.set(normName(c.company), detail);
  }
  for (const c of contacts) {
    if (c.company && c.source !== "nearby") {
      add("contacts", c.company, "", "Contacts found", "", firmographics.get(normName(c.company)) ?? "");
    }
  }
  for (const c of contacts) {
    if (c.company && c.source === "nearby") add("nearby", c.company, "", "Nearby ICP match", "", "");
  }
  return [...byName.values()].sort(
    (a, b) =>
      Number(Boolean(a.excludedReason)) - Number(Boolean(b.excludedReason)) ||
      b.matchTags.length - a.matchTags.length ||
      b.contactCount - a.contactCount ||
      a.name.localeCompare(b.name),
  );
}

export function compareRelevance(a: ProspectContact, b: ProspectContact): number {
  return (
    Number(b.confirmedParticipation) - Number(a.confirmedParticipation) ||
    relevanceScore(b) - relevanceScore(a) ||
    a.name.localeCompare(b.name)
  );
}

export function sortContacts(contacts: ProspectContact[]): ProspectContact[] {
  return [...contacts].sort(compareRelevance);
}

/** Pre-event email draft. Asks about attendance unless every recipient has confirmed participation. */
export function draftOutreachEmail(eventName: string, recipients: ProspectContact[]) {
  const allConfirmed = recipients.length > 0 && recipients.every((r) => r.confirmedParticipation);
  const subject = allConfirmed
    ? `Meeting at ${eventName}?`
    : `Will you be at ${eventName}?`;
  const body = allConfirmed
    ? `Hi {First name},\n\nI saw you’ll be at ${eventName}. Our team will be there too, and I thought it could be useful to connect.\n\nWould a 15-minute conversation during the event make sense?\n\nBest,\n{Sender name}`
    : `Hi {First name},\n\nI noticed your work at {Company}. We’re heading to ${eventName} and thought it could be useful to connect.\n\nIf you’re attending, would a 15-minute conversation make sense?\n\nBest,\n{Sender name}`;
  return { subject, body, asksAboutAttendance: !allConfirmed };
}

/* ---------- Classification for the Prospecting views ---------- */

export type EvidenceKind = "rsvp" | "speaker" | "listed" | "engaged" | "interest" | "nearby";
export type EvidenceTier = "confirmed" | "signal" | "fit";

export const EVIDENCE_KIND_LABELS: Record<EvidenceKind, string> = {
  rsvp: "RSVP’d on event page",
  speaker: "Speaking at the event",
  listed: "On the attendee list",
  engaged: "Engaged with a speaker",
  interest: "Posted about the event",
  nearby: "ICP match near the venue",
};

/** What kind of evidence links this contact to the event. */
export function evidenceKindOf(c: Pick<ProspectContact, "source" | "signalType" | "relationship">): EvidenceKind {
  if (c.source === "speaker") return "speaker";
  if (c.source === "attendee") return "listed";
  if (c.source === "nearby") return "nearby";
  const type = c.signalType || "";
  if (type === "event_page_rsvp") return "rsvp";
  if (type === "speaker_post") return "speaker";
  if (type === "speaker_engagement") return "engaged";
  if (!type) {
    const rel = c.relationship.toLowerCase();
    if (rel.includes("rsvp")) return "rsvp";
    if (rel.includes("speaker")) return rel.includes("engaged") ? "engaged" : "speaker";
  }
  return "interest";
}

/** Confirmed participation beats a social signal; nearby matches are fit only. */
export function evidenceTierOf(c: Pick<ProspectContact, "source" | "confirmedParticipation">): EvidenceTier {
  if (c.confirmedParticipation) return "confirmed";
  if (c.source === "nearby") return "fit";
  return "signal";
}

export type FitBand = "strong" | "partial" | "weak" | "unscored";

/** Same thresholds as fitLabel(): 70+ strong, 40–69 partial. */
export function fitBandOf(score: number | null): FitBand {
  if (score == null) return "unscored";
  if (score >= 70) return "strong";
  if (score >= 40) return "partial";
  return "weak";
}

export type Seniority = "executive" | "director" | "manager" | "other";

export function seniorityOf(title: string): Seniority {
  const t = title.toLowerCase();
  if (/\b(vp|svp|evp|vice president|chief|ceo|coo|cto|cfo|cmo|cro|cio|founder|co-founder|president|owner|partner)\b/.test(t)) {
    return "executive";
  }
  if (/\b(director|head)\b/.test(t)) return "director";
  if (/\b(manager|lead|supervisor)\b/.test(t)) return "manager";
  return "other";
}

/** "Revealed" groups every state after an unlock was requested. */
export type ProspectStatusGroup = "new" | "revealed" | "lead";

export function statusGroupOf(status: ContactStatus): ProspectStatusGroup {
  if (status === "lead") return "lead";
  if (status === "hidden") return "new";
  return "revealed";
}

/**
 * Count of dated items per day for the last `days` days, oldest first,
 * ending on `today`. Dates outside the window are ignored.
 */
export function countPerDay(isoDates: string[], days: number, today: Date = new Date()) {
  const end = new Date(today.getFullYear(), today.getMonth(), today.getDate());
  const buckets = Array.from({ length: days }, (_, i) => {
    const d = new Date(end);
    d.setDate(end.getDate() - (days - 1 - i));
    return { date: d, count: 0 };
  });
  const start = buckets[0].date.getTime();
  for (const iso of isoDates) {
    const t = Date.parse(iso);
    if (Number.isNaN(t)) continue;
    const local = new Date(t);
    const day = new Date(local.getFullYear(), local.getMonth(), local.getDate()).getTime();
    if (day < start || day > end.getTime()) continue;
    const idx = Math.round((day - start) / 86_400_000);
    if (buckets[idx]) buckets[idx].count += 1;
  }
  return buckets;
}
