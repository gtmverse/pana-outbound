/**
 * Client-side prompt matching for Discover hybrid search
 * (curated directory + AI results).
 */

const PROMPT_STOPWORDS = new Set([
  "a",
  "an",
  "the",
  "and",
  "or",
  "for",
  "of",
  "in",
  "on",
  "at",
  "to",
  "with",
  "from",
  "by",
  "under",
  "over",
  "near",
  "around",
  "about",
  "my",
  "our",
  "your",
  "me",
  "looking",
  "find",
  "show",
  "shows",
  "search",
  "want",
  "need",
  "please",
  "event",
  "events",
  "conference",
  "conferences",
  "summit",
  "summits",
  "expo",
  "expos",
  "trade",
  "booth",
  "budget",
  "budgets",
  "this",
  "that",
  "these",
  "those",
  "month",
  "months",
  "year",
  "years",
  "week",
  "weeks",
  "today",
  "upcoming",
  "next",
  "coming",
  "now",
]);

const KEEP_SHORT = new Set(["ai", "uk", "eu", "us", "hr"]);

/** Fix common prompt typos before tokenizing / region detection. */
export function normalizeDiscoverPrompt(
  prompt: string | null | undefined,
): string {
  let text = String(prompt || "").trim();
  if (!text) return "";
  text = text.replace(/\bunited\s+sates\b/gi, "united states");
  text = text.replace(/\bunited\s+statets\b/gi, "united states");
  text = text.replace(/\bunited\s+stetes\b/gi, "united states");
  text = text.replace(/\buntied\s+states\b/gi, "united states");
  return text;
}

export function promptSearchTokens(query: string | null | undefined): string[] {
  const text = normalizeDiscoverPrompt(query).toLowerCase();
  if (!text) return [];
  const parts = text.split(/[^a-z0-9]+/).filter(Boolean);
  const tokens: string[] = [];
  const seen = new Set<string>();
  for (const part of parts) {
    if (PROMPT_STOPWORDS.has(part)) continue;
    if (part.length < 2) continue;
    if (part.length === 2 && !KEEP_SHORT.has(part)) continue;
    if (seen.has(part)) continue;
    seen.add(part);
    tokens.push(part);
    if (tokens.length >= 12) break;
  }
  return tokens;
}

const REGION_LOCATION_HINTS: Record<string, string[]> = {
  north_america: [
    "north_america",
    "north america",
    "america",
    "usa",
    "united states",
    "us",
    "canada",
    "mexico",
    "boston",
    "new york",
    "nyc",
    "san francisco",
    "sf",
    "austin",
    "chicago",
    "seattle",
    "dallas",
    "houston",
    "san jose",
    "los angeles",
    "la",
    "san diego",
    "phoenix",
    "philadelphia",
    "san antonio",
    "washington",
    "dc",
    "nashville",
    "denver",
    "utah",
    "orlando",
    "miami",
    "atlanta",
    "vegas",
    "las vegas",
    "california",
    "ca",
    "texas",
    "tx",
    "toronto",
    "vancouver",
    "montreal",
    "minneapolis",
    "detroit",
    "salt lake city",
    "raleigh",
    "charlotte",
    "portland",
    "pittsburgh",
    "tampa",
    "ny",
  ],
  europe: [
    "europe",
    "eu",
    "uk",
    "united kingdom",
    "london",
    "paris",
    "berlin",
    "amsterdam",
    "barcelona",
    "madrid",
    "dublin",
    "stockholm",
    "munich",
    "frankfurt",
    "copenhagen",
    "zurich",
    "milan",
    "rome",
    "lisbon",
    "vienna",
    "brussels",
    "helsinki",
    "oslo",
    "prague",
    "warsaw",
    "france",
    "germany",
    "spain",
    "netherlands",
    "italy",
    "sweden",
    "switzerland",
    "ireland",
    "ukraine",
    "poland",
  ],
  apac: [
    "apac",
    "asia",
    "southeast asia",
    "south east asia",
    "southeast",
    "se asia",
    "singapore",
    "tokyo",
    "japan",
    "hong kong",
    "seoul",
    "shanghai",
    "beijing",
    "bangalore",
    "bengaluru",
    "mumbai",
    "delhi",
    "new delhi",
    "chennai",
    "hyderabad",
    "pune",
    "kolkata",
    "ahmedabad",
    "india",
    "china",
    "korea",
    "south korea",
    "bangkok",
    "thailand",
    "jakarta",
    "indonesia",
    "taiwan",
    "taipei",
    "sydney",
    "melbourne",
    "brisbane",
    "australia",
    "new zealand",
    "auckland",
    "vietnam",
    "ho chi minh",
    "philippines",
    "manila",
    "malaysia",
    "kuala lumpur",
  ],
  latam: [
    "latam",
    "latin america",
    "latin_america",
    "brazil",
    "sao paulo",
    "rio de janeiro",
    "mexico",
    "mexico city",
    "argentina",
    "buenos aires",
    "chile",
    "santiago",
    "colombia",
    "bogota",
    "peru",
    "lima",
  ],
  mea: [
    "mea",
    "middle east",
    "middle_east",
    "africa",
    "dubai",
    "abu dhabi",
    "uae",
    "united arab emirates",
    "riyadh",
    "saudi",
    "saudi arabia",
    "israel",
    "tel aviv",
    "qatar",
    "doha",
    "egypt",
    "cairo",
    "nigeria",
    "lagos",
    "kenya",
    "nairobi",
    "south africa",
    "johannesburg",
    "cape town",
  ],
};

