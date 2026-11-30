//event-management/frontend/pages/events/discover.tsx
// @ts-nocheck
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import { toast } from "react-hot-toast";
import {
  Sparkles,
  RefreshCw,
  MapPin,
  CalendarDays,
  Bookmark,
  BookmarkCheck,
  ArrowUpRight,
  FilePlus2,
  ExternalLink,
  X,
  Users2,
  Building2,
  Ticket,
  Mail,
  Phone,
  Trophy,
  Medal,
  Gem,
  SlidersHorizontal,
  LayoutGrid,
  Loader2,
  Ban,
} from "lucide-react";
import MainLayout from "@/components/main-layout";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  listAiSuggestedEvents,
  refreshDiscoveredEvents,
  saveDiscoveredEvent,
  unsaveDiscoveredEvent,
  saveDirectoryEntry,
  unsaveDirectoryEntry,
  reviewDiscoveredEvent,
  createEventFromDiscovered,
  searchDiscoveredEvents,
  recommendDirectoryEvents,
  getWorkspaceIcpConfig,
  patchWorkspaceIcpConfig,
} from "@/lib/eventsService";
import { captureProductEvent } from "@/lib/posthog-client";
import { filterAiAgainstDirectory } from "@/lib/eventSourceDedupe";
import { filterAndRankByPrompt, getRowRegion } from "@/lib/discoverPromptMatch";
import {
  extractIcpFromPrompt,
  mergeIcpFillEmpty,
  hasIcpPatchFields,
} from "@/lib/extractIcpFromPrompt";
import { workspacePath } from "@/lib/workspacePath";
import { DiscoverFilterBadges } from "@/components/events/discover-filter-badges";
import { DiscoverHero } from "@/components/events/discover-hero";
import {
  DiscoverSidebarFilters,
  humanizeFilterLabel,
} from "@/components/events/discover-sidebar-filters";
import {
  clearActiveDiscoverSearch,
  clearDiscoverSearchHistory,
  findDiscoverSearchEntry,
  loadDiscoverSearchCache,
  promptsAreExactMatch,
  saveDiscoverSearchSession,
  updateActiveDiscoverSearchResults,
} from "@/lib/discoverSearchCache";
import { DISCOVER_PROMPT_SUGGESTIONS } from "@/lib/discoverPromptSuggestions";

const REGIONS = [
  { value: "", label: "All regions" },
  { value: "north_america", label: "North America" },
  { value: "europe", label: "Europe" },
  { value: "apac", label: "APAC" },
  { value: "latam", label: "Latin America" },
  { value: "mea", label: "Middle East & Africa" },
];

const DISCOVER_PAGE_SIZE = 10;

function normalizeFilterValue(value) {
  return String(value || "")
    .toLowerCase()
    .trim()
    .replace(/[\s_/]+/g, "-")
    .replace(/-+/g, "-");
}

function matchesFilterValue(candidate, selected) {
  if (!selected) return true;
  const a = normalizeFilterValue(candidate);
  const b = normalizeFilterValue(selected);
  if (!a || !b) return false;
  return a === b || a.includes(b) || b.includes(a);
}

function countFieldOptions(rows, getter) {
  const counts = new Map();
  for (const row of rows || []) {
    const raw = getter(row);
    const value = String(raw || "").trim();
    if (!value) continue;
    const key = normalizeFilterValue(value);
    if (!key) continue;
    const prev = counts.get(key);
    if (prev) prev.count += 1;
    else counts.set(key, { value, count: 1 });
  }
  return [...counts.values()]
    .sort((a, b) => b.count - a.count || a.value.localeCompare(b.value))
    .map((item) => ({
      value: item.value,
      label: humanizeFilterLabel(item.value),
      count: item.count,
    }));
}

function locationValue(row) {
  const p = row?.payload || {};
  const venue = p.venue || {};
  return (
    row?.city ||
    venue.city ||
    row?.location ||
    p.location ||
    venue.name ||
    ""
  );
}

function countryValue(row) {
  const p = row?.payload || {};
  const venue = p.venue || {};
  return (
    row?.country ||
    venue.country ||
    p.country ||
    p["Country"] ||
    ""
  );
}

function ticketPriceValue(row) {
  const p = row?.payload || {};
  return (
    row?.price_bracket ||
    p.price_bracket ||
    p["Event Price Bracket"] ||
    p["Ticket Price / Entry"] ||
    p.ticket_price_entry ||
    ""
  );
}

/** Highest available sponsorship/booth tier label for filter options. */
function sponsorshipRangeValue(row) {
  const raw = pickField(row, "sponsorship_tiers", "Sponsorship Tiers");
  const tiers = parseSponsorshipTiers(raw);
  for (let i = tiers.length - 1; i >= 0; i -= 1) {
    const tier = tiers[i];
    if (tier?.value && String(tier.value).toUpperCase() !== "NA") {
      return tier.label;
    }
  }
  const booth = row?.payload?.booth_pricing;
  if (Array.isArray(booth) && booth.length > 0) {
    for (let i = booth.length - 1; i >= 0; i -= 1) {
      const label = String(booth[i]?.tier || "").trim();
      if (label) return label;
    }
  }
  return "";
}

function formatDate(d) {
  if (!d) return "—";
  return String(d).slice(0, 10);
}

function formatDateLong(d) {
  if (!d) return "—";
  try {
    return new Date(d).toLocaleDateString(undefined, {
      year: "numeric",
      month: "short",
      day: "numeric",
    });
  } catch {
    return String(d).slice(0, 10);
  }
}

function pickQuery(q, key) {
  const v = q[key];
  if (v == null) return "";
  return Array.isArray(v) ? v[0] : v;
}

function scoreToneClass(score) {
  if (score == null) return "bg-gray-100 text-gray-700 border-gray-200";
  if (score >= 80) return "bg-emerald-50 text-emerald-800 border-emerald-200";
  if (score >= 60) return "bg-indigo-50 text-indigo-800 border-indigo-200";
  if (score >= 40) return "bg-amber-50 text-amber-800 border-amber-200";
  return "bg-gray-100 text-gray-700 border-gray-200";
}

function formatCurrency(value, currency) {
  const n = Number(value);
  if (!Number.isFinite(n) || n <= 0) return null;
  const code = (currency || "USD").toString().toUpperCase();
  try {
    return new Intl.NumberFormat(undefined, {
      style: "currency",
      currency: code,
      maximumFractionDigits: 0,
    }).format(n);
  } catch {
    return `${code} ${n}`;
  }
}

/** First non-empty string from row / payload (supports snake_case + CSV labels). */
function pickField(row, ...keys) {
  const p = row?.payload || {};
  for (const key of keys) {
    const value = coerceFieldText(row?.[key] ?? p?.[key]);
    if (value) return value;
  }
  return "";
}

function coerceFieldText(value) {
  if (value == null) return "";
  if (typeof value === "string") return value.trim();
  if (typeof value === "number" || typeof value === "boolean") {
    return String(value).trim();
  }
  if (typeof value === "object") {
    // Webflow / CMS rich-text shapes
    for (const key of ["html", "text", "value", "content"]) {
      const nested = value[key];
      if (typeof nested === "string" && nested.trim()) return nested.trim();
    }
  }
  return "";
}

function stripHtml(value) {
  return String(value || "")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|li|h\d|tr)>/gi, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#\d+;/g, " ")
    .replace(/[\u200B-\u200D\uFEFF]/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{2,}/g, "\n")
    .replace(/[ \t]{2,}/g, " ")
    .trim();
}

/** Webflow chart-bar-fill palette (cycles per row). */
const DEMOGRAPHIC_BAR_COLORS = [
  { fill: "rgb(9, 118, 195)", track: "#DBF3FB" },
  { fill: "rgb(29, 184, 43)", track: "#E0ECE1" },
  { fill: "rgb(151, 71, 255)", track: "#EBDEFD" },
];

const SPONSORSHIP_TIER_LABELS = [
  "Bronze",
  "Silver",
  "Gold",
  "Platinum",
  "Diamond",
];

/** Parse pipe-separated Webflow tier lists (Exhibitors / Sponsorship Tiers). */
function parseSponsorshipTiers(raw) {
  const text = stripHtml(raw);
  if (!text) return [];
  const parts = text.split("|").map((p) => p.trim());
  while (parts.length < SPONSORSHIP_TIER_LABELS.length) parts.push("");
  return SPONSORSHIP_TIER_LABELS.map((label, i) => ({
    label,
    value: parts[i] || "NA",
  }));
}

/** Parse Card Stats HTML/text into { label, percent } rows for demographic bars. */
function parseDemographicBreakdown(raw) {
  const text = stripHtml(raw);
  if (!text) return [];

  const items = [];
  const seen = new Set();

  const pushItem = (label, percentRaw) => {
    const cleaned = String(label || "")
      .replace(/^[\s,;•·\-–—|]+|[\s,;•·\-–—|]+$/g, "")
      .trim();
    const percent = Number(percentRaw);
    const key = cleaned.toLowerCase();
    if (!cleaned || cleaned.length > 120) return;
    if (!Number.isFinite(percent) || percent < 0 || percent > 100) return;
    if (seen.has(key)) return;
    seen.add(key);
    items.push({ label: cleaned, percent });
  };

  // Webflow format: "Banks & Financial Institutions:60% | FinTech & Payments:25%"
  const pipeParts = text
    .split("|")
    .map((part) => part.trim())
    .filter(Boolean);
  if (pipeParts.length >= 2) {
    for (const part of pipeParts) {
      const m = part.match(/^(.+?)\s*:\s*(\d{1,3})\s*%\s*$/);
      if (m) pushItem(m[1], m[2]);
    }
    if (items.length > 0) return items;
  }

  // Fallback: "Label 60%" / "Label: 60%" anywhere in the blob
  const inlineRe = /([^%\n\r|]+?)\s*:\s*(\d{1,3})\s*%/g;
  let match;
  while ((match = inlineRe.exec(text)) !== null) {
    pushItem(match[1], match[2]);
  }
  if (items.length > 0) return items;

  // Alternating lines: Label / 60%
  const lines = text
    .split(/\n+/)
    .map((l) => l.trim())
    .filter(Boolean);
  for (let i = 0; i < lines.length - 1; i += 1) {
    const pctMatch = lines[i + 1].match(/^(\d{1,3})\s*%$/);
    if (!pctMatch) continue;
    pushItem(lines[i].replace(/[:|]+$/, ""), pctMatch[1]);
    i += 1;
  }
  return items;
}

function demographicCardsFromRow(row) {
  return [1, 2, 3]
    .map((n) => {
      const heading = pickField(
        row,
        `card_${n}_heading`,
        `Card ${n} Heading`,
        `card-${n}-heading`,
      );
      const statsRaw = pickField(
        row,
        `card_${n}_stats`,
        `Card ${n} Stats`,
        `card-${n}-stats`,
      );
      const footer = pickField(
        row,
        `card_${n}_footer`,
        `Card ${n} Footer Note`,
        `card-${n}-footer-note`,
        `card-${n}-footer`,
      );
      const breakdown = parseDemographicBreakdown(statsRaw);
      const statsText = stripHtml(statsRaw);
      return {
        heading,
        statsRaw,
        statsText,
        footer,
        breakdown,
      };
    })
    .filter((c) => c.heading || c.statsText || c.footer || c.breakdown.length);
}

function imageFromPayload(row) {
  const pl = row?.payload || {};
  return (
    row?.logo_url ||
    pl.logo_url ||
    pl.Logo ||
    pl.image_url ||
    pl.cover_image_url ||
    pl.banner_url ||
    pl.image ||
    ""
  );
}

