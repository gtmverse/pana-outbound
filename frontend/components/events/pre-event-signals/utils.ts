import { SIGNAL_TYPE_META } from "./constants";

export function displayName(signal: {
  social_name?: string;
  social_handle?: string;
}) {
  return signal.social_name || signal.social_handle || "Unknown";
}

export function parseHeadline(headline?: string) {
  if (!headline) return { title: "", company: "" };
  const parts = headline.split("·").map((p) => p.trim()).filter(Boolean);
  if (parts.length >= 2) {
    return { title: parts[0], company: parts[parts.length - 1] };
  }
  const atMatch = headline.match(/^(.+?)\s+@\s+(.+)$/);
  if (atMatch) {
    return { title: atMatch[1].trim(), company: atMatch[2].trim() };
  }
  return { title: headline, company: "" };
}

export function companyLogoUrl(company?: string) {
  if (!company) return null;
  const slug = company
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "")
    .slice(0, 48);
  if (!slug) return null;
  return `https://logo.clearbit.com/${slug}.com`;
}

export function scoreColor(score: number) {
  if (score >= 70) return "text-green-700 bg-green-50 border-green-200";
  if (score >= 40) return "text-amber-700 bg-amber-50 border-amber-200";
  return "text-gray-600 bg-gray-50 border-gray-200";
}

export function signalTypeLabel(signalType?: string) {
  return SIGNAL_TYPE_META[signalType || ""]?.label || signalType || "Signal";
}

export function formatSignalContext(signal: {
  signal_type?: string;
  score_breakdown?: { days_before_event?: number | null };
}) {
  const type = signalTypeLabel(signal.signal_type);
  const days = signal.score_breakdown?.days_before_event;
  const timing =
    days != null
      ? days <= 0
        ? "during/after event"
        : `${days}d before event`
      : null;
  return [type, timing].filter(Boolean).join(" · ");
}

export function isConfigured(config: {
  hashtags?: string[];
  linkedin_event_url?: string;
} | null) {
  if (!config) return false;
  return (
    (config.hashtags?.length ?? 0) > 0 ||
    Boolean(config.linkedin_event_url?.trim())
  );
}

export function monitoringLabel(config: {
  hashtags?: string[];
} | null) {
  if (!config) return "";
  return (config.hashtags ?? []).slice(0, 3).join(", ");
}

export function formatRelativeTime(iso?: string | null) {
  if (!iso) return "";
  const diffMs = Date.now() - new Date(iso).getTime();
  if (diffMs < 60_000) return "just now";
  if (diffMs < 3_600_000) return `${Math.floor(diffMs / 60_000)}m ago`;
  if (diffMs < 86_400_000) return `${Math.floor(diffMs / 3_600_000)}h ago`;
  return `${Math.floor(diffMs / 86_400_000)}d ago`;
}

export function describeLastScrape(
  config: {
    last_scraped_at?: string | null;
    last_scrape_result?: { processed?: number } | null;
  } | null,
) {
  if (!config?.last_scraped_at) return null;
  const ago = formatRelativeTime(config.last_scraped_at);
  const processed = config.last_scrape_result?.processed;
  const found =
    processed != null
      ? ` · ${processed} signal${processed === 1 ? "" : "s"} processed`
      : "";
  return `Last scraped ${ago}${found}`;
}

/**
 * Explain why the last scrape returned nothing when every source errored
 * (e.g. Apify token missing), so the UI doesn't blame the user's hashtags.
 */
export function describeScrapeFailure(
  result: { sources?: { error?: string | null }[] } | null | undefined,
): string | null {
  const sources = result?.sources ?? [];
  if (!sources.length) return null;
  const errors = sources.map((source) => source?.error).filter(Boolean);
  if (errors.length !== sources.length) return null;
  if (errors.every((error) => error === "missing_api_token")) {
    return "Scraping isn't configured on the server (APIFY_API_TOKEN is missing). Ask an admin to add it, then run the scan again.";
  }
  if (errors.every((error) => error === "http_401" || error === "http_403")) {
    return "The scraping provider rejected the server's API key (APIFY_API_TOKEN is invalid or revoked). Ask an admin to update it, then run the scan again.";
  }
  if (errors.every((error) => error === "http_402")) {
    return "The scraping provider's account is out of credits. Ask an admin to top up the Apify plan, then run the scan again.";
  }
  return `All ${sources.length} source${sources.length === 1 ? "" : "s"} failed to scrape (${errors[0]}). Try again in a few minutes.`;
}

/** Derive LinkedIn hashtag candidates from an event name. */
export function suggestHashtagsFromEventName(eventName?: string): string[] {
  const name = eventName?.trim();
  if (!name || name.length < 3) return [];

  const words = name
    .replace(/[^a-zA-Z0-9\s]/g, " ")
    .split(/\s+/)
    .filter((word) => word.length > 0 && !/^\d{4}$/.test(word));

  if (words.length === 0) return [];

  const tags = new Set<string>();
  const titled = words.map(
    (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase(),
  );
  const compact = titled.join("");

  if (compact.length >= 4) {
    tags.add(`#${compact}`);
  }

  const acronym = words
    .map((word) => word.charAt(0).toUpperCase())
    .join("");
  if (acronym.length >= 3 && acronym.length <= 8) {
    tags.add(`#${acronym}`);
  }

  const yearInName = name.match(/\b(20\d{2})\b/)?.[1];
  const year = yearInName || String(new Date().getFullYear());
  if (compact.length >= 4) {
    tags.add(`#${compact}${year}`);
  }

  return [...tags].slice(0, 4);
}

export function isValidEventNameForHashtags(eventName?: string): boolean {
  const name = eventName?.trim();
  if (!name || name.length < 3) return false;
  return /[a-zA-Z]/.test(name);
}

/** Block-character mask for paywalled signal rows */
export function blurText(text?: string, minLen = 6) {
  const len = Math.max(minLen, (text || "").length);
  return "█".repeat(Math.min(len, 14));
}

export function isEnrichmentStale(
  signal: { lead?: unknown; enrichment_status?: string; reviewed_at?: string },
  nowMs: number,
) {
  if (!signal.lead) return false;
  if (!["pending", "in_progress"].includes(signal.enrichment_status || ""))
    return false;
  const startedAt = signal.reviewed_at
    ? new Date(signal.reviewed_at).getTime()
    : nowMs;
  return nowMs - startedAt > 60000;
}