const KNOWN_CITIES: Record<string, string[]> = {
  north_america: [
    "boston",
    "new york",
    "nyc",
    "san francisco",
    "sf",
    "austin",
    "chicago",
    "seattle",
    "dallas",
    "houston",
    "san jose",
    "los angeles",
    "la",
    "san diego",
    "phoenix",
    "philadelphia",
    "san antonio",
    "washington",
    "dc",
    "nashville",
    "denver",
    "orlando",
    "miami",
    "atlanta",
    "vegas",
    "las vegas",
    "toronto",
    "vancouver",
    "montreal",
    "minneapolis",
    "detroit",
    "salt lake city",
    "raleigh",
    "charlotte",
    "portland",
    "pittsburgh",
    "tampa",
  ],
  europe: [
    "london",
    "paris",
    "berlin",
    "amsterdam",
    "barcelona",
    "madrid",
    "dublin",
    "stockholm",
    "munich",
    "frankfurt",
    "copenhagen",
    "zurich",
    "milan",
    "rome",
    "lisbon",
    "vienna",
    "brussels",
    "helsinki",
    "oslo",
    "prague",
    "warsaw",
  ],
  apac: [
    "singapore",
    "tokyo",
    "hong kong",
    "seoul",
    "shanghai",
    "beijing",
    "bangalore",
    "bengaluru",
    "mumbai",
    "delhi",
    "new delhi",
    "chennai",
    "hyderabad",
    "pune",
    "kolkata",
    "ahmedabad",
    "bangkok",
    "jakarta",
    "taipei",
    "sydney",
    "melbourne",
    "brisbane",
    "auckland",
    "ho chi minh",
    "manila",
    "kuala lumpur",
  ],
  latam: [
    "sao paulo",
    "rio de janeiro",
    "mexico city",
    "buenos aires",
    "santiago",
    "bogota",
    "lima",
  ],
  mea: [
    "dubai",
    "abu dhabi",
    "riyadh",
    "tel aviv",
    "doha",
    "cairo",
    "lagos",
    "nairobi",
    "johannesburg",
    "cape town",
  ],
};

const PRONOUN_BEFORE_US = new Set([
  "for",
  "near",
  "show",
  "shows",
  "with",
  "about",
  "join",
  "contact",
  "help",
  "tell",
  "give",
  "to",
  "by",
  "from",
]);

function isUsPronoun(text: string, matchIndex: number): boolean {
  const prefix = text.slice(0, matchIndex).trimEnd();
  const words = prefix.split(/\s+/);
  const lastWord = words[words.length - 1]?.toLowerCase();
  return Boolean(lastWord && PRONOUN_BEFORE_US.has(lastWord));
}