const REGION_LOCATION_HINTS = {
  north_america: [
    "usa",
    "united states",
    "canada",
    "mexico",
    "boston",
    "new york",
    "san francisco",
    "austin",
    "chicago",
    "seattle",
    "toronto",
    "vegas",
    "miami",
    "atlanta",
    "orlando",
    "california",
    "utah",
  ],
  europe: [
    "uk",
    "london",
    "paris",
    "berlin",
    "amsterdam",
    "barcelona",
    "madrid",
    "dublin",
    "munich",
    "france",
    "germany",
    "spain",
    "netherlands",
  ],
  apac: [
    "singapore",
    "tokyo",
    "japan",
    "hong kong",
    "seoul",
    "shanghai",
    "bangalore",
    "bengaluru",
    "mumbai",
    "india",
    "china",
    "sydney",
    "melbourne",
    "australia",
    "bangkok",
  ],
  latam: ["brazil", "sao paulo", "mexico", "argentina", "buenos aires", "chile", "colombia"],
  mea: ["dubai", "abu dhabi", "uae", "riyadh", "saudi", "israel", "qatar", "doha", "egypt", "nigeria", "kenya"],
};

function directoryMatchesRegion(row, regionValue) {
  if (!regionValue) return true;
  const rowRegion = getRowRegion(row);
  if (rowRegion) {
    if (rowRegion === regionValue) return true;
    if (regionValue === "apac" && (rowRegion === "asia" || rowRegion === "apac")) return true;
    if (regionValue === "mea" && (rowRegion === "middle_east" || rowRegion === "mea")) return true;
    return false;
  }
  const p = row?.payload || {};
  const venue = p.venue || {};
  const enriched = p.enriched || {};
  const hay = `${row?.location || ""} ${row?.city || ""} ${row?.country || ""} ${p.location || ""} ${venue.name || ""} ${venue.city || ""} ${venue.state || ""} ${venue.country || ""} ${enriched.city || ""} ${enriched.country || ""}`.toLowerCase();
  if (!hay.trim()) return true;
  const hints = REGION_LOCATION_HINTS[regionValue] || [
    regionValue.replace(/_/g, " "),
  ];
  return hints.some((h) => hay.includes(h));
}

function isDirectoryRow(row) {
  return row?.source === "directory";
}

function validationStatusOf(row) {
  if (!row || isDirectoryRow(row)) return "";
  const review =
    row.payload?.validation?.review ||
    row.validation?.review ||
    null;
  // Human confirm wins even if a stale needs_review status lingered.
  if (review?.action === "confirmed") return "verified";
  return (
    row.validation_status ||
    row.payload?.validation?.status ||
    row.validation?.status ||
    ""
  );
}

function ValidationBadge({ status }: { status?: string }) {
  // Only surface strong verification — soft review issues stay internal.
  if (status === "verified") {
    return (
      <Badge className="border border-emerald-200 bg-emerald-50 font-semibold text-emerald-800 shadow-sm">
        Verified
      </Badge>
    );
  }
  return null;
}

