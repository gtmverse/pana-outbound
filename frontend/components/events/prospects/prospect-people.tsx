import { useEffect, useMemo, useRef, useState } from "react";
import {
  Columns3,
  ExternalLink,
  Loader2,
  MapPin,
  Search,
  SlidersHorizontal,
  Sparkles,
  UserPlus,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import {
  compareRelevance,
  evidenceTierOf,
  fitBandOf,
  seniorityOf,
  statusGroupOf,
  type ProspectContact,
} from "@/lib/eventProspects";
import {
  ContactCell,
  EVIDENCE_TIER_LABELS,
  EvidenceCell,
  FitBar,
  ProspectAvatar,
  RailCheck,
  RailGroup,
  relativeDay,
} from "./prospect-ui";

export type PeopleStatus = "all" | "new" | "revealed" | "lead";
export type PeopleSort =
  | "relevance"
  | "fit"
  | "likelihood"
  | "recent"
  | "name"
  | "company";

export type PeopleFilters = {
  status: PeopleStatus;
  tier: string[];
  fit: string[];
  source: string[];
  seniority: string[];
  company: string | null;
  q: string;
  sort: PeopleSort;
};

export const EMPTY_PEOPLE_FILTERS: PeopleFilters = {
  status: "all",
  tier: [],
  fit: [],
  source: [],
  seniority: [],
  company: null,
  q: "",
  sort: "relevance",
};

const PAGE_SIZE = 50;

const STATUS_TABS: { value: PeopleStatus; label: string }[] = [
  { value: "all", label: "All" },
  { value: "new", label: "Not revealed" },
  { value: "revealed", label: "Revealed" },
  { value: "lead", label: "In leads" },
];

const FIT_OPTIONS = [
  { value: "strong", label: "Strong (70+)" },
  { value: "partial", label: "Partial (40–69)" },
  { value: "weak", label: "Weak (under 40)" },
  { value: "unscored", label: "Not scored" },
];

const SOURCE_OPTIONS = [
  { value: "signal", label: "Social posts" },
  { value: "speaker", label: "Speaker list" },
  { value: "attendee", label: "Attendee list" },
  { value: "nearby", label: "Nearby ICP search" },
];

const SENIORITY_OPTIONS = [
  { value: "executive", label: "VP & C-suite" },
  { value: "director", label: "Director & head" },
  { value: "manager", label: "Manager & lead" },
  { value: "other", label: "Other roles" },
];

const SOURCE_LABEL: Record<ProspectContact["source"], string> = {
  signal: "Social posts",
  speaker: "Speaker list",
  attendee: "Attendee list",
  nearby: "Nearby ICP search",
};

const platformName = (p?: string) =>
  p === "twitter" ? "X" : p === "linkedin" ? "LinkedIn" : "";
const lastSeenOf = (c: ProspectContact) => c.signalDate || c.foundAt || "";
const Empty = ({ children = "—" }: { children?: React.ReactNode }) => (
  <span className="text-xs text-gray-400">{children}</span>
);

function LikelihoodCell({ c }: { c: ProspectContact }) {
  if (c.likelihood != null) {
    const v = c.likelihood;
    const tone =
      v >= 70
        ? "text-emerald-700 dark:text-emerald-400"
        : v >= 40
          ? "text-amber-700 dark:text-amber-400"
          : "text-gray-500";
    return (
      <div className="leading-tight">
        <p className={cn("text-sm font-semibold tabular-nums", tone)}>{v}%</p>
        <p className="text-xs text-gray-500">
          {v >= 70 ? "Very likely" : v >= 40 ? "Maybe" : "Unlikely"}
        </p>
      </div>
    );
  }
  if (c.confirmedParticipation) {
    return (
      <span className="text-xs font-medium text-emerald-700 dark:text-emerald-400">
        Confirmed
      </span>
    );
  }
  return <Empty />;
}

export type PeopleColumnId =
  | "company"
  | "evidence"
  | "fit"
  | "likelihood"
  | "email"
  | "phone"
  | "location"
  | "role"
  | "activity"
  | "source"
  | "lastSeen"
  | "size"
  | "revenue"
  | "funding"
  | "profile";

type PeopleColumn = {
  id: PeopleColumnId;
  label: string;
  /** Shown in the header; falls back to label. */
  header?: string;
  width: number;
  stopClick?: boolean;
  cell: (
    c: ProspectContact,
    ctx: { canEdit: boolean; onReveal: (c: ProspectContact) => void },
  ) => React.ReactNode;
};

/** Every column the API can fill. Order here is the order in the table. */
const PEOPLE_COLUMNS: PeopleColumn[] = [
  {
    id: "company",
    label: "Company",
    width: 180,
    cell: (c, { canEdit, onReveal }) =>
      c.company ? (
        <div className="min-w-0 max-w-[200px]">
          <p className="truncate text-gray-900 dark:text-gray-100">
            {c.company}
          </p>
          {c.industry || c.companySize ? (
            <p className="truncate text-xs text-gray-500">
              {[c.industry, c.companySize].filter(Boolean).join(" · ")}
            </p>
          ) : null}
        </div>
      ) : c.contactStatus === "enriching" ? (
        <span className="inline-flex items-center gap-1.5 text-xs text-gray-500">
          <Loader2 className="h-3.5 w-3.5 animate-spin" /> Enriching…
        </span>
      ) : c.contactStatus === "hidden" && canEdit ? (
        // Enriching is the same reveal as the Email column: it returns the
        // employer, industry and size along with the email (2 credits, confirmed first).
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onReveal(c);
          }}
          title="Look up where they work, plus their email · 2 credits"
          className="inline-flex h-7 items-center gap-1.5 rounded-md border border-gray-200 bg-white px-2.5 text-xs font-medium text-gray-700 transition-colors hover:border-primary/40 hover:bg-primary/5 hover:text-primary dark:border-gray-800 dark:bg-gray-950 dark:text-gray-200"
        >
          <Sparkles className="h-3.5 w-3.5" /> Enrich
        </button>
      ) : c.contactStatus === "hidden" ? (
        <span className="text-xs text-gray-400">Not enriched yet</span>
      ) : (
        <span className="text-xs text-gray-400">Not listed</span>
      ),
  },
  {
    id: "evidence",
    label: "Why they're on the list",
    width: 220,
    cell: (c) => <EvidenceCell c={c} />,
  },
  {
    id: "fit",
    label: "ICP fit",
    width: 130,
    cell: (c) => <FitBar score={c.fit} estimate={c.fitIsEstimate} />,
  },
  {
    id: "likelihood",
    label: "Likely to attend",
    header: "Attending",
    width: 100,
    cell: (c) => <LikelihoodCell c={c} />,
  },
  {
    id: "email",
    label: "Email",
    width: 210,
    stopClick: true,
    cell: (c, { canEdit, onReveal }) => (
      <ContactCell c={c} canReveal={canEdit} onReveal={() => onReveal(c)} />
    ),
  },
  {
    id: "phone",
    label: "Phone",
    width: 140,
    cell: (c) =>
      c.phone && c.contactStatus !== "hidden" ? (
        <span className="whitespace-nowrap tabular-nums text-gray-800 dark:text-gray-200">
          {c.phone}
        </span>
      ) : c.contactStatus === "hidden" ? (
        <Empty>After reveal</Empty>
      ) : (
        <Empty />
      ),
  },
  {
    id: "location",
    label: "Location",
    width: 140,
    cell: (c) =>
      c.location ? (
        <span className="whitespace-nowrap text-gray-700 dark:text-gray-300">
          {c.location}
        </span>
      ) : (
        <Empty />
      ),
  },
  {
    id: "role",
    label: "Role at event",
    width: 130,
    cell: (c) =>
      c.roleLabels?.length ? (
        <div className="flex flex-wrap gap-1">
          {c.roleLabels.slice(0, 2).map((r) => (
            <span
              key={r}
              className="whitespace-nowrap rounded-md bg-gray-100 px-1.5 py-0.5 text-[11px] font-medium text-gray-700 dark:bg-gray-800 dark:text-gray-300"
            >
              {r}
            </span>
          ))}
        </div>
      ) : (
        <Empty />
      ),
  },
  {
    id: "activity",
    label: "Activity",
    width: 130,
    cell: (c) => {
      const posts = c.postCount ?? 0;
      const reactions = c.engagementCount ?? 0;
      if (!posts && !reactions) return <Empty />;
      return (
        <div className="whitespace-nowrap text-xs leading-tight text-gray-600 dark:text-gray-300">
          {posts ? <p>{posts === 1 ? "1 post" : `${posts} posts`}</p> : null}
          {reactions ? (
            <p className="text-gray-500">
              {reactions.toLocaleString("en-US")} reactions
            </p>
          ) : null}
        </div>
      );
    },
  },
  {
    id: "source",
    label: "Found via",
    width: 130,
    cell: (c) => (
      <div className="whitespace-nowrap text-xs leading-tight">
        <p className="text-gray-700 dark:text-gray-300">
          {SOURCE_LABEL[c.source]}
        </p>
        {platformName(c.platform) ? (
          <p className="text-gray-500">{platformName(c.platform)}</p>
        ) : null}
      </div>
    ),
  },
  {
    id: "lastSeen",
    label: "Last seen",
    width: 110,
    cell: (c) => {
      const when = relativeDay(lastSeenOf(c));
      return when ? (
        <span className="whitespace-nowrap text-xs text-gray-600 dark:text-gray-300">
          {when}
        </span>
      ) : (
        <Empty />
      );
    },
  },
  {
    id: "size",
    label: "Company size",
    width: 130,
    cell: (c) =>
      c.companySize ? (
        <span className="whitespace-nowrap text-xs text-gray-700 dark:text-gray-300">
          {c.companySize}
        </span>
      ) : (
        <Empty />
      ),
  },
  {
    id: "revenue",
    label: "Annual revenue",
    header: "Revenue",
    width: 120,
    cell: (c) =>
      c.annualRevenue ? (
        <span className="whitespace-nowrap text-xs text-gray-700 dark:text-gray-300">
          {c.annualRevenue}
        </span>
      ) : (
        <Empty />
      ),
  },
  {
    id: "funding",
    label: "Funding stage",
    header: "Funding",
    width: 120,
    cell: (c) =>
      c.fundingStage ? (
        <span className="whitespace-nowrap text-xs text-gray-700 dark:text-gray-300">
          {c.fundingStage}
        </span>
      ) : (
        <Empty />
      ),
  },
  {
    id: "profile",
    label: "Profile",
    width: 90,
    stopClick: true,
    cell: (c) =>
      c.profileUrl ? (
        <a
          href={c.profileUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 whitespace-nowrap text-xs font-medium text-primary hover:underline"
        >
          {platformName(c.platform) ||
            (c.profileUrl.includes("linkedin.") ? "LinkedIn" : "Open")}
          <ExternalLink className="h-3 w-3" />
        </a>
      ) : (
        <Empty />
      ),
  },
];