function testHintMatch(hint: string, text: string): boolean {
  const regex = new RegExp(`\\b${hint.replace(/\s+/g, "\\s+")}\\b`, "gi");
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    if (hint === "us" && isUsPronoun(text, match.index)) {
      continue;
    }
    // "latin america" must not count as North America via bare "america".
    if (hint === "america") {
      const prefix = text.slice(0, match.index).trimEnd();
      const words = prefix.split(/\s+/);
      const lastWord = words[words.length - 1]?.toLowerCase();
      if (lastWord === "latin") {
        continue;
      }
    }
    return true;
  }
  return false;
}

export function detectPromptCities(
  prompt: string | null | undefined,
): string[] {
  const text = normalizeDiscoverPrompt(prompt).toLowerCase();
  if (!text) return [];
  const found: string[] = [];
  for (const cityHints of Object.values(KNOWN_CITIES)) {
    for (const city of cityHints) {
      if (testHintMatch(city, text)) {
        if (!found.includes(city)) {
          found.push(city);
        }
      }
    }
  }
  return found;
}

export function detectPromptRegions(
  prompt: string | null | undefined,
): string[] {
  const text = normalizeDiscoverPrompt(prompt).toLowerCase();
  if (!text) return [];
  const found: string[] = [];
  for (const [regionKey, hints] of Object.entries(REGION_LOCATION_HINTS)) {
    for (const hint of hints) {
      if (testHintMatch(hint, text)) {
        if (!found.includes(regionKey)) {
          found.push(regionKey);
        }
        break;
      }
    }
  }
  for (const [regionKey, cityHints] of Object.entries(KNOWN_CITIES)) {
    for (const city of cityHints) {
      if (testHintMatch(city, text)) {
        if (!found.includes(regionKey)) {
          found.push(regionKey);
        }
        break;
      }
    }
  }
  return found;
}

export function getRowRegion(
  row: Record<string, any> | null | undefined,
): string | null {
  if (!row) return null;
  const p = row.payload && typeof row.payload === "object" ? row.payload : {};
  const venue = p.venue && typeof p.venue === "object" ? p.venue : {};
  const enriched =
    p.enriched && typeof p.enriched === "object" ? p.enriched : {};

  const rawRegion = String(
    row.region || p.region || venue.region || enriched.region || "",
  )
    .toLowerCase()
    .trim();
  if (rawRegion) {
    if (rawRegion in REGION_LOCATION_HINTS) return rawRegion;
    if (["us", "usa", "united_states", "north america"].includes(rawRegion))
      return "north_america";
    if (["eu", "uk", "europe", "united kingdom"].includes(rawRegion))
      return "europe";
    if (["asia", "apac", "australia"].includes(rawRegion)) return "apac";
    if (["latam", "latin america", "latin_america"].includes(rawRegion))
      return "latam";
    if (["mea", "middle east", "middle_east", "africa"].includes(rawRegion))
      return "mea";
  }

  const locationText = [
    row.location,
    row.city,
    row.country,
    p.location,
    p.city,
    p.country,
    venue.name,
    venue.city,
    venue.state,
    venue.country,
    enriched.city,
    enriched.country,
  ]
    .filter(Boolean)
    .map((v) => String(v))
    .join(" ")
    .toLowerCase();

  for (const [regionKey, hints] of Object.entries(REGION_LOCATION_HINTS)) {
    for (const hint of hints) {
      if (testHintMatch(hint, locationText)) {
        return regionKey;
      }
    }
  }
  return null;
}

function isSoftToken(token: string, allTokens?: string[]): boolean {
  if (SOFT_PROMPT_TOKENS.has(token)) return true;
  if (
    GENERIC_TECH_TOKENS.has(token) &&
    allTokens?.some((t) => VERTICAL_TOPIC_TOKENS.has(t))
  ) {
    return true;
  }
  return /^\d{2,4}k?$/.test(token);
}

