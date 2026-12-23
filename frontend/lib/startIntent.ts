// Works out what the user typed in the campaign start box:
// a company website, an event page, or a description of people to find.

export type StartIntent = "search" | "website" | "event";

const URL_RE = /^(https?:\/\/)?(www\.)?([a-z0-9-]+\.)+[a-z]{2,}(:\d+)?(\/\S*)?$/i;

// Hosts that only serve event pages.
const EVENT_HOSTS = ["lu.ma", "luma.com", "eventbrite.", "meetup.com", "bizzabo.", "swapcard.", "cvent.", "airmeet.", "whova.", "hopin."];

// Words that mark an event when they stand alone in a host label or path part.
const EVENT_WORDS = new Set([
  "event", "events", "summit", "conference", "conf", "expo", "forum", "festival", "fest",
  "meetup", "congress", "symposium", "tradeshow", "fair", "annual", "agenda", "speakers",
  "sponsors", "exhibitors", "tickets", "register", "registration",
]);
const EVENT_TEXT = /\b(event|summit|conference|expo|forum|festival|meetup|congress|attending|attendees|exhibitors|sponsors|booth)\b/i;

function cleanToken(token: string): string {
  return token.replace(/^[(<"']+|[)>"'.,;:!?]+$/g, "");
}

export function isUrlLike(token: string): boolean {
  return URL_RE.test(cleanToken(token));
}

/** True when a URL looks like an event page rather than a company site. */
export function looksLikeEvent(url: string): boolean {
  const raw = cleanToken(url).toLowerCase();
  const withScheme = /^https?:\/\//.test(raw) ? raw : `https://${raw}`;
  let host = "";
  let path = "";
  try {
    const u = new URL(withScheme);
    host = u.hostname.replace(/^www\./, "");
    path = u.pathname;
  } catch {
    return false;
  }
  if (EVENT_HOSTS.some((h) => (h.endsWith(".") ? host.includes(h) : host === h || host.endsWith(`.${h}`)))) return true;
  const parts = [...host.split(/[.-]/), ...path.split(/[^a-z0-9]+/)].filter(Boolean);
  if (parts.some((p) => EVENT_WORDS.has(p))) return true;
  // A year in the path (/2027) is almost always an event edition.
  return /\/(19|20)\d{2}(\/|$|-)/.test(path) || /\b20\d{2}\b/.test(host);
}

export type DetectedStart = { intent: StartIntent; url: string };

export function detectIntent(raw: string): DetectedStart {
  const text = raw.trim();
  if (!text) return { intent: "search", url: "" };
  const tokens = text.split(/\s+/);
  const urlToken = tokens.map(cleanToken).find(isUrlLike) ?? "";
  if (tokens.length === 1 && urlToken) {
    return { intent: looksLikeEvent(urlToken) ? "event" : "website", url: urlToken };
  }
  // "People attending saastr.com/annual" -> the event flow, with that page.
  if (urlToken && (looksLikeEvent(urlToken) || EVENT_TEXT.test(text)) && tokens.length <= 14) {
    return { intent: "event", url: urlToken };
  }
  return { intent: "search", url: "" };
}

// ------------------------------------------------------------ home brief

/** What the home screen's brief box holds: your website, an event, or a description of what you sell. */
export type BriefKind = "website" | "event" | "description";

const EVENT_NAME = /\b(summit|conference|conf|expo|forum|festival|fest|meetup|congress|symposium|week|world|live|days|annual|20\d{2})\b/i;

export function detectBrief(raw: string): { kind: BriefKind; url: string } {
  const text = raw.trim();
  if (!text) return { kind: "website", url: "" };
  const start = detectIntent(text);
  if (start.intent === "website") return { kind: "website", url: start.url };
  if (start.intent === "event") return { kind: "event", url: start.url };
  // A short name like "Field Marketing Forum 2027" is an event to look up.
  const words = text.split(/\s+/);
  if (words.length <= 8 && EVENT_NAME.test(text) && !/[.!?]$/.test(text)) return { kind: "event", url: "" };
  return { kind: "description", url: "" };
}