export const DEFAULT_PEOPLE_COLUMNS: PeopleColumnId[] = [
  "company",
  "evidence",
  "likelihood",
  "email",
];
// v2: ICP fit moved out of the default set, so earlier saved choices are ignored.
const RAIL_STORAGE_KEY = "prospects.people.filters";
const COLUMNS_STORAGE_KEY = "prospects.people.columns.v2";

function loadColumns(): PeopleColumnId[] {
  try {
    const raw = window.localStorage.getItem(COLUMNS_STORAGE_KEY);
    const parsed = raw ? (JSON.parse(raw) as string[]) : null;
    const known = new Set(PEOPLE_COLUMNS.map((col) => col.id));
    const ids = parsed?.filter((id): id is PeopleColumnId =>
      known.has(id as PeopleColumnId),
    );
    return ids?.length ? ids : DEFAULT_PEOPLE_COLUMNS;
  } catch {
    return DEFAULT_PEOPLE_COLUMNS;
  }
}

function saveColumns(ids: PeopleColumnId[]) {
  try {
    window.localStorage.setItem(COLUMNS_STORAGE_KEY, JSON.stringify(ids));
  } catch {
    /* storage unavailable: the choice lasts for this visit only */
  }
}

const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");

/** Every filter except status, so the status pills can show counts within the other filters. */
function matchesFacets(c: ProspectContact, f: PeopleFilters, q: string) {
  if (f.tier.length && !f.tier.includes(evidenceTierOf(c))) return false;
  if (f.fit.length && !f.fit.includes(fitBandOf(c.fit))) return false;
  if (f.source.length && !f.source.includes(c.source)) return false;
  if (f.seniority.length && !f.seniority.includes(seniorityOf(c.title)))
    return false;
  if (f.company && norm(c.company) !== norm(f.company)) return false;
  if (q && !`${c.name} ${c.title} ${c.company}`.toLowerCase().includes(q))
    return false;
  return true;
}