function rowHaystack(row: Record<string, any> | null | undefined): string {
  if (!row) return "";
  const p = row.payload && typeof row.payload === "object" ? row.payload : {};
  const venue = p.venue && typeof p.venue === "object" ? p.venue : {};
  const parts = [
    row.name,
    row.event_name,
    row.slug,
    row.location,
    row.city,
    row.country,
    row.region,
    row.industry,
    row.category,
    row.format,
    row.event_type,
    row.audience_segment,
    row.price_bracket,
    row.organiser_name,
    row.short_description,
    row.icp_fit_reason,
    p.event_description,
    p.who_should_attend,
    p.category,
    p.industry,
    p.format,
    p.location,
    p.city,
    p.country,
    venue.name,
    venue.city,
    venue.state,
    venue.country,
    venue.region,
  ];
  return parts
    .filter((x) => x != null && String(x).trim() !== "")
    .map((x) => String(x))
    .join(" ")
    .toLowerCase();
}

/** Name/industry only — ignores laundry-list blurbs that name-drop every vertical. */
function rowTopicHaystack(row: Record<string, any> | null | undefined): string {
  if (!row) return "";
  const p = row.payload && typeof row.payload === "object" ? row.payload : {};
  const parts = [
    row.name,
    row.event_name,
    row.slug,
    row.industry,
    row.category,
    row.meta_title,
    p.category,
    p.industry,
  ];
  return parts
    .filter((x) => x != null && String(x).trim() !== "")
    .map((x) => String(x))
    .join(" ")
    .toLowerCase();
}

const REGION_TOKENS = new Set([
  "north_america",
  "us",
  "usa",
  "united_states",
  "europe",
  "eu",
  "uk",
  "united_kingdom",
  "asia",
  "apac",
  "australia",
  "latam",
  "latin_america",
  "middle_east",
  "mea",
  "africa",
]);

const LOCATION_EXTRA_TOKENS = new Set([
  "united",
  "states",
  "america",
  "kingdom",
  "north",
  "south",
  "east",
  "west",
  "middle",
  "southeast",
]);

const SOFT_PROMPT_TOKENS = new Set(["b2b", "b2c"]);
const GENERIC_TECH_TOKENS = new Set(["technology", "tech", "technologies"]);
const VERTICAL_TOPIC_TOKENS = new Set([
  "hr",
  "saas",
  "fintech",
  "martech",
  "cyber",
  "security",
  "healthcare",
  "ai",
  "marketing",
  "retail",
  "automotive",
]);

const TOPIC_SYNONYMS: Record<string, string[]> = {
  saas: ["software as a service", "b2b software", "cloud software"],
  cyber: ["cybersecurity", "cyber security", "infosec", "information security"],
  security: ["cybersecurity", "infosec", "information security"],
  fintech: ["financial technology", "fin tech"],
  hr: ["human resources", "hrtech", "hr tech", "people operations"],
  technology: ["tech", "technologies"],
  ai: ["artificial intelligence", "machine learning", "generative ai"],
  healthcare: ["health care", "healthtech", "medtech"],
  martech: ["marketing technology", "marketing tech"],
};

function isLocationPromptToken(token: string): boolean {
  if (REGION_TOKENS.has(token) || LOCATION_EXTRA_TOKENS.has(token)) return true;
  for (const hints of Object.values(REGION_LOCATION_HINTS)) {
    if (hints.includes(token)) return true;
    if (hints.some((h) => h.split(/[^a-z0-9]+/).includes(token))) return true;
  }
  for (const cities of Object.values(KNOWN_CITIES)) {
    if (cities.includes(token)) return true;
    if (cities.some((c) => c.split(/[^a-z0-9]+/).includes(token))) return true;
  }
  return false;
}