/** Event image with a neutral placeholder when no image is available. */
function EventImage({ row, className, overlayClassName, showOverlay = false }) {
  const [failed, setFailed] = useState(false);
  const src = imageFromPayload(row);
  const showImage = !!src && !failed;

  return (
    <div
      className={cn(
        "relative w-full overflow-hidden",
        showImage ? "bg-gray-100" : "bg-gray-300",
        className,
      )}
    >
      {showImage ? (
        // eslint-disable-next-line @next/next/no-img-element
        <img
          src={src}
          alt=""
          loading="lazy"
          onError={() => setFailed(true)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div className="flex h-full w-full items-center justify-center text-gray-400">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-gray-200 bg-white shadow-sm">
            <CalendarDays className="h-6 w-6" />
          </div>
        </div>
      )}
      {showImage && showOverlay && (
        <div
          className={cn(
            "pointer-events-none absolute inset-0 bg-gradient-to-t from-black/70  via-black/20 to-transparent",
            overlayClassName,
          )}
        />
      )}
    </div>
  );
}

export default function EventsDiscoverPage() {
  const router = useRouter();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const workspaceRole =
    workspaceId && userData?.roles
      ? userData.roles[String(workspaceId)] || userData.roles[workspaceId]
      : null;
  const canRefresh =
    userData?.permissions?.is_workspace_admin === true ||
    workspaceRole === "event_manager";
  const isWorkspaceAdmin =
    userData?.permissions?.is_workspace_admin === true;

  const qp = router.query;
  const region = pickQuery(qp, "region");
  const sort = pickQuery(qp, "sort") || "icp";
  const minScore = pickQuery(qp, "min_icp_score") || "";
  const budgetMax = pickQuery(qp, "budget_max") || "";
  const category = pickQuery(qp, "category") || "";
  const country = pickQuery(qp, "country") || "";
  const sponsorship = pickQuery(qp, "sponsorship") || "";
  const audience = pickQuery(qp, "audience") || "";
  const formatFilter = pickQuery(qp, "format") || "";
  const priceFilter = pickQuery(qp, "price") || "";
  const locationFilter = pickQuery(qp, "location") || "";
  const quickFilter = pickQuery(qp, "quick") || "";
  const dateFrom = pickQuery(qp, "date_from") || "";
  const dateTo = pickQuery(qp, "date_to") || "";
  const watchlistOnly = pickQuery(qp, "watchlist") === "true";
  const urlSearchPrompt = pickQuery(qp, "q") || "";

  const setParam = useCallback(
    (key, val) => {
      const next = { ...router.query };
      if (val === "" || val === false || val == null) delete next[key];
      else next[key] = String(val);
      router.replace({ pathname: router.pathname, query: next }, undefined, {
        shallow: true,
      });
    },
    [router],
  );

  const [detailRow, setDetailRow] = useState(null);
  const [refreshing, setRefreshing] = useState(false);
  const [creatingId, setCreatingId] = useState(null);
  const [searchInput, setSearchInput] = useState(urlSearchPrompt);
  const [activeSearchPrompt, setActiveSearchPrompt] = useState("");
  const [promptResults, setPromptResults] = useState(null);
  const [promptDirectoryResults, setPromptDirectoryResults] = useState([]);
  const [searching, setSearching] = useState(false);
  const [aiSearching, setAiSearching] = useState(false);
  const [searchHistoryItems, setSearchHistoryItems] = useState([]);
  const searchRequestIdRef = useRef(0);
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [visibleCount, setVisibleCount] = useState(DISCOVER_PAGE_SIZE);
  const loadMoreRef = useRef(null);

  const inPromptSearchMode = Boolean(activeSearchPrompt && promptResults != null);

  useEffect(() => {
    setSearchInput(urlSearchPrompt);
  }, [urlSearchPrompt]);

  const refreshSearchHistory = useCallback(() => {
    if (!workspaceId) {
      setSearchHistoryItems([]);
      return;
    }
    const cache = loadDiscoverSearchCache(workspaceId);
    setSearchHistoryItems(
      (cache?.history || []).map((entry) => ({
        prompt: entry.prompt,
        searchedAt: entry.searchedAt,
        resultCount:
          (entry.results?.length ?? 0) + (entry.directoryResults?.length ?? 0),
      })),
    );
  }, [workspaceId]);

  const applyCachedSearch = useCallback(
    (entry, { syncUrl = true } = {}) => {
      if (!entry) return;
      setActiveSearchPrompt(entry.prompt);
      setSearchInput(entry.prompt);
      setPromptResults(entry.results || []);
      setPromptDirectoryResults(entry.directoryResults || []);
      if (syncUrl) setParam("q", entry.prompt);
    },
    [setParam],
  );

  useEffect(() => {
    if (!workspaceId || !router.isReady || searching || aiSearching) return;

    refreshSearchHistory();

    const promptToRestore = String(urlSearchPrompt || "").trim();
    if (!promptToRestore) {
      setActiveSearchPrompt("");
      setPromptResults(null);
      setPromptDirectoryResults([]);
      return;
    }

    const entry = findDiscoverSearchEntry(workspaceId, promptToRestore);
    if (
      entry &&
      Array.isArray(entry.results) &&
      promptsAreExactMatch(entry.prompt, promptToRestore)
    ) {
      applyCachedSearch(entry, { syncUrl: false });
      return;
    }

    if (promptsAreExactMatch(activeSearchPrompt, promptToRestore)) return;

    setActiveSearchPrompt(promptToRestore);
    setPromptResults([]);
    setPromptDirectoryResults([]);
  }, [
    workspaceId,
    router.isReady,
    urlSearchPrompt,
    activeSearchPrompt,
    searching,
    aiSearching,
    applyCachedSearch,
    refreshSearchHistory,
  ]);

  const filterDiscoveredRows = useCallback((rows) => {
    let filtered = [...(rows || [])];

    if (region) {
      filtered = filtered.filter((row) => {
        if (isDirectoryRow(row)) return directoryMatchesRegion(row, region);
        return (row.region || "").toLowerCase() === region.toLowerCase();
      });
    }
    if (country) {
      filtered = filtered.filter((row) =>
        matchesFilterValue(countryValue(row), country),
      );
    }
    if (category) {
      filtered = filtered.filter((row) => {
        if (isDirectoryRow(row)) {
          return matchesFilterValue(row.industry || row.category, category);
        }
        return matchesFilterValue(row.category || row.industry, category);
      });
    }
    if (sponsorship) {
      filtered = filtered.filter((row) =>
        matchesFilterValue(sponsorshipRangeValue(row), sponsorship),
      );
    }
    if (audience) {
      filtered = filtered.filter((row) =>
        matchesFilterValue(
          row.audience_segment || row.payload?.audience_segment,
          audience,
        ),
      );
    }
    if (formatFilter) {
      filtered = filtered.filter((row) =>
        matchesFilterValue(
          row.format ||
            row.payload?.format ||
            row.event_type ||
            row.payload?.event_type,
          formatFilter,
        ),
      );
    }
    if (priceFilter) {
      filtered = filtered.filter((row) =>
        matchesFilterValue(ticketPriceValue(row), priceFilter),
      );
    }
    if (locationFilter) {
      filtered = filtered.filter((row) =>
        matchesFilterValue(locationValue(row), locationFilter),
      );
    }
    if (minScore) {
      const min = parseInt(minScore, 10);
      if (!Number.isNaN(min)) {
        filtered = filtered.filter(
          (row) => (row.icp_fit_score || 0) >= min,
        );
      }
    }
    if (budgetMax) {
      const max = parseInt(budgetMax, 10);
      if (!Number.isNaN(max)) {
        filtered = filtered.filter((row) => {
          if (isDirectoryRow(row)) return true;
          return (row.estimated_budget_total || 0) <= max;
        });
      }
    }
    if (dateFrom) {
      filtered = filtered.filter(
        (row) => !row.start_date || row.start_date >= dateFrom,
      );
    }
    if (dateTo) {
      filtered = filtered.filter(
        (row) => !row.start_date || row.start_date <= dateTo,
      );
    }
    if (watchlistOnly) {
      filtered = filtered.filter((row) => row.is_saved);
    }

    if (sort === "date") {
      filtered.sort((a, b) =>
        String(a.start_date || "").localeCompare(String(b.start_date || "")),
      );
    } else if (sort === "budget") {
      filtered.sort(
        (a, b) => (b.estimated_budget_total || 0) - (a.estimated_budget_total || 0),
      );
    } else if (sort === "leads") {
      filtered.sort(
        (a, b) => (b.estimated_icp_leads || 0) - (a.estimated_icp_leads || 0),
      );
    }

    return filtered;
  }, [
    region,
    country,
    category,
    sponsorship,
    audience,
    formatFilter,
    priceFilter,
    locationFilter,
    minScore,
    budgetMax,
    dateFrom,
    dateTo,
    watchlistOnly,
    sort,
  ]);

  const handleClearFilters = useCallback(() => {
    const next = { ...router.query };

    [
      "region",
      "country",
      "sponsorship",
      "min_icp_score",
      "budget_max",
      "category",
      "audience",
      "format",
      "price",
      "location",
      "quick",
      "date_from",
      "date_to",
      "watchlist",
      "sort",
    ].forEach((k) => delete next[k]);

    next.sort = "icp";

    router.replace(
      { pathname: router.pathname, query: next },
      undefined,
      { shallow: true },
    );
  }, [router]);

  const removeFilter = useCallback(
    (key: string) => {
      const next = { ...router.query };
      const keyMapping: Record<string, string> = {
        sort: "sort",
        category: "category",
        country: "country",
        sponsorship: "sponsorship",
        audience: "audience",
        format: "format",
        price: "price",
        location: "location",
        quick: "quick",
        region: "region",
        min_icp_score: "min_icp_score",
        budget_max: "budget_max",
        watchlist: "watchlist",
        date_from: "date_from",
        date_to: "date_to",
      };

      const urlKey = keyMapping[key] || key;
      delete next[urlKey];
      if (key === "sort") next.sort = "icp";

      router.replace(
        { pathname: router.pathname, query: next },
        undefined,
        { shallow: true },
      );
    },
    [router],
  );

  const listKey =
    workspaceId != null && router.isReady && (inPromptSearchMode || watchlistOnly)
      ? [
        "ai-suggested-events",
        workspaceId,
        region,
        sort,
        minScore,
        budgetMax,
        watchlistOnly,
        category,
        dateFrom,
        dateTo,
      ]
      : null;

  const { data, mutate, isLoading } = useSWR(
    listKey,
    () =>
      listAiSuggestedEvents(workspaceId, {
        watchlist: watchlistOnly ? "true" : undefined,
        sort,
        min_icp_score: minScore || undefined,
        budget_max: budgetMax || undefined,
        region: region || undefined,
        category: category || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      }),
    { revalidateOnFocus: false },
  );

  const { data: directoryData, isLoading: directoryLoading } = useSWR(
    workspaceId != null && router.isReady && inPromptSearchMode && !watchlistOnly
      ? ["discover-directory-recommend", workspaceId]
      : null,
    () => recommendDirectoryEvents(workspaceId, { limit: 2000 }),
    { revalidateOnFocus: false },
  );

  const promptSuggestions = DISCOVER_PROMPT_SUGGESTIONS;

  const handlePromptSearch = async () => {
    const prompt = searchInput.trim();
    if (!workspaceId || !prompt) return;

    const requestId = ++searchRequestIdRef.current;
    setSearching(true);
    setAiSearching(false);
    setActiveSearchPrompt(prompt);
    setSearchInput(prompt);
    setParam("q", prompt);

    // Persist ICP signals from the prompt into Settings → ICP (fill empty only).
    if (isWorkspaceAdmin) {
      const extracted = extractIcpFromPrompt(prompt);
      if (hasIcpPatchFields(extracted)) {
        getWorkspaceIcpConfig(workspaceId)
          .then((existing) => {
            const patch = mergeIcpFillEmpty(existing, extracted);
            if (!hasIcpPatchFields(patch)) return null;
            return patchWorkspaceIcpConfig(workspaceId, patch).then(() => patch);
          })
          .then((saved) => {
            if (!saved) return;
            toast.success("ICP updated from your prompt (Settings → ICP)", {
              id: "discover-icp-fill",
              duration: 3500,
            });
          })
          .catch(() => {
            // Non-blocking — search should still complete.
          });
      }
    }

    setPromptDirectoryResults([]);
    setPromptResults([]);

    const toastId = "discover-search";
    toast.loading("Searching curated events…", {
      id: toastId,
      duration: Infinity,
    });

    try {
      const dirRes = await recommendDirectoryEvents(workspaceId, {
        limit: 2000,
        q: prompt,
      }).catch(() => ({ results: [] }));
      if (requestId !== searchRequestIdRef.current) return;

      const nextDirectory = filterAndRankByPrompt(
        Array.isArray(dirRes?.results) ? dirRes.results : [],
        prompt,
      );

      setPromptDirectoryResults(nextDirectory);
      saveDiscoverSearchSession(workspaceId, {
        prompt,
        results: [],
        directoryResults: nextDirectory,
        searchedAt: Date.now(),
      });
      refreshSearchHistory();

      // Flip AI flag before clearing curated search so restore effects never
      // treat the mid-flight empty AI cache as a finished search.
      setAiSearching(true);
      setSearching(false);

      // Keep a top-right loading toast while AI search runs (do not end on curated success).
      if (nextDirectory.length > 0) {
        toast.loading(
          `Found ${nextDirectory.length} curated · searching web…`,
          { id: toastId, duration: Infinity },
        );
      } else {
        toast.loading("Searching the web…", {
          id: toastId,
          duration: Infinity,
        });
      }
      try {
        const res = await searchDiscoveredEvents(workspaceId, {
          prompt,
          includeDirectory: false,
          query: {
            sort,
            budget_max: budgetMax || undefined,
          },
        });
        if (requestId !== searchRequestIdRef.current) return;

        const nextResults = filterAndRankByPrompt(res?.results || [], prompt);
        const searchError = res?.ai_error || null;
        setPromptResults(nextResults);
        saveDiscoverSearchSession(workspaceId, {
          prompt,
          results: nextResults,
          directoryResults: nextDirectory,
          searchedAt: Date.now(),
        });
        refreshSearchHistory();
        const aiOnly = filterAiAgainstDirectory(nextDirectory, nextResults);
        const totalFound = nextDirectory.length + aiOnly.length;
        const dirCreated = Number(res?.stats?.directory?.created || 0);
        if (aiOnly.length > 0) {
          toast.success(
            dirCreated > 0
              ? `Found ${nextDirectory.length} curated · ${aiOnly.length} from AI · ${dirCreated} sent to Unpublished`
              : `Found ${nextDirectory.length} curated · ${aiOnly.length} from AI`,
            { id: toastId },
          );
        } else if (searchError && totalFound === 0) {
          toast.error(searchError, { id: toastId });
        } else if (totalFound === 0) {
          toast("No events matched that prompt — try broader terms.", {
            id: toastId,
            icon: "🔍",
          });
        } else {
          toast.dismiss(toastId);
        }
      } catch (e) {
        if (requestId !== searchRequestIdRef.current) return;
        if (nextDirectory.length === 0) {
          toast.error(e?.message || "Search failed", { id: toastId });
        } else {
          toast.dismiss(toastId);
        }
      } finally {
        if (requestId === searchRequestIdRef.current) {
          setAiSearching(false);
        }
      }
    } catch (e) {
      if (requestId !== searchRequestIdRef.current) return;
      toast.dismiss(toastId);
      setPromptResults([]);
      setPromptDirectoryResults([]);
      toast.error(e?.message || "Search failed");
    } finally {
      if (requestId === searchRequestIdRef.current) {
        setSearching(false);
      }
    }
  };

  const clearPromptSearch = useCallback(() => {
    searchRequestIdRef.current += 1;
    toast.dismiss("discover-search");
    setSearching(false);
    setAiSearching(false);
    setSearchInput("");
    setActiveSearchPrompt("");
    setPromptResults(null);
    setPromptDirectoryResults([]);
    setParam("q", "");
    if (workspaceId) clearActiveDiscoverSearch(workspaceId);
    mutate();
  }, [mutate, setParam, workspaceId]);

  const toggleWatchlist = useCallback(() => {
    if (watchlistOnly) {
      setParam("watchlist", "");
      return;
    }
    // Leave search results behind so Watchlist is a clean saved-only view.
    searchRequestIdRef.current += 1;
    toast.dismiss("discover-search");
    setSearching(false);
    setAiSearching(false);
    setSearchInput("");
    setActiveSearchPrompt("");
    setPromptResults(null);
    setPromptDirectoryResults([]);
    if (workspaceId) clearActiveDiscoverSearch(workspaceId);
    const next = { ...router.query };
    delete next.q;
    next.watchlist = "true";
    router.replace({ pathname: router.pathname, query: next }, undefined, {
      shallow: true,
    });
  }, [watchlistOnly, setParam, workspaceId, router]);

  const handlePromptChange = useCallback(
    (value) => {
      setSearchInput(value);
      if (String(value || "").trim()) return;
      clearPromptSearch();
    },
    [clearPromptSearch],
  );

  const restoreSearchFromHistory = useCallback(
    (prompt) => {
      if (!workspaceId) return;
      searchRequestIdRef.current += 1;
      toast.dismiss("discover-search");
      setSearching(false);
      setAiSearching(false);
      const entry = findDiscoverSearchEntry(workspaceId, prompt);
      if (
        !entry ||
        !promptsAreExactMatch(entry.prompt, prompt) ||
        !Array.isArray(entry.results)
      ) {
        setSearchInput(prompt);
        setActiveSearchPrompt("");
        setPromptResults(null);
        setPromptDirectoryResults([]);
        return;
      }
      applyCachedSearch(entry);
      saveDiscoverSearchSession(workspaceId, entry);
      refreshSearchHistory();
    },
    [workspaceId, applyCachedSearch, refreshSearchHistory],
  );

  const handleClearSearchHistory = useCallback(() => {
    if (!workspaceId) return;
    clearDiscoverSearchHistory(workspaceId);
    refreshSearchHistory();
    toast.success("Search history cleared");
  }, [workspaceId, refreshSearchHistory]);

  const curatedBase = useMemo(() => {
    if (watchlistOnly) return data?.directory_results || [];
    if (inPromptSearchMode) return promptDirectoryResults || [];
    return [];
  }, [
    watchlistOnly,
    inPromptSearchMode,
    promptDirectoryResults,
    data?.directory_results,
  ]);

  const aiBase = useMemo(() => {
    if (inPromptSearchMode) return promptResults || [];
    if (watchlistOnly) return data?.results || [];
    return [];
  }, [inPromptSearchMode, promptResults, watchlistOnly, data?.results]);

  const mergedBase = useMemo(() => {
    const aiDeduped = filterAiAgainstDirectory(curatedBase, aiBase).map(
      (row) => ({
        ...row,
        source: row.source || "ai",
      }),
    );
    const combined = [...curatedBase, ...aiDeduped];
    return combined;
  }, [curatedBase, aiBase]);

  const curatedResultCount = useMemo(
    () => mergedBase.filter((row) => isDirectoryRow(row)).length,
    [mergedBase],
  );
  const aiResultCount = mergedBase.length - curatedResultCount;

  const results = useMemo(
    () => filterDiscoveredRows(mergedBase),
    [mergedBase, filterDiscoveredRows],
  );
  const hiddenByFiltersCount =
    mergedBase.length > results.length ? mergedBase.length - results.length : 0;
  const storedTotalCount =
    (data?.stored_total_count || 0) + (directoryData?.count || 0);
  const listLoading = inPromptSearchMode
    ? searching && mergedBase.length === 0
    : watchlistOnly
    ? isLoading
    : false;

  const industryOptions = useMemo(
    () =>
      countFieldOptions(
        mergedBase,
        (row) => row.industry || row.category || row.payload?.category,
      ),
    [mergedBase],
  );
  const countryOptions = useMemo(
    () => countFieldOptions(mergedBase, countryValue),
    [mergedBase],
  );
  const sponsorshipOptions = useMemo(
    () => countFieldOptions(mergedBase, sponsorshipRangeValue),
    [mergedBase],
  );
  const regionOptions = useMemo(
    () =>
      REGIONS.filter((r) => r.value).map((r) => ({
        value: r.value,
        label: r.label,
        count: mergedBase.filter((row) => {
          if (isDirectoryRow(row)) return directoryMatchesRegion(row, r.value);
          return (row.region || "").toLowerCase() === r.value.toLowerCase();
        }).length,
      })),
    [mergedBase],
  );

  const activeFilterCount =
    (region ? 1 : 0) +
    (country ? 1 : 0) +
    (sponsorship ? 1 : 0) +
    (minScore ? 1 : 0) +
    (budgetMax ? 1 : 0) +
    (category ? 1 : 0) +
    (dateFrom ? 1 : 0) +
    (dateTo ? 1 : 0);
  const hasUrlFilters = activeFilterCount > 0;

  const handleSidebarFilterChange = useCallback(
    (key, value) => {
      setParam(key, value || "");
    },
    [setParam],
  );

  const sortedChronological = useMemo(() => {
    return [...results].sort((a, b) => {
      const ad = a.start_date || "";
      const bd = b.start_date || "";
      return ad.localeCompare(bd);
    });
  }, [results]);

  const sortedRows = sort === "date" ? sortedChronological : results;

  const resultsFingerprint = useMemo(
    () =>
      [
        sort,
        region,
        country,
        sponsorship,
        category,
        audience,
        formatFilter,
        priceFilter,
        locationFilter,
        quickFilter,
        dateFrom,
        dateTo,
        watchlistOnly ? "1" : "0",
        minScore,
        budgetMax,
        activeSearchPrompt,
        sortedRows.length,
      ].join("|"),
    [
      sort,
      region,
      country,
      sponsorship,
      category,
      audience,
      formatFilter,
      priceFilter,
      locationFilter,
      quickFilter,
      dateFrom,
      dateTo,
      watchlistOnly,
      minScore,
      budgetMax,
      activeSearchPrompt,
      sortedRows.length,
    ],
  );

  useEffect(() => {
    setVisibleCount(DISCOVER_PAGE_SIZE);
  }, [resultsFingerprint]);

  const visibleRows = useMemo(
    () => sortedRows.slice(0, visibleCount),
    [sortedRows, visibleCount],
  );
  const hasMoreEvents = visibleCount < sortedRows.length;

  useEffect(() => {
    if (!hasMoreEvents) return;
    const node = loadMoreRef.current;
    if (!node) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (!entries[0]?.isIntersecting) return;
        setVisibleCount((count) =>
          Math.min(count + DISCOVER_PAGE_SIZE, sortedRows.length),
        );
      },
      { root: null, rootMargin: "280px 0px", threshold: 0 },
    );

    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMoreEvents, sortedRows.length, visibleCount]);

  const latestFetchedAtMs = useMemo(() => {
    return results.reduce((max, row) => {
      const t = row.fetched_at ? new Date(row.fetched_at).getTime() : 0;
      return Math.max(max, t);
    }, 0);
  }, [results]);

  const pollForDiscoveryUpdate = async (baselineMs) => {
    const maxAttempts = 40;
    for (let attempt = 0; attempt < maxAttempts; attempt += 1) {
      await new Promise((resolve) => setTimeout(resolve, 3000));
      const fresh = await listAiSuggestedEvents(workspaceId, {
        watchlist: watchlistOnly ? "true" : undefined,
        sort,
        min_icp_score: minScore || undefined,
        budget_max: budgetMax || undefined,
        region: region || undefined,
        category: category || undefined,
        date_from: dateFrom || undefined,
        date_to: dateTo || undefined,
      });
      const latest = (fresh?.results || []).reduce((max, row) => {
        const t = row.fetched_at ? new Date(row.fetched_at).getTime() : 0;
        return Math.max(max, t);
      }, 0);
      if (latest > baselineMs) {
        return fresh;
      }
    }
    return null;
  };

  const handleRefresh = async (waitForResults = false, deep = false) => {
    if (!workspaceId) return;
    setRefreshing(true);
    const toastId = "discover-refresh";
    try {
      if (waitForResults) {
        const baselineMs = latestFetchedAtMs;
        await refreshDiscoveredEvents(workspaceId, {
          sync: false,
          deep,
          force: true,
        });
        toast.loading(
          deep ? "Deep search running…" : "Discovering events…",
          { id: toastId },
        );
        const updated = await pollForDiscoveryUpdate(baselineMs);
        toast.dismiss(toastId);
        if (updated) {
          await mutate(updated, { revalidate: false });
          toast.success("Events updated");
        } else {
          await mutate();
          toast.success("Refresh is still running — check back in a minute.");
        }
      } else {
        await refreshDiscoveredEvents(workspaceId, {
          sync: false,
          deep,
          force: true,
        });
        toast.success(
          deep
            ? "Deep search queued (OpenAI) — results update in a few minutes."
            : "Refresh queued — results update in a few minutes.",
        );
      }
    } catch (e) {
      toast.dismiss(toastId);
      const msg = e?.message || "Refresh failed";
      if (/failed to fetch|networkerror|load failed|cors/i.test(msg)) {
        toast.error(
          "Request timed out or could not reach the API. Try again — refresh now runs in the background.",
        );
      } else {
        toast.error(msg);
      }
    } finally {
      setRefreshing(false);
    }
  };

  const toggleSave = async (row) => {
    if (!workspaceId || !row?.id) return;
    try {
      const nextSaved = !row.is_saved;
      const curated = isDirectoryRow(row);
      if (row.is_saved) {
        if (curated) {
          await unsaveDirectoryEntry(workspaceId, row.id);
        } else {
          await unsaveDiscoveredEvent(workspaceId, row.id);
        }
        toast.success("Removed from watchlist");
      } else {
        if (curated) {
          await saveDirectoryEntry(workspaceId, row.id);
        } else {
          await saveDiscoveredEvent(workspaceId, row.id);
        }
        toast.success("Saved to watchlist");
      }
      if (inPromptSearchMode) {
        if (curated && promptDirectoryResults) {
          setPromptDirectoryResults(
            promptDirectoryResults.map((r) =>
              String(r.id) === String(row.id) ? { ...r, is_saved: nextSaved } : r,
            ),
          );
        } else if (!curated && promptResults) {
          const nextResults = promptResults.map((r) =>
            String(r.id) === String(row.id) ? { ...r, is_saved: nextSaved } : r,
          );
          setPromptResults(nextResults);
          if (workspaceId) {
            updateActiveDiscoverSearchResults(workspaceId, nextResults);
          }
        }
      }
      setDetailRow((prev) =>
        prev && String(prev.id) === String(row.id)
          ? { ...prev, is_saved: nextSaved }
          : prev,
      );
      await mutate();
    } catch (e) {
      toast.error(e.message || "Could not update watchlist");
    }
  };

  const [reviewingId, setReviewingId] = useState(null);

  const patchAiRowLocal = useCallback(
    (id, patch) => {
      const targetId = String(id);
      if (inPromptSearchMode && promptResults) {
        const nextResults = promptResults.map((r) =>
          String(r.id) === targetId ? { ...r, ...patch } : r,
        );
        setPromptResults(nextResults);
        if (workspaceId) {
          updateActiveDiscoverSearchResults(workspaceId, nextResults);
        }
      }
      setDetailRow((prev) =>
        prev && String(prev.id) === targetId ? { ...prev, ...patch } : prev,
      );
    },
    [inPromptSearchMode, promptResults, workspaceId],
  );

  const removeAiRowLocal = useCallback(
    (id) => {
      const targetId = String(id);
      if (inPromptSearchMode && promptResults) {
        const nextResults = promptResults.filter(
          (r) => String(r.id) !== targetId,
        );
        setPromptResults(nextResults);
        if (workspaceId) {
          updateActiveDiscoverSearchResults(workspaceId, nextResults);
        }
      }
      setDetailRow((prev) =>
        prev && String(prev.id) === targetId ? null : prev,
      );
    },
    [inPromptSearchMode, promptResults, workspaceId],
  );

  const reviewAiRow = async (row, action) => {
    if (!workspaceId || isDirectoryRow(row)) return;
    const rowId = String(row.id);
    setReviewingId(rowId);

    // Optimistic UI: clear the warning immediately on confirm.
    let rollbackPatch = null;
    if (action === "confirm") {
      const priorValidation = row.payload?.validation || row.validation || {};
      rollbackPatch = {
        validation_status: row.validation_status || priorValidation.status || "",
        validation: priorValidation,
        payload: row.payload || {},
      };
      const clearedValidation = {
        ...priorValidation,
        status: "verified",
        issues: [],
        resolved_issues: priorValidation.issues || [],
        review: {
          ...(priorValidation.review || {}),
          action: "confirmed",
        },
      };
      patchAiRowLocal(rowId, {
        validation_status: "verified",
        validation: clearedValidation,
        payload: {
          ...(row.payload || {}),
          validation: clearedValidation,
        },
      });
    }

    try {
      const res = await reviewDiscoveredEvent(workspaceId, rowId, action);
      if (action === "dismiss") {
        removeAiRowLocal(rowId);
        toast.success("Dismissed — hidden from Discover");
      } else if (action === "submit_to_directory") {
        const submission = res?.directory_submission || {
          entry_id: res?.directory_entry_id,
          status: res?.directory_status || "draft",
        };
        patchAiRowLocal(rowId, {
          directory_submission: submission,
          payload: {
            ...(row.payload || {}),
            directory_submission: submission,
          },
        });
        toast.success(
          res?.created
            ? "Sent to Unpublished directory for curation"
            : "Updated Unpublished directory entry",
        );
      } else {
        const priorIssues = row.payload?.validation?.issues || [];
        const validation = {
          ...(res?.validation || row.payload?.validation || {}),
          status: "verified",
          issues: [],
          resolved_issues:
            res?.validation?.resolved_issues || priorIssues,
          review: {
            ...((res?.validation || {}).review || { action: "confirmed" }),
            action: "confirmed",
          },
        };
        patchAiRowLocal(rowId, {
          validation_status: "verified",
          validation,
          payload: {
            ...(row.payload || {}),
            validation,
          },
          status: res?.status || row.status,
        });
        toast.success("Warning removed — marked verified");
      }
      await mutate();
    } catch (e) {
      if (rollbackPatch) {
        patchAiRowLocal(rowId, rollbackPatch);
      }
      toast.error(e?.message || `Could not ${action}`);
    } finally {
      setReviewingId(null);
    }
  };

  const quickCreate = async (id) => {
    if (!workspaceId) return;
    setCreatingId(id);
    try {
      const res = await createEventFromDiscovered(workspaceId, id);
      const eid = res.event?.id || res.event_id;
      if (eid) {
        captureProductEvent("event_created", {
          workspace_id: workspaceId,
          event_id: String(eid),
          source: "discovered",
          already_converted: Boolean(res.already_converted),
        });
        toast.success(
          res.already_converted ? "Opening existing event" : "Event created",
        );
        window.location.href = workspacePath(workspaceId, `/${eid}`);
      }
    } catch (e) {
      toast.error(e.message || "Create failed");
    } finally {
      setCreatingId(null);
    }
  };

  const createHref =
    workspaceId && detailRow
      ? isDirectoryRow(detailRow)
        ? `${workspacePath(workspaceId, "/create")}?directory_entry_id=${detailRow.id}&participation=sponsored`
        : `${workspacePath(workspaceId, "/create")}?discovered_id=${detailRow.id}&participation=sponsored`
      : "#";

  return (
    <>
      <DiscoverHero
        prompt={searchInput}
        onPromptChange={handlePromptChange}
        onSearch={handlePromptSearch}
        searching={searching || aiSearching}
        disabled={!workspaceId}
        searchHistory={searchHistoryItems}
        activeSearchPrompt={activeSearchPrompt}
        onRestoreHistory={restoreSearchFromHistory}
        onClearHistory={handleClearSearchHistory}
        promptSuggestions={promptSuggestions}
        onSelectSuggestion={setSearchInput}
      />

      <div className="relative z-[1] mx-auto flex min-h-0 w-full max-w-[1600px] flex-col gap-5 bg-white px-6 pb-6 pt-0 sm:px-8 sm:pb-8">
      {inPromptSearchMode && !watchlistOnly && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-indigo-100 bg-indigo-50/60 px-3 py-2 text-sm text-indigo-900">
          <Sparkles className="h-4 w-4 shrink-0 text-indigo-600" />
          <span className="min-w-0 flex-1">
            Results for:{" "}
            <span className="font-medium">&ldquo;{activeSearchPrompt}&rdquo;</span>
            <span className="text-indigo-700/80">
              {" "}
              · {curatedResultCount} curated
              {aiResultCount > 0 ? ` · ${aiResultCount} from AI` : ""}
              {aiSearching ? " · searching web…" : searching ? " · searching…" : ""}
            </span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 shrink-0 rounded-lg px-2 text-indigo-700 hover:bg-indigo-100 hover:text-indigo-900"
            onClick={clearPromptSearch}
          >
            <X className="mr-1 h-4 w-4" />
            Clear search
          </Button>
        </div>
      )}

      {watchlistOnly && (
        <div className="flex flex-wrap items-center gap-2 rounded-xl border border-violet-100 bg-violet-50/70 px-3 py-2 text-sm text-violet-950">
          <BookmarkCheck className="h-4 w-4 shrink-0 text-violet-700" />
          <span className="min-w-0 flex-1">
            Watchlist
            <span className="text-violet-800/80">
              {" "}
              · {sortedRows.length} saved{" "}
              {sortedRows.length === 1 ? "event" : "events"}
            </span>
          </span>
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="h-8 shrink-0 rounded-lg px-2 text-violet-800 hover:bg-violet-100 hover:text-violet-950"
            onClick={() => setParam("watchlist", "")}
          >
            <X className="mr-1 h-4 w-4" />
            Close watchlist
          </Button>
        </div>
      )}

      <div className="min-w-0 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              {!listLoading &&
                (sortedRows.length > 0 ||
                  (!inPromptSearchMode && storedTotalCount > 0)) && (
                  <p className="text-sm text-gray-500">
                    Showing{" "}
                    <span className="font-medium text-gray-900">
                      {Math.min(visibleRows.length, sortedRows.length)}
                    </span>
                    {sortedRows.length > 0 && (
                      <>
                        {" "}
                        of{" "}
                        <span className="font-medium text-gray-900">
                          {sortedRows.length.toLocaleString()}
                        </span>
                      </>
                    )}
                    {inPromptSearchMode ? (
                      <>
                        {" "}
                        {sortedRows.length === 1 ? "event" : "events"} from
                        curated directory + AI
                      </>
                    ) : watchlistOnly ? (
                      <>
                        {" "}
                        saved {sortedRows.length === 1 ? "event" : "events"} in
                        watchlist
                      </>
                    ) : (
                      <>
                        {!inPromptSearchMode &&
                        storedTotalCount != null &&
                        storedTotalCount > sortedRows.length ? (
                          <>
                            {" "}
                            (filtered from{" "}
                            <span className="font-medium text-gray-900">
                              {storedTotalCount.toLocaleString()}
                            </span>
                            )
                          </>
                        ) : null}{" "}
                        {sortedRows.length === 1 ? "event" : "events"}
                      </>
                    )}
                  </p>
                )}
            </div>

            <div className="flex shrink-0 flex-wrap items-center gap-2">
              {canRefresh && (
                <Button
                  variant="outline"
                  size="icon"
                  disabled={refreshing || !workspaceId}
                  onClick={() => handleRefresh(true, false)}
                  className="h-10 w-10 shrink-0 rounded-xl border-gray-200 bg-white text-gray-700"
                  title="Refresh discovered events"
                  aria-label="Refresh discovered events"
                >
                  <RefreshCw
                    className={cn("h-4 w-4", refreshing && "animate-spin")}
                  />
                </Button>
              )}

              <Button
                variant="outline"
                className={cn(
                  "h-10 gap-2 rounded-xl border-gray-200 bg-white font-medium text-gray-700",
                  watchlistOnly &&
                    "border-violet-700 bg-violet-700 text-white hover:bg-violet-800 hover:text-white",
                )}
                onClick={toggleWatchlist}
                title={
                  watchlistOnly
                    ? "Exit watchlist"
                    : "View saved watchlist events"
                }
                aria-pressed={watchlistOnly}
                aria-label={
                  watchlistOnly ? "Close watchlist" : "Open watchlist"
                }
              >
                {watchlistOnly ? (
                  <BookmarkCheck className="h-4 w-4" />
                ) : (
                  <Bookmark className="h-4 w-4" />
                )}
                Watchlist
              </Button>

              <Button
                variant="outline"
                className={cn(
                  "h-10 gap-2 rounded-xl border-gray-200 bg-white font-medium text-gray-700",
                  filtersOpen && "border-gray-900 bg-gray-900 text-white hover:bg-gray-800 hover:text-white",
                )}
                onClick={() => setFiltersOpen((v) => !v)}
              >
                <SlidersHorizontal className="h-4 w-4" />
                Filters
                {activeFilterCount > 0 && (
                  <Badge
                    className={cn(
                      "ml-0.5 border",
                      filtersOpen
                        ? "border-white/30 bg-white/15 text-white"
                        : "border-indigo-200 bg-indigo-50 text-indigo-700",
                    )}
                  >
                    {activeFilterCount}
                  </Badge>
                )}
              </Button>
            </div>
          </div>

          {filtersOpen && (
            <DiscoverSidebarFilters
              region={region}
              regions={regionOptions}
              country={country}
              countries={countryOptions}
              industry={category}
              industries={industryOptions}
              sponsorship={sponsorship}
              sponsorships={sponsorshipOptions}
              minScore={minScore}
              budgetMax={budgetMax}
              dateFrom={dateFrom}
              dateTo={dateTo}
              activeCount={activeFilterCount}
              onChange={handleSidebarFilterChange}
              onClear={handleClearFilters}
            />
          )}

      {hiddenByFiltersCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-100 bg-amber-50/80 px-3 py-2 text-sm text-amber-950">
          <span>
            {hiddenByFiltersCount}{" "}
            {hiddenByFiltersCount === 1 ? "result is" : "results are"} hidden by
            your current filters.
          </span>
          <div className="flex flex-wrap gap-2">
            {region && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 rounded-lg border-amber-200 bg-white text-amber-950 hover:bg-amber-50"
                onClick={() => setParam("region", "")}
              >
                Show all regions
              </Button>
            )}
            {hasUrlFilters && (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-8 rounded-lg border-amber-200 bg-white text-amber-950 hover:bg-amber-50"
                onClick={handleClearFilters}
              >
                Clear filters
              </Button>
            )}
          </div>
        </div>
      )}

      <DiscoverFilterBadges
        category={category}
        country={country}
        sponsorship={sponsorship}
        region={region}
        minScore={minScore}
        budgetMax={budgetMax}
        dateFrom={dateFrom}
        dateTo={dateTo}
        onRemoveFilter={removeFilter}
        onClearAll={handleClearFilters}
      />

      {/* Loading / Empty */}
      {listLoading && (
        <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
          {Array.from({ length: 4 }).map((_, i) => (
            <div
              key={i}
              className="h-80 animate-pulse rounded-2xl border border-gray-200 bg-gray-50"
            />
          ))}
        </div>
      )}

      {!listLoading && sortedRows.length === 0 && (
        <div className="flex flex-col items-center justify-center gap-3 rounded-2xl border border-dashed border-gray-200 px-6 py-16 text-center">
          {inPromptSearchMode ? (
            <>
              <h3 className="text-lg font-semibold text-gray-900">
                No events matched your prompt
              </h3>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-gray-600">
                Try broader terms, a different region, or clear filters that may
                be hiding results.
              </p>
              <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
                <Button
                  variant="outline"
                  onClick={clearPromptSearch}
                  className="rounded-xl border-gray-200"
                >
                  Clear search
                </Button>
                {hasUrlFilters && (
                  <Button
                    variant="outline"
                    onClick={handleClearFilters}
                    className="rounded-xl border-gray-200"
                  >
                    Clear filters
                  </Button>
                )}
              </div>
            </>
          ) : watchlistOnly ? (
            <>
              <h3 className="text-lg font-semibold text-gray-900">
                No saved events in watchlist
              </h3>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-gray-600">
                Events you save while searching will appear here.
              </p>
            </>
          ) : (
            <>
              <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-indigo-50 text-indigo-600 shadow-sm">
                <Sparkles className="h-6 w-6" />
              </div>
              <h3 className="text-lg font-semibold text-gray-900">
                Search for events to discover
              </h3>
              <p className="mt-2 max-w-md text-sm leading-relaxed text-gray-600">
                Enter a search term, topic, or location in the search box above to discover matching curated and AI-recommended events.
              </p>
            </>
          )}
        </div>
      )}

      {/* Results grid */}
      {!listLoading && sortedRows.length > 0 && (
        <>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4 sm:gap-2.5">
            {[
              {
                label: "Events",
                value: sortedRows.length,
                icon: LayoutGrid,
                tone: "bg-violet-50/80 text-violet-600",
              },
              {
                label: "Countries",
                value: countryOptions.length,
                icon: MapPin,
                tone: "bg-sky-50/80 text-sky-600",
              },
              {
                label: "Industries",
                value: industryOptions.length,
                icon: Building2,
                tone: "bg-amber-50/80 text-amber-600",
              },
              {
                label: "Sponsorship",
                value: sponsorshipOptions.length,
                icon: Ticket,
                tone: "bg-emerald-50/80 text-emerald-600",
              },
            ].map((stat) => {
              const Icon = stat.icon;
              return (
                <div
                  key={stat.label}
                  className="flex items-center gap-2.5 rounded-lg border border-gray-200/80 bg-white px-3 py-2"
                >
                  <div
                    className={cn(
                      "inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md",
                      stat.tone,
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" />
                  </div>
                  <div className="min-w-0 leading-tight">
                    <div className="text-[10px] font-medium uppercase tracking-wide text-gray-400">
                      {stat.label}
                    </div>
                    <div className="text-base font-semibold tabular-nums text-gray-900">
                      {stat.value}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

        {aiSearching && (
          <div
            className="flex items-center gap-3 rounded-xl border border-indigo-100 bg-indigo-50/80 px-4 py-3 text-sm text-indigo-900"
            aria-live="polite"
          >
            <Loader2 className="h-4 w-4 shrink-0 animate-spin text-indigo-600" />
            <span>
              {curatedResultCount > 0
                ? `Showing ${curatedResultCount} curated · searching the web for more events…`
                : "Searching the web for events…"}
            </span>
          </div>
        )}

        <ul className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          {visibleRows.map((row) => {
            const curated = isDirectoryRow(row);
            const pl = row.payload || {};
            const title =
              row.event_name || row.name || pl.event_name || "Untitled";
            const converted = row.is_converted || row.status === "converted";
            const score = row.icp_fit_score;
            const validationStatus = validationStatusOf(row);
            const location = locationValue(row);
            const audienceLabel = humanizeFilterLabel(
              row.audience_segment ||
                pl.audience_segment ||
                pl["Audience Segment"] ||
                "",
            );
            const dateLabel =
              row.event_dates_raw ||
              pl.event_dates_raw ||
              [
                formatDateLong(row.start_date),
                row.end_date && row.end_date !== row.start_date
                  ? formatDateLong(row.end_date)
                  : null,
              ]
                .filter(Boolean)
                .join(" - ");
            const attendeesRaw =
              row.projected_attendees ||
              pl.projected_attendees ||
              pl["Projected Attendees"] ||
              row.confirmed_attendees ||
              pl.confirmed_attendees ||
              pl["Confirmed Attendees"] ||
              (pl.expected_attendance ? String(pl.expected_attendance) : "") ||
              "";
            const attendeesLabel = attendeesRaw
              ? /attendee/i.test(attendeesRaw)
                ? attendeesRaw
                : `${attendeesRaw} Attendees`
              : "";
            const prefillHref = curated
              ? `${workspacePath(workspaceId, "/create")}?directory_entry_id=${row.id}&participation=sponsored`
              : `${workspacePath(workspaceId, "/create")}?discovered_id=${row.id}&participation=sponsored`;
            return (
              <li
                key={`${row.source || "ai"}-${row.id}`}
                className="group relative flex flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-sm transition-all hover:-translate-y-0.5 hover:border-gray-300 hover:shadow-lg"
              >
                {/* Cover image */}
                <div className="relative">
                  <EventImage row={row} className="h-40" />
                  <button
                      type="button"
                      onClick={() => toggleSave(row)}
                      className={cn(
                        "absolute right-3 top-3 inline-flex h-9 w-9 items-center justify-center rounded-full border shadow-sm backdrop-blur transition-colors",
                        row.is_saved
                          ? "border-amber-200 bg-amber-50/90 text-amber-600 hover:bg-amber-100"
                          : "border-white/30 bg-white/80 text-gray-700 hover:bg-white",
                      )}
                      aria-label={
                        row.is_saved
                          ? "Remove from watchlist"
                          : "Save to watchlist"
                      }
                      title={
                        row.is_saved
                          ? "Remove from watchlist"
                          : "Save to watchlist"
                      }
                    >
                      {row.is_saved ? (
                        <BookmarkCheck className="h-4 w-4" />
                      ) : (
                        <Bookmark className="h-4 w-4" />
                      )}
                    </button>
                  {curated ? (
                    <div className="absolute left-3 top-3">
                      <Badge className="border border-violet-200 bg-violet-50 font-semibold text-violet-700 shadow-sm">
                        Curated
                      </Badge>
                    </div>
                  ) : (
                    <div className="absolute left-3 top-3 flex flex-wrap gap-1.5">
                      <ValidationBadge status={validationStatus} />
                      {score != null ? (
                        <Badge
                          className={cn(
                            "border font-semibold shadow-sm",
                            scoreToneClass(score),
                          )}
                        >
                          ICP {score}
                        </Badge>
                      ) : null}
                    </div>
                  )}
                  {converted && (
                    <div className="absolute bottom-3 left-3">
                      <Badge className="border border-emerald-200 bg-emerald-50/90 text-emerald-800 backdrop-blur">
                        Converted
                      </Badge>
                    </div>
                  )}
                </div>

                {/* Content — directory list card layout with icons */}
                <div className="flex flex-1 flex-col gap-3.5 p-5">
                  <div className="space-y-3">
                    <h2 className="line-clamp-2 text-base font-semibold leading-snug text-gray-900">
                      {title}
                    </h2>

                    {audienceLabel && (
                      <div>
                        <Badge
                          variant="secondary"
                          className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 px-2.5 py-0.5 text-xs font-medium text-gray-700"
                        >
                          <Users2 className="h-3 w-3 text-gray-500" />
                          {audienceLabel}
                        </Badge>
                      </div>
                    )}

                    <div className="space-y-2 text-sm text-gray-600">
                      {location && (
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-sky-50 text-sky-600">
                            <MapPin className="h-3.5 w-3.5" />
                          </span>
                          <span className="line-clamp-1 pt-0.5">
                            {humanizeFilterLabel(location)}
                          </span>
                        </div>
                      )}
                      {dateLabel && dateLabel !== "—" && (
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-violet-50 text-violet-600">
                            <CalendarDays className="h-3.5 w-3.5" />
                          </span>
                          <span className="pt-0.5">{dateLabel}</span>
                        </div>
                      )}
                      {attendeesLabel && (
                        <div className="flex items-start gap-2">
                          <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-emerald-50 text-emerald-600">
                            <Users2 className="h-3.5 w-3.5" />
                          </span>
                          <span className="pt-0.5">{attendeesLabel}</span>
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-gray-100 pt-3">
                    <Button
                      size="sm"
                      variant="outline"
                      className="h-9 gap-1.5 rounded-lg border-gray-200"
                      onClick={() => setDetailRow(row)}
                    >
                      Details
                    </Button>
                    {converted && row.converted_event_id ? (
                      <Link
                        href={workspacePath(
                          workspaceId,
                          `/${row.converted_event_id}`,
                        )}
                        className="inline-flex"
                      >
                        <Button
                          size="sm"
                          variant="outline"
                          className="h-9 gap-1.5 rounded-lg border-gray-200"
                        >
                          View event
                        </Button>
                      </Link>
                    ) : (
                      <>
                        <Link href={prefillHref} className="inline-flex">
                          <Button
                            size="sm"
                            variant="outline"
                            type="button"
                            className="h-9 gap-1.5 rounded-lg border-gray-200"
                          >
                            Prefill
                          </Button>
                        </Link>
                        {curated ? (
                          <Link
                            href={prefillHref}
                            className="ml-auto inline-flex"
                          >
                            <Button
                              size="sm"
                              className="h-9 gap-1.5 rounded-lg bg-primary font-semibold text-primary-foreground hover:bg-primary/90"
                            >
                              Create Event
                            </Button>
                          </Link>
                        ) : (
                          <Button
                            size="sm"
                            disabled={creatingId === row.id || !canRefresh}
                            title={
                              !canRefresh
                                ? "Only admins and event managers can create workspace events from suggestions"
                                : undefined
                            }
                            onClick={() => quickCreate(row.id)}
                            className="ml-auto h-9 gap-1.5 rounded-lg bg-primary font-semibold text-primary-foreground hover:bg-primary/90"
                          >
                            {creatingId === row.id
                              ? "Creating…"
                              : "Create Event"}
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ul>

        {hasMoreEvents && (
          <div
            ref={loadMoreRef}
            className="flex flex-col items-center justify-center gap-2 py-8"
            aria-live="polite"
          >
            <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
            <p className="text-sm text-gray-500">
              Loading more events…
              <span className="ml-1 tabular-nums text-gray-400">
                {visibleRows.length}/{sortedRows.length}
              </span>
            </p>
          </div>
        )}

        {!hasMoreEvents && sortedRows.length > DISCOVER_PAGE_SIZE && (
          <p className="py-6 text-center text-sm text-gray-400">
            All {sortedRows.length.toLocaleString()} events loaded
          </p>
        )}
        </>
      )}

      </div>

      {/* Detail dialog — full webpage style */}
      <DetailDialog
        row={detailRow}
        onClose={() => setDetailRow(null)}
        toggleSave={toggleSave}
        reviewAiRow={reviewAiRow}
        reviewingId={reviewingId}
        quickCreate={quickCreate}
        creatingId={creatingId}
        canRefresh={canRefresh}
        workspaceId={workspaceId}
        createHref={createHref}
      />
      </div>
    </>
  );
}

function DetailDialog({
  row,
  onClose,
  toggleSave,
  reviewAiRow,
  reviewingId,
  quickCreate,
  creatingId,
  canRefresh,
  workspaceId,
  createHref,
}) {
  const curated = isDirectoryRow(row);
  const p = row?.payload || {};
  const leads = p.lead_forecast || {};
  const est = p.estimated_budget || {};
  const venue = p.venue || {};
  const contact = p.contact || {};

  const converted = row?.is_converted || row?.status === "converted";
  const title = p.event_name || row?.event_name || row?.name || "Event";
  const industry = humanizeFilterLabel(
    row?.industry || p.category || row?.category || p["Event Industry"] || "",
  );
  const location = [
    row?.city || venue.city || row?.location,
    venue.state,
    row?.country || venue.country,
  ]
    .filter(Boolean)
    .join(", ");
  const dateLabel =
    pickField(row, "event_dates_raw", "Event Dates") ||
    [
      formatDateLong(row?.start_date),
      row?.end_date && row?.end_date !== row?.start_date
        ? formatDateLong(row?.end_date)
        : null,
    ]
      .filter(Boolean)
      .join(" - ");
  const audienceLabel = humanizeFilterLabel(
    row?.audience_segment ||
      p.audience_segment ||
      p["Audience Segment"] ||
      "",
  );
  const formatLabel = humanizeFilterLabel(row?.format || p.format || "");

  const eventDescription = stripHtml(
    pickField(row, "event_description", "Event Description"),
  );
  const shortDescription =
    row?.short_description ||
    p.short_description ||
    p["Short Description"] ||
    p.icp_fit_reason ||
    row?.icp_fit_reason ||
    "";
  const speakerDetail = pickField(row, "speaker_detail", "Speaker Detail");
  const speakerCount = pickField(row, "speaker_count", "Speaker Count");
  const whoAttend = pickField(row, "who_should_attend", "Who should attend");
  const whoNotAttend = pickField(
    row,
    "who_should_not_attend",
    "Who should not attend",
  );
  const sponsorshipTiersRaw = pickField(
    row,
    "sponsorship_tiers",
    "Sponsorship Tiers",
  );
  const exhibitorsRaw = pickField(row, "exhibitors", "Exhibitors");
  const sponsorshipPackUrl = pickField(
    row,
    "sponsorship_pack_url",
    "Sponsorship Pack URL",
  );
  const exhibitorTiers = parseSponsorshipTiers(exhibitorsRaw);
  const sponsorshipSummary = parseSponsorshipTiers(sponsorshipTiersRaw);
  const hasExhibitorSection = exhibitorTiers.some(
    (t) => t.value && t.value.toUpperCase() !== "NA",
  );
  const hasSponsorshipSection =
    sponsorshipSummary.some((t) => t.value) || !!sponsorshipPackUrl;

  const confirmedAttendees = pickField(
    row,
    "confirmed_attendees",
    "Confirmed Attendees",
  );
  const projectedAttendees = pickField(
    row,
    "projected_attendees",
    "Projected Attendees",
  );
  const ticketPrice = pickField(
    row,
    "ticket_price_entry",
    "Ticket Price / Entry",
  );
  const ticketDetail = pickField(
    row,
    "ticket_price_detail",
    "Ticket Price Detail",
  );

  const insightCards = demographicCardsFromRow(row);

  const heroStats = [
    confirmedAttendees && {
      value: confirmedAttendees,
      label: "Attendees",
      sub: "Confirmed",
      icon: Users2,
    },
    projectedAttendees && {
      value: projectedAttendees,
      label: "Projected",
      sub: "Based on growth trend",
      icon: LayoutGrid,
    },
    (speakerCount || speakerDetail) && {
      value: speakerCount || speakerDetail,
      label: "Speakers",
      sub: speakerCount && speakerDetail ? speakerDetail : "Featured",
      icon: Trophy,
    },
    audienceLabel && {
      value: audienceLabel,
      label: "Audience",
      sub: formatLabel || "Segment",
      icon: Users2,
    },
    (ticketPrice || ticketDetail) && {
      value: ticketPrice || ticketDetail,
      label: "Ticket",
      sub: ticketPrice && ticketDetail ? ticketDetail : "Entry",
      icon: Ticket,
    },
    pickField(row, "exhibitor_count", "Exhibitor Count") && {
      value: pickField(row, "exhibitor_count", "Exhibitor Count"),
      label: "Exhibitors",
      sub: "Brands",
      icon: Building2,
    },
  ].filter(Boolean);

  const websiteUrl = row?.event_url || p.event_url;
  const ticketUrl =
    row?.ticket_url || p.registration_url || p.ticket_url || sponsorshipPackUrl;
  const heroImage = imageFromPayload(row);

  const hasLeadForecast =
    leads.estimated_icp_leads != null ||
    leads.estimated_demos != null ||
    leads.estimated_total_leads != null;
  const hasBudget =
    est.total_estimated != null ||
    est.booth_cost != null ||
    est.visitor_passes != null;

  return (
    <Dialog open={!!row} onOpenChange={(open) => !open && onClose()}>
      <DialogContent
        className={cn(
          "flex w-[calc(100vw-1.5rem)] max-w-7xl flex-col gap-0 overflow-hidden p-0",
          "h-[calc(100dvh-1.5rem)] max-h-[calc(100dvh-1.5rem)]",
          "rounded-2xl border border-gray-200 bg-white shadow-2xl",
          "sm:w-[calc(100vw-2rem)] sm:h-[calc(100dvh-2rem)] sm:max-h-[calc(100dvh-2rem)]",
          "md:w-[calc(100vw-2.5rem)] md:h-[calc(100dvh-2.5rem)] md:max-h-[calc(100dvh-2.5rem)]",
          "lg:w-[calc(100vw-3rem)] lg:max-w-[1400px]",
        )}
      >
        <DialogHeader className="sr-only">
          <DialogTitle>{title}</DialogTitle>
          <DialogDescription>
            {industry || location || "Event details"}
          </DialogDescription>
        </DialogHeader>

        {/* Scrollable page body */}
        <div className="min-h-0 flex-1 overflow-y-auto">
          {/* Hero — Webflow section_event_directory_hero (image + copy) */}
          <section
            className="relative isolate overflow-hidden border-b border-gray-100"
            style={{ backgroundColor: "#f4f4f2" }}
          >
            <div className="mx-auto grid w-full max-w-none grid-cols-1 lg:min-h-[300px] lg:grid-cols-2">
              {/* Copy */}
              <div className="relative z-10 flex flex-col justify-center gap-5 px-6 py-10 pr-12 sm:px-8 sm:py-12 lg:px-10 lg:py-14">
                <div className="flex flex-wrap items-center gap-2">
                  {curated && (
                    <Badge className="border border-violet-200 bg-violet-50 font-semibold text-violet-700">
                      Curated
                    </Badge>
                  )}
                  {!curated && (
                    <ValidationBadge status={validationStatusOf(row)} />
                  )}
                  {!curated && row?.icp_fit_score != null && (
                    <Badge
                      className={cn(
                        "border font-semibold",
                        scoreToneClass(row.icp_fit_score),
                      )}
                    >
                      ICP {row.icp_fit_score}
                    </Badge>
                  )}
                  {industry && (
                    <Badge className="rounded-full border border-gray-200 bg-white px-3 py-1 text-xs font-medium text-gray-700">
                      {industry}
                    </Badge>
                  )}
                  {formatLabel && (
                    <Badge className="rounded-full border border-gray-200 bg-white px-3 py-1 text-xs font-medium text-gray-700">
                      {formatLabel}
                    </Badge>
                  )}
                  {converted && (
                    <Badge className="border border-emerald-200 bg-emerald-50 text-emerald-800">
                      Converted
                    </Badge>
                  )}
                </div>

                <h1 className="text-3xl font-semibold tracking-tight text-gray-900 sm:text-4xl lg:text-[2.75rem] lg:leading-[1.1]">
                  {title}
                </h1>

                <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-sm text-gray-600 sm:text-base">
                  {location && (
                    <span className="inline-flex items-center gap-1.5">
                      <MapPin className="h-4 w-4 text-gray-400" />
                      {location}
                    </span>
                  )}
                  {dateLabel && dateLabel !== "—" && (
                    <span className="inline-flex items-center gap-1.5">
                      <CalendarDays className="h-4 w-4 text-gray-400" />
                      {dateLabel}
                    </span>
                  )}
                  {audienceLabel && (
                    <span className="inline-flex items-center gap-1.5">
                      <Users2 className="h-4 w-4 text-gray-400" />
                      {audienceLabel}
                    </span>
                  )}
                </div>

                {shortDescription && (
                  <p className="max-w-xl text-sm leading-relaxed text-gray-600 sm:text-base">
                    {String(shortDescription).slice(0, 220)}
                    {String(shortDescription).length > 220 ? "…" : ""}
                  </p>
                )}

                <div className="flex flex-wrap items-center gap-3 pt-1">
                  {ticketUrl && (
                    <a href={ticketUrl} target="_blank" rel="noreferrer">
                      <Button
                        size="lg"
                        className="h-11 rounded-xl bg-gray-900 px-5 font-semibold text-white hover:bg-gray-800"
                      >
                        Book ticket
                        <ArrowUpRight className="ml-1.5 h-4 w-4" />
                      </Button>
                    </a>
                  )}
                  {websiteUrl && websiteUrl !== ticketUrl && (
                    <a href={websiteUrl} target="_blank" rel="noreferrer">
                      <Button
                        size="lg"
                        variant="outline"
                        className="h-11 rounded-xl border-gray-300 bg-white px-5"
                      >
                        Website
                        <ExternalLink className="ml-1.5 h-4 w-4" />
                      </Button>
                    </a>
                  )}
                </div>
              </div>

              {/* Hero image — large panel like Webflow */}
              <div className="relative min-h-[220px] bg-gray-200 sm:min-h-[260px] lg:min-h-full">
                {heroImage ? (
                  // eslint-disable-next-line @next/next/no-img-element
                  <img
                    src={heroImage}
                    alt=""
                    className="absolute inset-0 h-full w-full object-cover object-center"
                    onError={(e) => {
                      e.currentTarget.style.display = "none";
                    }}
                  />
                ) : (
                  <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-gray-200 to-gray-300">
                    <CalendarDays className="h-12 w-12 text-gray-400" />
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* Stat tiles — Webflow card strip */}
          {heroStats.length > 0 && (
            <section className="border-b border-gray-100 bg-white">
              <div className="mx-auto grid w-full max-w-none grid-cols-2 gap-3 px-6 py-6 sm:grid-cols-3 sm:px-8 lg:grid-cols-6 lg:px-10">
                {heroStats.map((stat) => {
                  const Icon = stat.icon;
                  return (
                    <div
                      key={`${stat.label}-${stat.value}`}
                      className="rounded-2xl border border-gray-200 bg-gray-50/60 p-4"
                    >
                      <div className="mb-3 inline-flex h-8 w-8 items-center justify-center rounded-lg bg-white text-gray-600 shadow-sm">
                        <Icon className="h-4 w-4" />
                      </div>
                      <div className="text-lg font-semibold leading-tight text-gray-900 sm:text-xl">
                        {stat.value}
                      </div>
                      <div className="mt-1 text-xs font-semibold uppercase tracking-wide text-gray-500">
                        {stat.label}
                      </div>
                      {stat.sub && (
                        <div className="mt-0.5 line-clamp-2 text-[11px] text-gray-400">
                          {stat.sub}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* Attendee Demographics — match Webflow founder-div / graph-grid tone */}
          {insightCards.length > 0 && (
            <section
              className="border-b border-[#ebebea]"
              style={{ backgroundColor: "#f7f7f5" }}
            >
              <div className="mx-auto w-full max-w-none px-6 py-12 sm:px-8 lg:px-10 lg:py-14">
                <h2
                  className="text-[1.75rem] font-semibold tracking-[-0.02em] sm:text-[2rem]"
                  style={{ color: "#1a1a1a" }}
                >
                  Attendee Demographics
                </h2>

                <div className="graph-grid mt-8 grid grid-cols-1 gap-5 md:grid-cols-2 xl:grid-cols-3 xl:gap-6">
                  {insightCards.map((card, i) => (
                    <div
                      key={i}
                      className="founder-div flex flex-col rounded-[1.25rem] border bg-white p-6 sm:p-7"
                      style={{
                        borderColor: "#e8e8e6",
                        boxShadow: "0 1px 2px rgba(26, 26, 26, 0.04)",
                      }}
                    >
                      {card.heading && (
                        <h3
                          className="text-[1.05rem] font-semibold tracking-[-0.01em]"
                          style={{ color: "#1a1a1a" }}
                        >
                          {card.heading}
                        </h3>
                      )}

                      {card.breakdown.length > 0 ? (
                        <ul className="mt-6 flex flex-1 flex-col gap-5">
                          {card.breakdown.map((rowItem, rowIdx) => {
                            const colors =
                              DEMOGRAPHIC_BAR_COLORS[
                                rowIdx % DEMOGRAPHIC_BAR_COLORS.length
                              ];
                            return (
                              <li key={`${rowItem.label}-${rowItem.percent}`}>
                                <div className="mb-2 flex items-center justify-between gap-3">
                                  <span
                                    className="min-w-0 text-[0.9375rem] leading-snug"
                                    style={{ color: "#1a1a1a" }}
                                  >
                                    {rowItem.label}
                                  </span>
                                  <span
                                    className="shrink-0 text-[0.9375rem] font-semibold tabular-nums"
                                    style={{ color: "#1a1a1a" }}
                                  >
                                    {rowItem.percent}%
                                  </span>
                                </div>
                                <div
                                  className="w-full overflow-hidden"
                                  style={{
                                    height: 6,
                                    backgroundColor: colors.track,
                                    borderRadius: 99,
                                  }}
                                >
                                  <div
                                    className="chart-bar-fill h-full transition-[width] duration-700"
                                    data-width={rowItem.percent}
                                    style={{
                                      width: `${Math.max(rowItem.percent, 0)}%`,
                                      background: colors.fill,
                                      borderRadius: 99,
                                      transitionTimingFunction:
                                        "cubic-bezier(0.4, 0, 0.2, 1)",
                                    }}
                                  />
                                </div>
                              </li>
                            );
                          })}
                        </ul>
                      ) : card.statsText ? (
                        <p
                          className="mt-5 text-sm leading-relaxed whitespace-pre-wrap"
                          style={{ color: "#52525b" }}
                        >
                          {card.statsText}
                        </p>
                      ) : null}

                      {card.footer && (
                        <p
                          className="mt-auto pt-6 text-[0.8125rem] leading-relaxed"
                          style={{ color: "#8a8a86" }}
                        >
                          {card.footer}
                        </p>
                      )}
                    </div>
                  ))}
                </div>
              </div>
            </section>
          )}

          {/* Main content */}
          <div className="mx-auto grid w-full max-w-none grid-cols-1 gap-10 px-6 py-10 sm:px-8 lg:grid-cols-3 lg:gap-12 lg:px-10 lg:py-12">
            <div className="space-y-10 lg:col-span-2">
              {eventDescription && (
                <section className="space-y-3">
                  <h2 className="text-lg font-semibold text-gray-900">
                    About this event
                  </h2>
                  <p className="text-sm leading-relaxed text-gray-700 whitespace-pre-wrap sm:text-base">
                    {eventDescription}
                  </p>
                </section>
              )}

              {(whoAttend || whoNotAttend) && (
                <section className="space-y-4">
                  <h2 className="text-lg font-semibold text-gray-900">
                    Who should attend
                  </h2>
                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    {whoAttend && (
                      <div className="rounded-2xl border border-emerald-100 bg-emerald-50/40 p-5">
                        <div className="text-xs font-semibold uppercase tracking-wide text-emerald-700">
                          Best fit
                        </div>
                        <p className="mt-2 text-sm leading-relaxed text-gray-700">
                          {whoAttend}
                        </p>
                      </div>
                    )}
                    {whoNotAttend && (
                      <div className="rounded-2xl border border-amber-100 bg-amber-50/40 p-5">
                        <div className="text-xs font-semibold uppercase tracking-wide text-amber-700">
                          Not a fit
                        </div>
                        <p className="mt-2 text-sm leading-relaxed text-gray-700">
                          {whoNotAttend}
                        </p>
                      </div>
                    )}
                  </div>
                </section>
              )}

              {(speakerDetail || speakerCount) && (
                <section className="space-y-3">
                  <h2 className="text-lg font-semibold text-gray-900">
                    Speakers
                  </h2>
                  {speakerCount && (
                    <div className="text-sm font-medium text-gray-900">
                      {speakerCount}
                    </div>
                  )}
                  {speakerDetail && (
                    <p className="text-sm leading-relaxed text-gray-700">
                      {speakerDetail}
                    </p>
                  )}
                </section>
              )}

              {(hasExhibitorSection || hasSponsorshipSection) && (
                <section className="space-y-5">
                  {hasExhibitorSection && (
                    <div className="exhibitor-main-wrapper rounded-2xl border border-gray-200 bg-white p-5 sm:p-6">
                      <h2 className="text-lg font-semibold text-gray-900">
                        Exhibitors
                      </h2>
                      <dl className="mt-4 space-y-3">
                        {exhibitorTiers.map((tier) => (
                          <div
                            key={tier.label}
                            className="flex items-start justify-between gap-4 border-b border-gray-100 pb-3 last:border-0 last:pb-0"
                          >
                            <dt className="shrink-0">
                              <TierLabel label={tier.label} />
                            </dt>
                            <dd className="min-w-0 text-right text-sm text-gray-600">
                              {tier.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                    </div>
                  )}

                  {hasSponsorshipSection && (
                    <div className="exhibitor-right-main-wrapper rounded-2xl border border-gray-200 bg-white p-5 sm:p-6">
                      <h2 className="text-lg font-semibold text-gray-900">
                        Sponsorship summary
                      </h2>
                      <dl className="mt-4 space-y-3">
                        {sponsorshipSummary.map((tier) => (
                          <div
                            key={tier.label}
                            className="flex items-start justify-between gap-4 border-b border-gray-100 pb-3 last:border-0 last:pb-0"
                          >
                            <dt className="shrink-0">
                              <TierLabel label={tier.label} />
                            </dt>
                            <dd className="min-w-0 text-right text-sm text-gray-600">
                              {tier.value}
                            </dd>
                          </div>
                        ))}
                      </dl>
                      {sponsorshipPackUrl && (
                        <a
                          href={sponsorshipPackUrl}
                          target="_blank"
                          rel="noreferrer"
                          className="mt-5 inline-flex"
                        >
                          <Button
                            size="sm"
                            className="h-10 rounded-xl bg-gray-900 px-4 font-semibold text-white hover:bg-gray-800"
                          >
                            Request sponsorship pack
                            <ArrowUpRight className="ml-1.5 h-4 w-4" />
                          </Button>
                        </a>
                      )}
                    </div>
                  )}
                </section>
              )}

              {(p.booth_pricing || []).length > 0 && (
                <section className="space-y-4">
                  <h2 className="text-lg font-semibold text-gray-900">
                    Booth pricing
                  </h2>
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    {(p.booth_pricing || []).slice(0, 8).map((b, i) => (
                      <div
                        key={i}
                        className="rounded-2xl border border-gray-200 bg-white p-4 shadow-sm"
                      >
                        <div className="font-semibold text-gray-900">
                          {b.tier || `Tier ${i + 1}`}
                        </div>
                        {b.includes && (
                          <div className="mt-1 text-xs text-gray-500">
                            {b.includes}
                          </div>
                        )}
                        <div className="mt-3 text-lg font-bold text-gray-900">
                          {b.price_usd != null
                            ? formatCurrency(b.price_usd) || `$${b.price_usd}`
                            : "—"}
                        </div>
                      </div>
                    ))}
                  </div>
                </section>
              )}

              {p.notes && (
                <section className="space-y-3">
                  <h2 className="text-lg font-semibold text-gray-900">Notes</h2>
                  <p className="text-sm leading-relaxed text-gray-700">
                    {p.notes}
                  </p>
                </section>
              )}
            </div>

            {/* Sticky-ish sidebar */}
            <aside className="space-y-4 lg:col-span-1">
              <div className="rounded-2xl border border-gray-200 bg-white p-6 shadow-sm sm:p-7 lg:sticky lg:top-8">
                <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                  Key info
                </div>
                <dl className="mt-5 space-y-3.5 text-sm">
                  {dateLabel && <InfoRow label="Dates" value={dateLabel} />}
                  {location && <InfoRow label="Location" value={location} />}
                  {industry && <InfoRow label="Industry" value={industry} />}
                  {formatLabel && (
                    <InfoRow label="Format" value={formatLabel} />
                  )}
                  {audienceLabel && (
                    <InfoRow label="Audience" value={audienceLabel} />
                  )}
                  {row?.price_bracket && (
                    <InfoRow
                      label="Price bracket"
                      value={humanizeFilterLabel(row.price_bracket)}
                    />
                  )}
                  {row?.organiser_name && (
                    <InfoRow label="Organiser" value={row.organiser_name} />
                  )}
                  {pickField(row, "registration_status", "Registration Status") && (
                    <InfoRow
                      label="Registration"
                      value={pickField(
                        row,
                        "registration_status",
                        "Registration Status",
                      )}
                    />
                  )}
                  {pickField(row, "sponsor_price_from", "Sponsor Price From") && (
                    <InfoRow
                      label="Sponsor from"
                      value={pickField(
                        row,
                        "sponsor_price_from",
                        "Sponsor Price From",
                      )}
                    />
                  )}
                  {pickField(row, "sponsor_price_to", "Sponsor Price To") && (
                    <InfoRow
                      label="Sponsor to"
                      value={pickField(
                        row,
                        "sponsor_price_to",
                        "Sponsor Price To",
                      )}
                    />
                  )}
                </dl>

                {hasLeadForecast && (
                  <div className="mt-5 border-t border-gray-100 pt-4">
                    <div className="text-xs font-semibold uppercase tracking-wide text-indigo-700">
                      Lead forecast
                    </div>
                    <div className="mt-3 grid grid-cols-2 gap-2">
                      <Stat
                        label="ICP leads"
                        value={`~${leads.estimated_icp_leads ?? "—"}`}
                      />
                      <Stat
                        label="Demos"
                        value={`~${leads.estimated_demos ?? "—"}`}
                      />
                    </div>
                  </div>
                )}

                {hasBudget && (
                  <div className="mt-5 border-t border-gray-100 pt-4">
                    <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Estimated budget
                    </div>
                    <div className="mt-2 text-2xl font-bold text-gray-900">
                      {formatCurrency(est.total_estimated, est.currency) || "—"}
                    </div>
                  </div>
                )}

                {(contact.sponsorship_email ||
                  contact.general_support ||
                  contact.phone) && (
                  <div className="mt-5 space-y-2 border-t border-gray-100 pt-4 text-sm">
                    <div className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Contact
                    </div>
                    {contact.sponsorship_email && (
                      <a
                        href={`mailto:${contact.sponsorship_email}`}
                        className="flex items-center gap-2 text-primary hover:underline"
                      >
                        <Mail className="h-3.5 w-3.5" />
                        {contact.sponsorship_email}
                      </a>
                    )}
                    {contact.phone && (
                      <a
                        href={`tel:${contact.phone}`}
                        className="flex items-center gap-2 text-gray-700"
                      >
                        <Phone className="h-3.5 w-3.5" />
                        {contact.phone}
                      </a>
                    )}
                  </div>
                )}
              </div>
            </aside>
          </div>
        </div>

        {/* Sticky action bar */}
        <div className="shrink-0 border-t border-gray-200 bg-white/95 px-6 py-3.5 backdrop-blur sm:px-8 lg:px-10">
          <div className="mx-auto flex w-full max-w-none flex-wrap items-center justify-between gap-3">
            <div className="min-w-0">
              <div className="truncate text-sm font-semibold text-gray-900">
                {title}
              </div>
              {(location || dateLabel) && (
                <div className="truncate text-xs text-gray-500">
                  {[location, dateLabel].filter(Boolean).join(" · ")}
                </div>
              )}
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {!curated && !converted && (
                <Button
                  size="sm"
                  type="button"
                  variant="outline"
                  disabled={String(reviewingId) === String(row?.id)}
                  onClick={() => reviewAiRow?.(row, "dismiss")}
                  className="h-10 gap-1.5 rounded-lg border-gray-200 px-4 text-gray-700"
                >
                  <Ban className="h-4 w-4" />
                  Dismiss
                </Button>
              )}
              <Button
                  size="sm"
                  variant="outline"
                  onClick={() => row && toggleSave(row)}
                  className="h-10 gap-1.5 rounded-lg border-gray-200 px-4"
                >
                  {row?.is_saved ? (
                    <>
                      <BookmarkCheck className="h-4 w-4" /> Saved
                    </>
                  ) : (
                    <>
                      <Bookmark className="h-4 w-4" /> Save
                    </>
                  )}
                </Button>
              {row?.is_converted && row?.converted_event_id ? (
                <Link
                  href={workspacePath(workspaceId, `/${row.converted_event_id}`)}
                >
                  <Button
                    size="sm"
                    variant="outline"
                    className="h-10 gap-1.5 rounded-lg border-gray-200 px-4"
                  >
                    View event
                  </Button>
                </Link>
              ) : (
                <>
                  <Link href={createHref}>
                    <Button
                      size="sm"
                      variant="outline"
                      type="button"
                      className="h-10 gap-1.5 rounded-lg border-gray-200 px-4"
                    >
                      <FilePlus2 className="h-4 w-4" /> Prefill
                    </Button>
                  </Link>
                  {curated ? (
                    <Link href={createHref}>
                      <Button
                        size="sm"
                        className="h-10 gap-1.5 rounded-lg bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90"
                      >
                        <Sparkles className="h-4 w-4" />
                        Create event
                      </Button>
                    </Link>
                  ) : (
                    <Button
                      size="sm"
                      disabled={creatingId === row?.id || !canRefresh}
                      onClick={() => row && quickCreate(row.id)}
                      className="h-10 gap-1.5 rounded-lg bg-primary px-4 font-semibold text-primary-foreground hover:bg-primary/90"
                    >
                      <Sparkles className="h-4 w-4" />
                      {creatingId === row?.id ? "Creating…" : "Create draft"}
                    </Button>
                  )}
                </>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}

function InfoRow({ label, value, compact = false }) {
  return (
    <div className="flex items-start justify-between gap-3">
      <dt
        className={cn(
          "shrink-0 text-gray-500",
          compact ? "text-xs" : "text-xs",
        )}
      >
        {label}
      </dt>
      <dd
        className={cn(
          "min-w-0 text-right text-gray-900",
          compact ? "text-xs" : "text-sm",
        )}
      >
        {value}
      </dd>
    </div>
  );
}

const TIER_STYLES = {
  bronze: {
    icon: Medal,
    color: "#b45309",
    bg: "bg-amber-50",
    ring: "ring-amber-200/80",
  },
  silver: {
    icon: Medal,
    color: "#64748b",
    bg: "bg-slate-100",
    ring: "ring-slate-300/80",
  },
  gold: {
    icon: Medal,
    color: "#ca8a04",
    bg: "bg-yellow-50",
    ring: "ring-yellow-300/80",
  },
  platinum: {
    icon: Medal,
    color: "#475569",
    bg: "bg-slate-50",
    ring: "ring-slate-200",
  },
  diamond: {
    icon: Gem,
    color: "#0ea5e9",
    bg: "bg-sky-50",
    ring: "ring-sky-200/80",
  },
};

function tierStyleFor(label) {
  const key = String(label || "")
    .toLowerCase()
    .replace(/[^a-z]/g, "");
  return TIER_STYLES[key] || null;
}

function TierLabel({ label }) {
  const style = tierStyleFor(label);
  if (!style) {
    return <span className="text-sm font-semibold text-gray-900">{label}</span>;
  }
  const Icon = style.icon;
  return (
    <span className="inline-flex items-center gap-2 text-sm font-semibold text-gray-900">
      <span
        className={cn(
          "inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full ring-1",
          style.bg,
          style.ring,
        )}
        aria-hidden
      >
        <Icon className="h-3.5 w-3.5" style={{ color: style.color }} />
      </span>
      {label}
    </span>
  );
}

function Stat({ label, value }) {
  return (
    <div className="rounded-xl border border-indigo-100 bg-white p-3">
      <div className="text-[10px] font-semibold uppercase tracking-wide text-indigo-600">
        {label}
      </div>
      <div className="mt-1 text-xl font-bold text-gray-900">{value}</div>
    </div>
  );
}

EventsDiscoverPage.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