export function filterPeople(
  contacts: ProspectContact[],
  f: PeopleFilters,
): ProspectContact[] {
  const q = f.q.trim().toLowerCase();
  const rows = contacts.filter(
    (c) =>
      matchesFacets(c, f, q) &&
      (f.status === "all" || statusGroupOf(c.contactStatus) === f.status),
  );
  return rows.sort((a, b) => {
    if (f.sort === "fit")
      return (b.fit ?? -1) - (a.fit ?? -1) || a.name.localeCompare(b.name);
    if (f.sort === "likelihood") {
      const rank = (c: ProspectContact) =>
        c.likelihood ?? (c.confirmedParticipation ? 101 : -1);
      return rank(b) - rank(a) || compareRelevance(a, b);
    }
    if (f.sort === "recent")
      return (
        (Date.parse(lastSeenOf(b)) || 0) - (Date.parse(lastSeenOf(a)) || 0)
      );
    if (f.sort === "name") return a.name.localeCompare(b.name);
    if (f.sort === "company")
      return a.company.localeCompare(b.company) || a.name.localeCompare(b.name);
    return compareRelevance(a, b);
  });
}

export function hasActiveFilters(f: PeopleFilters) {
  return Boolean(
    f.tier.length ||
    f.fit.length ||
    f.source.length ||
    f.seniority.length ||
    f.company ||
    f.q.trim(),
  );
}