function tokenMatchesRow(
  token: string,
  row: Record<string, any>,
  hay: string,
  compact: string,
): boolean {
  if (token.length <= 2) {
    if (new RegExp(`\\b${token}\\b`, "i").test(hay)) return true;
  } else if (new RegExp(`\\b${token}`, "i").test(hay) || compact.includes(token)) {
    return true;
  }
  for (const syn of TOPIC_SYNONYMS[token] || []) {
    if (hay.includes(syn) || compact.includes(syn.replace(/\s+/g, ""))) {
      return true;
    }
  }
  const r = getRowRegion(row);
  if (!r) return false;

  // Phrase tokens from "united states" / similar that don't appear as "usa" in haystacks.
  if (
    (token === "united" || token === "states" || token === "america") &&
    r === "north_america"
  ) {
    return true;
  }

  if (REGION_TOKENS.has(token)) {
    if (token === "apac" || token === "asia") return r === "apac" || r === "asia";
    if (token === "eu" || token === "uk" || token === "europe") return r === "europe";
    if (token === "latam") return r === "latam";
    if (token === "mea" || token === "middle_east") return r === "mea" || r === "middle_east";
    if (token === "us" || token === "usa" || token === "north_america") return r === "north_america";
  }
  return false;
}

export function scoreDiscoverRowAgainstPrompt(
  row: Record<string, any> | null | undefined,
  prompt: string | null | undefined,
): number {
  const tokens = promptSearchTokens(prompt);
  if (!tokens.length) return 0;

  const targetRegions = detectPromptRegions(prompt);
  const targetCities = detectPromptCities(prompt);
  const rowRegion = getRowRegion(row);
  const hay = rowHaystack(row);

  if (targetCities.length > 0) {
    const matchesCity = targetCities.some((c) => testHintMatch(c, hay));
    if (!matchesCity) {
      return 0;
    }
  }

  if (targetRegions.length > 0) {
    if (rowRegion) {
      if (!targetRegions.includes(rowRegion)) {
        return 0; // Disregard event from conflicting region
      }
    } else {
      const matchesTarget = targetRegions.some((tr) => {
        const hints = REGION_LOCATION_HINTS[tr] || [];
        return hints.some((h) => testHintMatch(h, hay));
      });
      if (!matchesTarget) {
        return 0;
      }
    }
  }

  const compact = hay.replace(/[^a-z0-9]+/g, "");
  const name = String(row?.name || row?.event_name || "").toLowerCase();
  let score = 0;
  for (const token of tokens) {
    if (tokenMatchesRow(token, row || {}, hay, compact)) score += 18;
    if (name.includes(token)) score += 12;
  }

  if (targetRegions.length > 0 && rowRegion && targetRegions.includes(rowRegion)) {
    score += 40;
  }
  return score;
}

/**
 * Filter + rank rows for a prompt. Soft tokens (e.g. 20k) boost score only.
 * Short prompts require all hard tokens; longer prompts need ~half.
 */
export function filterAndRankByPrompt<T extends Record<string, any>>(
  rows: T[] | null | undefined,
  prompt: string | null | undefined,
): T[] {
  const tokens = promptSearchTokens(prompt);
  const list = Array.isArray(rows) ? rows : [];
  if (!tokens.length) return list;

  const targetRegions = detectPromptRegions(prompt);
  const targetCities = detectPromptCities(prompt);

  const hard = tokens.filter((t) => !isSoftToken(t, tokens));
  const filterTokens = hard.length ? hard : tokens;
  const topicTokens = filterTokens.filter((t) => !isLocationPromptToken(t));

  const scored = list
    .map((row) => {
      const rowRegion = getRowRegion(row);
      const hay = rowHaystack(row);
      const topicHay = rowTopicHaystack(row);

      if (targetCities.length > 0) {
        const matchesCity = targetCities.some((c) => testHintMatch(c, hay));
        if (!matchesCity) {
          return { row, hits: 0, minHits: 1, promptScore: 0, topicOk: false };
        }
      }

      if (targetRegions.length > 0) {
        if (rowRegion) {
          if (!targetRegions.includes(rowRegion)) {
            return { row, hits: 0, minHits: 1, promptScore: 0, topicOk: false };
          }
        } else {
          const matchesTarget = targetRegions.some((tr) => {
            const hints = REGION_LOCATION_HINTS[tr] || [];
            return hints.some((h) => testHintMatch(h, hay));
          });
          if (!matchesTarget) {
            return { row, hits: 0, minHits: 1, promptScore: 0, topicOk: false };
          }
        }
      }

      let effectiveFilterTokens = filterTokens;
      if (targetRegions.length > 1 && rowRegion) {
        const otherTargetRegions = targetRegions.filter((r) => r !== rowRegion);
        const otherRegionHints = new Set(
          otherTargetRegions.flatMap((r) => REGION_LOCATION_HINTS[r] || []),
        );
        effectiveFilterTokens = filterTokens.filter(
          (t) => !otherRegionHints.has(t),
        );
      }
      // Region/city already gated — don't require literal "america"/"california"
      // tokens in the row haystack (Boston ≠ "america").
      if (targetRegions.length > 0 || targetCities.length > 0) {
        effectiveFilterTokens = effectiveFilterTokens.filter(
          (t) => !isLocationPromptToken(t),
        );
        if (!effectiveFilterTokens.length) {
          effectiveFilterTokens = topicTokens.length ? topicTokens : filterTokens;
        }
      }

      const compact = hay.replace(/[^a-z0-9]+/g, "");
      const topicCompact = topicHay.replace(/[^a-z0-9]+/g, "");
      const verticals = topicTokens.filter((t) => VERTICAL_TOPIC_TOKENS.has(t));
      const others = topicTokens.filter((t) => !VERTICAL_TOPIC_TOKENS.has(t));
      let topicOk = true;
      if (topicTokens.length) {
        const verticalOk =
          verticals.length === 0 ||
          verticals.some((t) =>
            tokenMatchesRow(t, row, topicHay, topicCompact),
          );
        const othersOk = others.every((t) =>
          tokenMatchesRow(t, row, topicHay, topicCompact),
        );
        topicOk = verticalOk && othersOk;
      }

      // Hits must match the topic gate: multi-vertical prompts ("ai and saas")
      // count as one industry hit when any vertical matches — not AND all.
      const nonTopicFilterTokens = effectiveFilterTokens.filter(
        (t) => !topicTokens.includes(t),
      );
      let hits = nonTopicFilterTokens.filter((t) =>
        tokenMatchesRow(t, row, hay, compact),
      ).length;
      let minHits = nonTopicFilterTokens.length;
      if (verticals.length > 0) {
        const verticalHit = verticals.some((t) =>
          tokenMatchesRow(t, row, topicHay, topicCompact),
        )
          ? 1
          : 0;
        const otherHits = others.filter((t) =>
          tokenMatchesRow(t, row, topicHay, topicCompact),
        ).length;
        hits += verticalHit + otherHits;
        minHits += 1 + others.length;
      } else if (others.length > 0) {
        const otherHits = others.filter((t) =>
          tokenMatchesRow(t, row, topicHay, topicCompact),
        ).length;
        hits += otherHits;
        minHits += others.length;
      } else if (!topicTokens.length) {
        hits = effectiveFilterTokens.filter((t) =>
          tokenMatchesRow(t, row, hay, compact),
        ).length;
        minHits =
          effectiveFilterTokens.length > 3
            ? Math.max(2, Math.ceil(effectiveFilterTokens.length / 2))
            : effectiveFilterTokens.length;
      }
      const promptScore = scoreDiscoverRowAgainstPrompt(row, prompt);
      return { row, hits, minHits, promptScore, topicOk };
    });

  const strict = scored.filter(
    (x) => x.topicOk && x.promptScore > 0 && x.hits >= x.minHits,
  );
  // Exact topic matches can all be over. Keep events in the requested city.
  const rankedPool =
    strict.length || targetCities.length === 0
      ? strict
      : scored.filter((x) => x.promptScore > 0);

  rankedPool.sort((a, b) => {
    if (b.promptScore !== a.promptScore) return b.promptScore - a.promptScore;
    const sa = Number(a.row.icp_fit_score || 0);
    const sb = Number(b.row.icp_fit_score || 0);
    if (sb !== sa) return sb - sa;
    return String(a.row.name || a.row.event_name || "").localeCompare(
      String(b.row.name || b.row.event_name || ""),
    );
  });

  return rankedPool.map((x) => x.row);
}