function toggleValue(list: string[], value: string, on: boolean) {
  return on ? [...new Set([...list, value])] : list.filter((v) => v !== value);
}

export function ProspectPeople({
  contacts,
  visible: freshVisible,
  filters,
  onFiltersChange,
  selected,
  onToggle,
  onToggleAll,
  onOpen,
  onReveal,
  onAddLead,
  onHide,
  canHide,
  canEdit,
  pendingKeys,
  nearby,
}: {
  contacts: ProspectContact[];
  visible: ProspectContact[];
  filters: PeopleFilters;
  onFiltersChange: (next: PeopleFilters) => void;
  selected: Set<string>;
  onToggle: (key: string) => void;
  onToggleAll: (rows: ProspectContact[], on: boolean) => void;
  onOpen: (c: ProspectContact) => void;
  onReveal: (c: ProspectContact) => void;
  onAddLead: (c: ProspectContact) => void;
  onHide: (c: ProspectContact) => void;
  canHide: (c: ProspectContact) => boolean;
  canEdit: boolean;
  pendingKeys: Set<string>;
  /** Nearby ICP search: people who fit the ICP and are based near the event. */
  nearby?: {
    count: number;
    finding: boolean;
    locationMissing: boolean;
    onFind: () => void;
  };
}) {
  const [page, setPage] = useState(1);
  // Mobile: rail starts closed. Desktop: rail starts open and the choice is remembered.
  const [railOpen, setRailOpen] = useState(false);
  const [railVisible, setRailVisible] = useState(true);
  useEffect(() => {
    try {
      if (window.localStorage.getItem(RAIL_STORAGE_KEY) === "hidden") setRailVisible(false);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const toggleRail = () => {
    if (window.matchMedia("(min-width: 1024px)").matches) {
      const next = !railVisible;
      setRailVisible(next);
      try {
        window.localStorage.setItem(RAIL_STORAGE_KEY, next ? "shown" : "hidden");
      } catch {
        /* storage unavailable */
      }
    } else {
      setRailOpen((o) => !o);
    }
  };
  const [columnIds, setColumnIds] = useState<PeopleColumnId[]>(
    DEFAULT_PEOPLE_COLUMNS,
  );
  // Read the saved choice after mount so server and client render the same first frame.
  useEffect(() => setColumnIds(loadColumns()), []);
  const columns = PEOPLE_COLUMNS.filter((col) => columnIds.includes(col.id));
  const showCompanyColumn = columnIds.includes("company");
  const toggleColumn = (id: PeopleColumnId, on: boolean) => {
    const next = on ? [...columnIds, id] : columnIds.filter((x) => x !== id);
    setColumnIds(next);
    saveColumns(next);
  };
  const resetColumns = () => {
    setColumnIds(DEFAULT_PEOPLE_COLUMNS);
    saveColumns(DEFAULT_PEOPLE_COLUMNS);
  };
  const tableMinWidth = 420 + columns.reduce((sum, col) => sum + col.width, 0);
  /** More columns than the default set means the table will usually scroll sideways. */
  const scrollsSideways = columns.length > DEFAULT_PEOPLE_COLUMNS.length;
  const set = (patch: Partial<PeopleFilters>) =>
    onFiltersChange({ ...filters, ...patch });

  // Back to the first page whenever the result set changes shape.
  useEffect(() => setPage(1), [filters]);

  const q = filters.q.trim().toLowerCase();
  const faceted = useMemo(
    () => contacts.filter((c) => matchesFacets(c, filters, q)),
    [contacts, filters, q],
  );
  const statusCounts = useMemo(() => {
    const counts: Record<PeopleStatus, number> = {
      all: faceted.length,
      new: 0,
      revealed: 0,
      lead: 0,
    };
    faceted.forEach((c) => (counts[statusGroupOf(c.contactStatus)] += 1));
    return counts;
  }, [faceted]);

  /*
   * Keep rows where they are while data refreshes in the background (for
   * example after enriching someone, whose new score and status would
   * otherwise move or remove the row). The list re-sorts only when the
   * filters, search or sort change, or when the tab is opened again.
   */
  const orderRef = useRef<{ sig: string; keys: string[] }>({ sig: "", keys: [] });
  const filterSig = JSON.stringify(filters);
  const visible = useMemo(() => {
    const byKey = new Map(contacts.map((c) => [c.key, c]));
    const prev = orderRef.current;
    let keys: string[];
    if (prev.sig !== filterSig) {
      keys = freshVisible.map((c) => c.key);
    } else {
      // Rows already shown stay in place (people hidden or removed drop out);
      // anyone new is added at the end.
      const kept = prev.keys.filter((k) => byKey.has(k));
      const keptSet = new Set(kept);
      keys = [...kept, ...freshVisible.filter((c) => !keptSet.has(c.key)).map((c) => c.key)];
    }
    orderRef.current = { sig: filterSig, keys };
    return keys.map((k) => byKey.get(k)).filter(Boolean) as ProspectContact[];
  }, [filterSig, freshVisible, contacts]);

  const count = (fn: (c: ProspectContact) => boolean) =>
    contacts.filter(fn).length;
  const pages = Math.max(1, Math.ceil(visible.length / PAGE_SIZE));
  const pageRows = visible.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE);
  const allOnPage =
    pageRows.length > 0 && pageRows.every((c) => selected.has(c.key));
  const active = hasActiveFilters(filters);
  const activeCount =
    filters.tier.length + filters.fit.length + filters.source.length + filters.seniority.length;

  const rail = (
    <aside
      aria-label="Filters"
      className={cn(
        "space-y-5 rounded-xl border border-gray-200/90 bg-white p-4 shadow-2xs dark:border-gray-800 dark:bg-gray-950 lg:sticky lg:top-4",
        railOpen ? "block" : "hidden",
        railVisible ? "lg:block" : "lg:hidden",
      )}
    >
      <div className="flex items-center justify-between">
        <p className="text-sm font-semibold text-gray-900 dark:text-gray-100">
          Filters
        </p>
        {active ? (
          <button
            type="button"
            className="text-xs font-medium text-primary hover:underline"
            onClick={() =>
              onFiltersChange({
                ...EMPTY_PEOPLE_FILTERS,
                status: filters.status,
                sort: filters.sort,
              })
            }
          >
            Clear
          </button>
        ) : null}
      </div>
      <RailGroup title="Evidence">
        {(["confirmed", "signal", "fit"] as const).map((tier) => (
          <RailCheck
            key={tier}
            id={`pf-tier-${tier}`}
            label={EVIDENCE_TIER_LABELS[tier]}
            count={count((c) => evidenceTierOf(c) === tier)}
            checked={filters.tier.includes(tier)}
            onChange={(on) =>
              set({ tier: toggleValue(filters.tier, tier, on) })
            }
          />
        ))}
      </RailGroup>
      <RailGroup title="ICP fit">
        {FIT_OPTIONS.map((o) => (
          <RailCheck
            key={o.value}
            id={`pf-fit-${o.value}`}
            label={o.label}
            count={count((c) => fitBandOf(c.fit) === o.value)}
            checked={filters.fit.includes(o.value)}
            onChange={(on) =>
              set({ fit: toggleValue(filters.fit, o.value, on) })
            }
          />
        ))}
      </RailGroup>
      <RailGroup title="Found via">
        {SOURCE_OPTIONS.map((o) => (
          <RailCheck
            key={o.value}
            id={`pf-src-${o.value}`}
            label={o.label}
            count={count((c) => c.source === o.value)}
            checked={filters.source.includes(o.value)}
            onChange={(on) =>
              set({ source: toggleValue(filters.source, o.value, on) })
            }
          />
        ))}
      </RailGroup>
      <RailGroup title="Seniority">
        {SENIORITY_OPTIONS.map((o) => (
          <RailCheck
            key={o.value}
            id={`pf-sen-${o.value}`}
            label={o.label}
            count={count((c) => seniorityOf(c.title) === o.value)}
            checked={filters.seniority.includes(o.value)}
            onChange={(on) =>
              set({ seniority: toggleValue(filters.seniority, o.value, on) })
            }
          />
        ))}
      </RailGroup>
    </aside>
  );

  return (
    <div
      className={cn(
        "grid grid-cols-[minmax(0,1fr)] items-start gap-4",
        railVisible && "lg:grid-cols-[232px_minmax(0,1fr)]",
      )}
    >
      {rail}
      <div className="min-w-0 rounded-xl border border-gray-200/90 bg-white shadow-2xs dark:border-gray-800 dark:bg-gray-950">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200/80 px-3.5 py-3 dark:border-gray-800">
          <div
            className="flex flex-wrap gap-1.5"
            role="group"
            aria-label="Status"
          >
            {STATUS_TABS.map((s) => (
              <button
                key={s.value}
                type="button"
                aria-pressed={filters.status === s.value}
                onClick={() => set({ status: s.value })}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  filters.status === s.value
                    ? "border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900"
                    : "border-gray-200 bg-gray-50 text-gray-600 hover:border-gray-300 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300",
                )}
              >
                {s.label}{" "}
                <span className="tabular-nums opacity-70">
                  {statusCounts[s.value]}
                </span>
              </button>
            ))}
          </div>
          <div className="flex w-full flex-wrap items-center gap-2 sm:w-auto">
            {filters.company ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-primary/10 py-1 pl-3 pr-1.5 text-xs font-medium text-primary">
                {filters.company}
                <button
                  type="button"
                  onClick={() => set({ company: null })}
                  aria-label="Remove company filter"
                  className="rounded-full p-0.5 hover:bg-primary/15"
                >
                  <X className="h-3 w-3" />
                </button>
              </span>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              className={cn("h-8 gap-1.5 text-xs", railVisible && "lg:bg-gray-100 lg:dark:bg-gray-800")}
              onClick={toggleRail}
              title={railVisible ? "Hide filters" : "Show filters"}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" /> Filters
              {activeCount ? (
                <span className="rounded-full bg-primary px-1.5 text-[11px] font-semibold tabular-nums text-white">
                  {activeCount}
                </span>
              ) : null}
            </Button>
            <div className="relative min-w-0 flex-1 sm:w-56 sm:flex-none">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
              <Input
                id="prospect-people-search"
                value={filters.q}
                onChange={(e) => set({ q: e.target.value })}
                placeholder="Search people"
                className="h-8 pl-8 text-sm"
              />
            </div>
            <select
              id="prospect-people-sort"
              value={filters.sort}
              onChange={(e) => set({ sort: e.target.value as PeopleSort })}
              aria-label="Sort people"
              className="h-8 rounded-md border border-gray-200 bg-white px-2 text-xs text-gray-700 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-200"
            >
              <option value="relevance">Most relevant</option>
              <option value="fit">ICP fit</option>
              <option value="likelihood">Likely to attend</option>
              <option value="recent">Recently seen</option>
              <option value="name">Name</option>
              <option value="company">Company</option>
            </select>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5 text-xs"
                >
                  <Columns3 className="h-3.5 w-3.5" /> Columns
                  {columnIds.length !== DEFAULT_PEOPLE_COLUMNS.length ? (
                    <span className="rounded-full bg-gray-100 px-1.5 text-[11px] tabular-nums text-gray-600 dark:bg-gray-800 dark:text-gray-300">
                      {columnIds.length}
                    </span>
                  ) : null}
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="end"
                className="max-h-[70vh] w-56 overflow-y-auto"
              >
                <DropdownMenuLabel className="text-xs font-medium text-gray-500">
                  Show columns
                </DropdownMenuLabel>
                {PEOPLE_COLUMNS.map((col) => (
                  <DropdownMenuCheckboxItem
                    key={col.id}
                    checked={columnIds.includes(col.id)}
                    onCheckedChange={(on) => toggleColumn(col.id, Boolean(on))}
                    onSelect={(e) => e.preventDefault()}
                    className="text-sm"
                  >
                    {col.label}
                  </DropdownMenuCheckboxItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem onClick={resetColumns} className="text-sm">
                  Reset to default
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table
            className="w-full text-left text-sm"
            style={{ minWidth: tableMinWidth }}
          >
            <thead>
              <tr className="border-b border-gray-200/80 bg-gray-50/80 text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:border-gray-800 dark:bg-gray-900/60">
                <th
                  className={cn(
                    "sticky left-0 z-10 bg-gray-50 py-2.5 pl-3.5 pr-3 dark:bg-gray-900",
                    scrollsSideways &&
                      "shadow-[8px_0_12px_-10px_rgba(0,0,0,0.25)]",
                  )}
                >
                  <div className="flex items-center gap-4">
                    <input
                      type="checkbox"
                      aria-label="Select all on this page"
                      checked={allOnPage}
                      onChange={(e) => onToggleAll(pageRows, e.target.checked)}
                      className="h-4 w-4 shrink-0 rounded border-gray-300 accent-primary"
                    />
                    Person
                  </div>
                </th>
                {columns.map((col) => (
                  <th key={col.id} className="whitespace-nowrap px-3 py-2.5">
                    {col.header ?? col.label}
                  </th>
                ))}
                <th
                  className={cn(
                    "sticky right-0 z-10 w-px bg-gray-50 px-3 py-2.5 dark:bg-gray-900",
                    scrollsSideways &&
                      "shadow-[-8px_0_12px_-10px_rgba(0,0,0,0.25)]",
                  )}
                >
                  <span className="sr-only">Actions</span>
                </th>
              </tr>
            </thead>
            <tbody className="divide-y divide-gray-100 dark:divide-gray-800/80">
              {pageRows.length === 0 ? (
                <tr>
                  <td
                    colSpan={columns.length + 3}
                    className="px-4 py-12 text-center text-sm text-gray-500"
                  >
                    {nearby &&
                    nearby.count === 0 &&
                    (filters.tier.includes("fit") ||
                      filters.source.includes("nearby")) ? (
                      // Filtering for ICP matches before the nearby search has run.
                      <div className="mx-auto flex max-w-md flex-col items-center gap-3">
                        <span className="flex h-10 w-10 items-center justify-center rounded-full bg-primary/10 text-primary">
                          <MapPin className="h-5 w-5" />
                        </span>
                        <div>
                          <p className="font-medium text-gray-900 dark:text-gray-100">
                            Find people who match your ICP near the event
                          </p>
                          <p className="mt-1 text-xs text-gray-500">
                            {nearby.locationMissing
                              ? "This event has no city or country yet. Add one with Edit event at the top of the page, then search."
                              : "We search for people with your ICP's job titles based in the event's city. Searching is free; revealing someone uses 2 credits."}
                          </p>
                        </div>
                        {canEdit && !nearby.locationMissing ? (
                          <Button
                            size="sm"
                            className="gap-1.5"
                            disabled={nearby.finding}
                            onClick={nearby.onFind}
                          >
                            {nearby.finding ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <MapPin className="h-3.5 w-3.5" />
                            )}
                            {nearby.finding ? "Searching…" : "Find ICP matches nearby"}
                          </Button>
                        ) : null}
                      </div>
                    ) : (
                      <>
                        No people match these filters.{" "}
                        <button
                          type="button"
                          className="font-medium text-primary hover:underline"
                          onClick={() => onFiltersChange(EMPTY_PEOPLE_FILTERS)}
                        >
                          Clear filters
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              ) : (
                pageRows.map((c) => {
                  const isSelected = selected.has(c.key);
                  const pending = pendingKeys.has(c.key);
                  // Sticky cells need an opaque background, so every cell paints the row colour itself.
                  const stickyBg = isSelected
                    ? "bg-orange-50 dark:bg-gray-900"
                    : "bg-white group-hover:bg-gray-50 dark:bg-gray-950 dark:group-hover:bg-gray-900";
                  const rowBg = isSelected
                    ? "bg-orange-50 dark:bg-gray-900"
                    : "group-hover:bg-gray-50 dark:group-hover:bg-gray-900";
                  return (
                    <tr
                      key={c.key}
                      onClick={() => onOpen(c)}
                      className={cn(
                        "group cursor-pointer transition-colors",
                        isSelected ? "is-selected" : "",
                      )}
                    >
                      <td
                        className={cn(
                          "sticky left-0 z-[1] w-[280px] max-w-[280px] py-3 pl-3.5 pr-3",
                          stickyBg,
                          scrollsSideways &&
                            "shadow-[8px_0_12px_-10px_rgba(0,0,0,0.25)]",
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <input
                            type="checkbox"
                            aria-label={`Select ${c.name}`}
                            checked={isSelected}
                            onChange={() => onToggle(c.key)}
                            onClick={(e) => e.stopPropagation()}
                            className="mr-1 h-4 w-4 shrink-0 rounded border-gray-300 accent-primary"
                          />
                          <ProspectAvatar c={c} />
                          <div className="min-w-0">
                            <p className="truncate font-medium text-gray-900 dark:text-gray-100">
                              {c.name}
                            </p>
                            <p className="truncate text-xs text-gray-500">
                              {(showCompanyColumn
                                ? c.title
                                : [c.title, c.company]
                                    .filter(Boolean)
                                    .join(" · ")) || "No title on file"}
                            </p>
                          </div>
                        </div>
                      </td>
                      {columns.map((col) => (
                        <td
                          key={col.id}
                          className={cn("px-3 py-3", rowBg)}
                          onClick={
                            col.stopClick
                              ? (e) => e.stopPropagation()
                              : undefined
                          }
                        >
                          {col.cell(c, { canEdit, onReveal })}
                        </td>
                      ))}
                      <td
                        className={cn(
                          "sticky right-0 z-[1] px-3 py-3",
                          stickyBg,
                          scrollsSideways &&
                            "shadow-[-8px_0_12px_-10px_rgba(0,0,0,0.25)]",
                        )}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <div className="flex items-center justify-end gap-1">
                          {/* Two fixed slots so "Add lead" and × line up on every row. */}
                          <div className="flex w-[92px] justify-end">
                            {canEdit &&
                            c.canConvertToLead &&
                            c.contactStatus !== "lead" ? (
                              <button
                                type="button"
                                disabled={pending}
                                onClick={() => onAddLead(c)}
                                title="Add to your CRM as a lead"
                                className="inline-flex h-8 items-center gap-1.5 whitespace-nowrap rounded-lg px-2.5 text-xs font-medium text-primary transition-colors hover:bg-primary/10 disabled:opacity-50"
                              >
                                {pending ? (
                                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                                ) : (
                                  <UserPlus className="h-3.5 w-3.5" />
                                )}
                                Add lead
                              </button>
                            ) : null}
                          </div>
                          {canEdit && canHide(c) ? (
                            <button
                              type="button"
                              onClick={() => onHide(c)}
                              disabled={pending}
                              title="Not relevant · hide from this event"
                              aria-label={`Hide ${c.name}`}
                              className="flex h-8 w-8 items-center justify-center rounded-md text-gray-400 transition-colors hover:bg-red-50 hover:text-red-600 disabled:opacity-50 dark:hover:bg-red-950/40"
                            >
                              <X className="h-4 w-4" />
                            </button>
                          ) : (
                            <span className="h-8 w-8 shrink-0" aria-hidden />
                          )}
                        </div>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-gray-200/80 px-3.5 py-2.5 text-xs text-gray-500 dark:border-gray-800">
          <span className="tabular-nums">
            {visible.length === 0
              ? "No people"
              : `Showing ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, visible.length)} of ${visible.length}`}
            {visible.length !== contacts.length
              ? ` · ${contacts.length} in total`
              : ""}
          </span>
          <div className="flex items-center gap-3">
            <span className="hidden sm:inline">
              Revealing an email uses 2 credits
            </span>
            {pages > 1 ? (
              <div className="flex items-center gap-1">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={page <= 1}
                  onClick={() => setPage((p) => p - 1)}
                >
                  Previous
                </Button>
                <span className="px-1 tabular-nums">
                  {page} / {pages}
                </span>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-7 px-2 text-xs"
                  disabled={page >= pages}
                  onClick={() => setPage((p) => p + 1)}
                >
                  Next
                </Button>
              </div>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  );
}
