/**
 * "Describe who": a plain-language search turned into filters the user can
 * edit, the people who match (free, masked), optional website checks, and a
 * one-click hand-off to a segment.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  CircleHelp,
  Info,
  Loader2,
  MapPin,
  Plus,
  RotateCcw,
  Search,
  Save,
  ShieldCheck,
  Sparkles,
  Users,
  X,
} from "lucide-react";
import { AgentAvatar, type AgentId } from "@/components/outbound/agents";
import { cn } from "@/lib/utils";
import {
  EMPTY_FILTERS,
  errorMessage,
  outbound,
  type IcpFilters,
  type ProspectSearchResult,
  type SearchPerson,
  type SearchPlan,
  type SiteCheck,
} from "@/lib/outbound";

type FilterKey = keyof Omit<IcpFilters, "site_checks">;

const SIZE_OPTIONS = [
  "1,10", "11,20", "21,50", "51,100", "101,200", "201,500",
  "501,1000", "1001,2000", "2001,5000", "5001,10000", "10001,1000000",
];
const SENIORITY_OPTIONS = ["owner", "founder", "c_suite", "partner", "vp", "head", "director", "manager", "senior", "entry"];
const SENIORITY_LABEL: Record<string, string> = { c_suite: "C-suite", vp: "VP" };
const SITE_BATCH = 10;
const CREDITS_PER_BATCH = 5;

export function sizeLabel(range: string): string {
  const [min, max] = range.split(",").map((n) => Number(n));
  if (!Number.isFinite(min)) return range;
  if (!Number.isFinite(max) || max >= 1000000) return `${min.toLocaleString()}+ people`;
  return `${min.toLocaleString()}–${max.toLocaleString()} people`;
}

function seniorityLabel(s: string): string {
  return SENIORITY_LABEL[s] ?? s.charAt(0).toUpperCase() + s.slice(1);
}

const GROUPS: { title: string; icon: typeof Users; fields: { key: FilterKey; label: string; placeholder?: string; options?: string[]; format?: (v: string) => string }[] }[] = [
  {
    title: "People",
    icon: Users,
    fields: [
      { key: "person_titles", label: "Job titles", placeholder: "e.g. Head of Sales" },
      { key: "person_seniorities", label: "Seniority", options: SENIORITY_OPTIONS, format: seniorityLabel },
      { key: "person_locations", label: "Based in", placeholder: "e.g. United States" },
    ],
  },
  {
    title: "Companies",
    icon: Building2,
    fields: [
      { key: "organization_num_employees_ranges", label: "Company size", options: SIZE_OPTIONS, format: sizeLabel },
      { key: "organization_industries", label: "Industries", placeholder: "e.g. Computer Software" },
      { key: "q_organization_keyword_tags", label: "Keywords", placeholder: "e.g. saas" },
      { key: "organization_locations", label: "Headquarters", placeholder: "e.g. London, United Kingdom" },
      { key: "technologies", label: "Uses", placeholder: "e.g. HubSpot" },
    ],
  },
];

// ---------------------------------------------------------------- pieces

function ChipField({
  label,
  values,
  onChange,
  placeholder,
  options,
  format = (v) => v,
}: {
  label: string;
  values: string[];
  onChange: (next: string[]) => void;
  placeholder?: string;
  options?: string[];
  format?: (v: string) => string;
}) {
  const [adding, setAdding] = useState(false);
  const [draft, setDraft] = useState("");
  const add = (v: string) => {
    const t = v.trim();
    if (t && !values.includes(t)) onChange([...values, t]);
    setDraft("");
    setAdding(false);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.key === "Enter") {
      e.preventDefault();
      add(draft);
    } else if (e.key === "Escape") {
      setDraft("");
      setAdding(false);
    }
  };
  const remaining = options?.filter((o) => !values.includes(o)) ?? [];
  return (
    <div>
      <p className="text-[11px] font-medium text-gray-500 dark:text-muted-foreground">{label}</p>
      <div className="mt-1.5 flex flex-wrap items-center gap-1.5">
        {values.map((v) => (
          <span
            key={v}
            className="group inline-flex items-center gap-1 rounded-full border border-black/[0.07] bg-white py-1 pl-2.5 pr-1 text-[12px] font-medium text-gray-800 dark:border-white/10 dark:bg-white/[0.05] dark:text-foreground"
          >
            {format(v)}
            <button
              type="button"
              aria-label={`Remove ${format(v)}`}
              onClick={() => onChange(values.filter((x) => x !== v))}
              className="flex h-4 w-4 items-center justify-center rounded-full text-gray-400 hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-white/10"
            >
              <X className="h-3 w-3" />
            </button>
          </span>
        ))}
        {adding ? (
          options ? (
            <select
              autoFocus
              aria-label={`Add ${label.toLowerCase()}`}
              value=""
              onChange={(e) => add(e.target.value)}
              onBlur={() => setAdding(false)}
              className="h-7 rounded-full border border-primary/40 bg-white px-2 text-[12px] outline-none dark:bg-card"
            >
              <option value="" disabled>
                Choose…
              </option>
              {remaining.map((o) => (
                <option key={o} value={o}>
                  {format(o)}
                </option>
              ))}
            </select>
          ) : (
            <input
              autoFocus
              aria-label={`Add ${label.toLowerCase()}`}
              value={draft}
              placeholder={placeholder}
              onChange={(e) => setDraft(e.target.value)}
              onKeyDown={onKey}
              onBlur={() => add(draft)}
              className="h-7 w-40 rounded-full border border-primary/40 bg-white px-2.5 text-[12px] outline-none dark:bg-card"
            />
          )
        ) : options && !remaining.length ? null : (
          <button
            type="button"
            onClick={() => setAdding(true)}
            className="inline-flex h-7 items-center gap-1 rounded-full border border-dashed border-gray-300 px-2.5 text-[12px] text-gray-500 transition-colors hover:border-gray-400 hover:text-gray-800 dark:border-white/15 dark:text-muted-foreground"
          >
            <Plus className="h-3 w-3" /> Add
          </button>
        )}
      </div>
    </div>
  );
}

function SiteBadge({ check }: { check: SiteCheck | "pending" | undefined }) {
  if (!check) return <span className="text-[12px] text-gray-300 dark:text-muted-foreground/50">Not checked</span>;
  if (check === "pending") {
    return (
      <span className="inline-flex items-center gap-1.5 text-[12px] text-gray-500">
        <Loader2 className="h-3 w-3 animate-spin" /> Checking…
      </span>
    );
  }
  const evidence = check.results.map((r) => `${r.check}: ${r.answer}${r.evidence ? ` (“${r.evidence}”)` : ""}`).join("\n") || check.reason;
  const style =
    check.status === "match"
      ? "bg-emerald-50 text-emerald-700 ring-emerald-600/15 dark:bg-emerald-500/10 dark:text-emerald-300"
      : check.status === "no_match"
        ? "bg-gray-100 text-gray-500 ring-gray-500/10 dark:bg-white/[0.06] dark:text-muted-foreground"
        : "bg-amber-50 text-amber-700 ring-amber-600/15 dark:bg-amber-500/10 dark:text-amber-300";
  const label = check.status === "match" ? "Matches" : check.status === "no_match" ? "Doesn’t match" : "Unclear";
  const Icon = check.status === "match" ? Check : check.status === "no_match" ? X : CircleHelp;
  return (
    <span title={evidence} className={cn("inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", style)}>
      <Icon className="h-3 w-3" /> {label}
    </span>
  );
}

function Initials({ person, small }: { person: SearchPerson; small?: boolean }) {
  const letters = `${person.first_name.charAt(0)}${person.last_name.charAt(0)}`.toUpperCase() || "?";
  return (
    <span
      className={cn(
        "flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br font-semibold ring-2 ring-white dark:ring-card",
        small ? "h-6 w-6 text-[9px]" : "h-9 w-9 text-[12px]",
        tone(person.first_name + person.last_name),
      )}
    >
      {letters}
    </span>
  );
}

const THINKING: { agent: AgentId; text: string }[] = [
  { agent: "atlas", text: "Atlas is working out who you mean" },
  { agent: "scout", text: "Scout is searching for people who match" },
];

function Thinking() {
  const [i, setI] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setI((n) => Math.min(n + 1, THINKING.length - 1)), 4000);
    return () => clearInterval(t);
  }, []);
  return (
    <div className="mx-auto flex max-w-md flex-col items-center py-24 text-center">
      <div className="relative">
        <span className="absolute inset-0 animate-ping rounded-full bg-[#c8f04a]/30" />
        <AgentAvatar id={THINKING[i].agent} size="lg" className="relative" />
      </div>
      <p className="mt-5 text-[15px] font-semibold text-gray-900 dark:text-foreground">{THINKING[i].text}…</p>
      <p className="mt-1.5 text-[13px] text-muted-foreground">This usually takes 10 to 20 seconds. Searching is free.</p>
      <ol className="mt-6 space-y-2 text-left text-[13px]">
        {THINKING.map((s, n) => (
          <li key={s.text} className={cn("flex items-center gap-2", n > i ? "text-gray-300 dark:text-muted-foreground/40" : "text-gray-700 dark:text-foreground")}>
            {n < i ? <Check className="h-3.5 w-3.5 text-emerald-600" /> : n === i ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <span className="h-3.5 w-3.5" />}
            {s.text}
          </li>
        ))}
      </ol>
    </div>
  );
}

// Soft, deterministic colours for avatars and company tiles.
const TONES = [
  "from-[#eef6e4] to-[#d6eac0] text-[#2d5a2f]",
  "from-[#e8f0ff] to-[#d3e0fb] text-[#2f4f8f]",
  "from-[#fdf0e3] to-[#f6dcc0] text-[#8a4b16]",
  "from-[#f3ecff] to-[#e2d4fb] text-[#5b3a9a]",
  "from-[#e6f7f5] to-[#cdeee9] text-[#1f6a61]",
  "from-[#fdecef] to-[#f8d5dc] text-[#8f2f45]",
];

function tone(seed: string): string {
  let h = 0;
  for (let i = 0; i < seed.length; i++) h = (h * 31 + seed.charCodeAt(i)) >>> 0;
  return TONES[h % TONES.length];
}

function CompanyTile({ name }: { name: string }) {
  const letter = (name.trim().charAt(0) || "?").toUpperCase();
  return (
    <span
      className={cn(
        "flex h-8 w-8 shrink-0 items-center justify-center rounded-[10px] bg-gradient-to-br text-[13px] font-bold shadow-[inset_0_1px_0_rgba(255,255,255,0.8)] ring-1 ring-black/[0.04]",
        tone(name || "?"),
      )}
    >
      {letter}
    </span>
  );
}

type Counted = { label: string; count: number };

function topCounts(values: string[], n = 3): Counted[] {
  const m = new Map<string, number>();
  for (const v of values) if (v) m.set(v, (m.get(v) ?? 0) + 1);
  return [...m.entries()].sort((a, b) => b[1] - a[1]).slice(0, n).map(([label, count]) => ({ label, count }));
}

const SIZE_BUCKETS: { label: string; max: number; color: string }[] = [
  { label: "Under 50", max: 50, color: "bg-[#c8f04a]" },
  { label: "50–200", max: 200, color: "bg-[#8fcf4f]" },
  { label: "200–1k", max: 1000, color: "bg-[#3f8f43]" },
  { label: "1k+", max: Infinity, color: "bg-[#1d4a27]" },
];

function summarize(people: SearchPerson[]) {
  const sizes = SIZE_BUCKETS.map((b) => ({ ...b, count: 0 }));
  for (const p of people) {
    if (!p.employees) continue;
    const bucket = sizes.find((b) => p.employees! < b.max) ?? sizes[sizes.length - 1];
    bucket.count += 1;
  }
  return {
    companies: new Set(people.map((p) => p.company).filter(Boolean)).size,
    titles: topCounts(people.map((p) => p.title)),
    places: topCounts(people.map((p) => p.location.split(",")[0]?.trim() ?? "")),
    sizes,
  };
}

type CompanyGroup = {
  key: string;
  name: string;
  domain: string;
  industry: string;
  employees: number | null;
  location: string;
  people: SearchPerson[];
};

/** The people shown, one row per company (by domain, else name), biggest first. */
function groupByCompany(people: SearchPerson[]): CompanyGroup[] {
  const groups = new Map<string, CompanyGroup>();
  for (const p of people) {
    const key = (p.domain || p.company || "").toLowerCase().trim();
    if (!key) continue;
    let g = groups.get(key);
    if (!g) {
      g = { key, name: p.company || p.domain, domain: p.domain, industry: p.industry, employees: p.employees, location: p.location, people: [] };
      groups.set(key, g);
    }
    g.people.push(p);
    g.industry ||= p.industry;
    g.employees ??= p.employees;
    g.location ||= p.location;
  }
  return [...groups.values()].sort((a, b) => b.people.length - a.people.length || a.name.localeCompare(b.name));
}

function SizeBar({ sizes }: { sizes: { label: string; count: number; color: string }[] }) {
  const total = sizes.reduce((n, s) => n + s.count, 0);
  if (!total) return null;
  return (
    <div className="mt-3">
      <div className="flex h-1.5 overflow-hidden rounded-full bg-white/10">
        {sizes.map((s) => (s.count ? <span key={s.label} className={s.color} style={{ width: `${(s.count / total) * 100}%` }} /> : null))}
      </div>
      <p className="mt-1.5 truncate text-[11px] text-white/55">
        {sizes.filter((s) => s.count).length === 1
          ? `All ${sizes.find((s) => s.count)!.label} people`
          : sizes
              .filter((s) => s.count)
              .map((s) => `${s.label}: ${Math.round((s.count / total) * 100)}%`)
              .join(" · ")}
      </p>
    </div>
  );
}

function TopList({ title, items }: { title: string; items: Counted[] }) {
  const max = Math.max(1, ...items.map((i) => i.count));
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur">
      <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/50">{title}</p>
      {items.length ? (
        <ul className="mt-2.5 space-y-2">
          {items.map((it) => (
            <li key={it.label} className="text-[12px]">
              <div className="flex items-center justify-between gap-2">
                <span className="truncate text-white/85">{it.label}</span>
                <span className="tabular-nums text-white/45">{it.count}</span>
              </div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-white/10">
                <span className="block h-1 rounded-full bg-[#c8f04a]/80" style={{ width: `${(it.count / max) * 100}%` }} />
              </div>
            </li>
          ))}
        </ul>
      ) : (
        <p className="mt-2 text-[12px] text-white/50">—</p>
      )}
    </div>
  );
}

function CompanyRow({
  group: g,
  open,
  dim,
  titles,
  check,
  onToggle,
}: {
  group: CompanyGroup;
  open: boolean;
  dim: boolean;
  titles: string[];
  check: ReactNode;
  onToggle: () => void;
}) {
  return (
    <>
      <tr
        onClick={onToggle}
        className={cn("cursor-pointer transition-colors hover:bg-[#fafbf7] dark:hover:bg-white/[0.02]", dim && "opacity-55", open && "bg-[#fafbf7] dark:bg-white/[0.02]")}
      >
        <td className="px-5 py-3.5">
          <div className="flex items-center gap-3">
            <CompanyTile name={g.name} />
            <div className="min-w-0 max-w-[340px]">
              <p className="truncate font-semibold text-gray-950 dark:text-foreground" title={g.name}>{g.name}</p>
              <p className="truncate text-[12px] text-muted-foreground">
                {g.domain ? (
                  <a
                    href={`https://${g.domain}`}
                    target="_blank"
                    rel="noopener noreferrer"
                    onClick={(e) => e.stopPropagation()}
                    className="hover:text-gray-900 hover:underline dark:hover:text-foreground"
                  >
                    {g.domain}
                  </a>
                ) : null}
                {g.domain && g.industry ? " · " : null}
                {g.industry}
              </p>
            </div>
          </div>
        </td>
        <td className="whitespace-nowrap px-3 py-3.5 text-[13px] tabular-nums text-gray-600 dark:text-muted-foreground">
          {g.employees ? g.employees.toLocaleString() : "—"}
        </td>
        <td className="px-3 py-3.5">
          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-gray-600 dark:text-muted-foreground">
            <MapPin className="h-3.5 w-3.5 text-gray-300" />
            {g.location || "—"}
          </span>
        </td>
        <td className="px-3 py-3.5">
          <div className="flex items-center gap-2.5">
            <span className="flex -space-x-1.5">
              {g.people.slice(0, 3).map((p) => (
                <Initials key={p.id} person={p} small />
              ))}
            </span>
            <div className="min-w-0">
              <p className="text-[13px] font-medium tabular-nums text-gray-900 dark:text-foreground">
                {g.people.length} {g.people.length === 1 ? "person" : "people"}
              </p>
              <p className="max-w-[220px] truncate text-[11px] text-muted-foreground" title={titles.join(", ")}>
                {titles.slice(0, 2).join(", ")}
                {titles.length > 2 ? ` +${titles.length - 2}` : ""}
              </p>
            </div>
          </div>
        </td>
        <td className="whitespace-nowrap px-5 py-3.5 text-right">
          <span className="inline-flex items-center gap-2">
            {check}
            <ChevronDown className={cn("h-4 w-4 text-gray-400 transition-transform", open && "rotate-180")} />
          </span>
        </td>
      </tr>
      {open ? (
        <tr className="bg-[#fafbf7] dark:bg-white/[0.02]">
          <td colSpan={5} className="px-5 pb-4 pt-0">
            <ul className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {g.people.map((p) => (
                <li key={p.id} className="flex items-center gap-2.5 rounded-xl border border-black/[0.05] bg-white px-3 py-2 dark:border-white/10 dark:bg-card">
                  <Initials person={p} small />
                  <div className="min-w-0">
                    <p className="truncate text-[13px] font-medium text-gray-950 dark:text-foreground">
                      {p.first_name} <span className="text-gray-400">{p.last_name}</span>
                    </p>
                    <p className="truncate text-[11px] text-muted-foreground">{p.title || "—"}</p>
                  </div>
                </li>
              ))}
            </ul>
          </td>
        </tr>
      ) : null}
    </>
  );
}

// ---------------------------------------------------------------- screen

export function ProspectSearch({
  workspaceId,
  initialText,
  canCreate,
  onBack,
  onSegmentReady,
  createLabel = "Turn into a segment",
}: {
  workspaceId: string;
  initialText: string;
  canCreate: boolean;
  onBack: () => void;
  /** The search was saved as an ICP; review mode continues to mailboxes and
   * budget, autopilot mode starts it. The button spins until this settles. */
  onSegmentReady: (icpId: string) => void | Promise<void>;
  createLabel?: string;
}) {
  const [text, setText] = useState(initialText);
  const [asked, setAsked] = useState(initialText);
  const [plan, setPlan] = useState<SearchPlan | null>(null);
  const [result, setResult] = useState<ProspectSearchResult | null>(null);
  const [people, setPeople] = useState<SearchPerson[]>([]);
  const [busy, setBusy] = useState<"plan" | "refresh" | "more" | null>("plan");
  const [failed, setFailed] = useState<string | null>(null);
  const [dirty, setDirty] = useState(false);
  const [checks, setChecks] = useState<Record<string, SiteCheck | "pending">>({});
  const [checking, setChecking] = useState(false);
  const [onlyMatches, setOnlyMatches] = useState(false);
  const [creating, setCreating] = useState(false);
  // The ICP this exact search was saved as: pressing again reuses it, no duplicates.
  const savedIcp = useRef<{ key: string; id: string } | null>(null);
  const [view, setView] = useState<"people" | "companies">("people");
  const [openCompany, setOpenCompany] = useState<string | null>(null);
  const resultsRef = useRef<HTMLElement>(null);
  const started = useRef(false);
  // Lay out by the space this screen actually has (the agent panel may be open).
  const rootRef = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(true);
  useEffect(() => {
    const el = rootRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([entry]) => setWide(entry.contentRect.width >= 1080));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const runText = async (q: string) => {
    setBusy("plan");
    setFailed(null);
    try {
      const r = await outbound.searchProspects(workspaceId, { text: q });
      setAsked(q);
      setPlan(r.plan);
      setResult(r);
      setPeople(r.people);
      setChecks({});
      setOnlyMatches(false);
      setDirty(false);
    } catch (err) {
      setFailed(errorMessage(err, "Couldn’t run that search. Try rewording it."));
    } finally {
      setBusy(null);
    }
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    void runText(initialText);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runPlan = async (page: number): Promise<ProspectSearchResult | null> => {
    if (!plan) return null;
    setBusy(page === 1 ? "refresh" : "more");
    try {
      const r = await outbound.searchProspects(workspaceId, { plan, page });
      setResult(r);
      setPeople((prev) => (page === 1 ? r.people : [...prev, ...r.people.filter((p) => !prev.some((x) => x.id === p.id))]));
      if (page === 1) {
        setDirty(false);
        setOnlyMatches(false);
      }
      return r;
    } catch (err) {
      toast.error(errorMessage(err, "Couldn’t update the results"));
      return null;
    } finally {
      setBusy(null);
    }
  };

  const setFilter = (key: FilterKey, values: string[]) => {
    setPlan((p) => (p ? { ...p, filters: { ...p.filters, [key]: values } } : p));
    setDirty(true);
  };
  const setSiteChecks = (values: string[]) => {
    setPlan((p) => (p ? { ...p, site_checks: values.slice(0, 3) } : p));
    setChecks({});
    setOnlyMatches(false);
  };

  const siteChecks = plan?.site_checks ?? [];
  const uncheckedDomains = useMemo(() => {
    const seen = new Set<string>();
    for (const p of people) if (p.domain && !checks[p.domain]) seen.add(p.domain);
    return [...seen];
  }, [people, checks]);
  const checkCost = Math.ceil(uncheckedDomains.length / SITE_BATCH) * CREDITS_PER_BATCH;
  const matchCount = people.filter((p) => p.domain && (checks[p.domain] as SiteCheck | undefined)?.status === "match").length;
  const checkedCount = people.filter((p) => p.domain && checks[p.domain] && checks[p.domain] !== "pending").length;

  const checkWebsites = async () => {
    if (!siteChecks.length || !uncheckedDomains.length) return;
    setChecking(true);
    setChecks((c) => ({ ...c, ...Object.fromEntries(uncheckedDomains.map((d) => [d, "pending" as const])) }));
    let pending = [...uncheckedDomains];
    try {
      for (let i = 0; i < uncheckedDomains.length; i += SITE_BATCH) {
        const batch = uncheckedDomains.slice(i, i + SITE_BATCH);
        const r = await outbound.checkSites(workspaceId, siteChecks, batch);
        setChecks((c) => ({ ...c, ...Object.fromEntries(r.results.map((x) => [x.domain, x])) }));
        pending = pending.filter((d) => !batch.includes(d));
      }
    } catch (err) {
      toast.error(errorMessage(err, "Couldn’t check those websites"));
    } finally {
      // Anything not answered goes back to "not checked".
      setChecks((c) => {
        const next = { ...c };
        for (const d of pending) if (next[d] === "pending") delete next[d];
        return next;
      });
      setChecking(false);
    }
  };

  const createSegment = async () => {
    if (!plan) return;
    if (dirty) {
      // Edited filters: refresh first so you never save a search that finds no one.
      const r = await runPlan(1);
      if (!r) return;
      if (r.total === 0) {
        toast.error("No one matches these filters yet. Loosen one, then save.");
        return;
      }
    }
    setCreating(true);
    try {
      const body = {
        name: plan.name.trim() || asked.slice(0, 80),
        description: plan.description || asked,
        filters: { ...EMPTY_FILTERS, ...plan.filters, site_checks: plan.site_checks },
        persona: plan.persona,
        exclusions: plan.exclusions,
        // A search is a segment of its own, not part of a website's project.
        source: "search" as const,
      };
      const key = JSON.stringify(body);
      const id = savedIcp.current?.key === key ? savedIcp.current.id : (await outbound.createIcp(workspaceId, body)).id;
      savedIcp.current = { key, id };
      await onSegmentReady(id);
    } catch (err) {
      toast.error(errorMessage(err, "Couldn’t save this as a segment"));
    } finally {
      setCreating(false);
    }
  };

  const onQueryKey = (e: KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
      e.preventDefault();
      if (text.trim() && !busy) void runText(text.trim());
    }
  };

  const shown = onlyMatches ? people.filter((p) => p.domain && (checks[p.domain] as SiteCheck | undefined)?.status === "match") : people;
  const companies = groupByCompany(shown);
  const allCompanies = groupByCompany(people);

  const showCompanies = () => {
    setView("companies");
    resultsRef.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  };

  const saveDisabled = !canCreate || creating || !!busy || (!dirty && (result?.total ?? 0) === 0);
  const saveTitle = !canCreate
    ? "You have view-only access"
    : dirty
      ? "Updates the results with your edits, then saves"
      : (result?.total ?? 0) === 0
        ? "No one matches yet"
        : undefined;
  const saveButton = (where: "top" | "bar") => (
    <button
      type="button"
      disabled={saveDisabled}
      title={saveTitle}
      onClick={() => void createSegment()}
      className={cn(
        "inline-flex shrink-0 items-center gap-2 rounded-full bg-[#c8f04a] font-semibold text-[#0f1a12] transition-all hover:bg-[#d4f56a] disabled:cursor-not-allowed disabled:opacity-50",
        where === "top" ? "h-9 px-4 text-[13px]" : "h-11 px-5 text-sm shadow-[0_10px_24px_-10px_rgba(200,240,74,0.7)] hover:-translate-y-px disabled:hover:translate-y-0",
      )}
    >
      {creating || (busy === "refresh" && dirty) ? <Loader2 className="h-4 w-4 animate-spin" /> : where === "top" ? <Save className="h-4 w-4" /> : null}
      {dirty ? "Update & save" : createLabel}
      {where === "bar" ? <ArrowRight className="h-4 w-4" /> : null}
    </button>
  );

  // ------------------------------------------------------------ render

  const stats = summarize(people);

  const banner = (
    <section
      className="relative overflow-hidden rounded-[28px] px-5 pb-6 pt-5 text-white shadow-[0_30px_80px_-40px_rgba(15,40,20,0.8)] sm:px-8"
      style={{
        background:
          "radial-gradient(60% 90% at 100% 0%, rgba(200,240,74,0.22) 0%, transparent 60%), radial-gradient(50% 80% at 0% 100%, rgba(63,143,67,0.45) 0%, transparent 70%), linear-gradient(150deg, #12301c 0%, #0b1a10 60%, #10261a 100%)",
      }}
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-[0.06]"
        style={{ backgroundImage: "linear-gradient(#fff 1px, transparent 1px), linear-gradient(90deg, #fff 1px, transparent 1px)", backgroundSize: "44px 44px" }}
      />
      <div className="relative">
        <div className="flex items-center justify-between gap-3">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-[13px] font-medium text-white/60 transition-colors hover:bg-white/10 hover:text-white"
          >
            <ArrowLeft className="h-4 w-4" /> Start over
          </button>
          <div className="flex items-center gap-2">
            <span className="hidden items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] py-1 pl-1 pr-3 text-[12px] text-white/75 sm:inline-flex">
              <AgentAvatar id="atlas" size="xs" />
              Planned by Atlas
            </span>
            {plan && result ? saveButton("top") : null}
          </div>
        </div>

        <div className="mt-4 flex items-start gap-2 rounded-2xl border border-white/15 bg-white/[0.07] p-1.5 pl-4 backdrop-blur focus-within:border-[#c8f04a]/60">
          <Search className="mt-3 h-4 w-4 shrink-0 text-white/50" />
          <textarea
            aria-label="Your search"
            value={text}
            rows={1}
            maxLength={1000}
            onChange={(e) => setText(e.target.value)}
            onKeyDown={onQueryKey}
            className="[field-sizing:content] max-h-40 min-h-10 flex-1 resize-none bg-transparent py-2.5 text-[15px] leading-relaxed text-white outline-none placeholder:text-white/40"
          />
          <button
            type="button"
            disabled={!text.trim() || !!busy || text.trim() === asked}
            onClick={() => void runText(text.trim())}
            className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-xl bg-[#c8f04a] px-4 text-[13px] font-semibold text-[#0f1a12] transition-all hover:bg-[#d4f56a] active:scale-[0.98] disabled:opacity-40"
          >
            {busy === "plan" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
            Search again
          </button>
        </div>

        {result ? (
          <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
            <div className="rounded-2xl border border-white/10 bg-white/[0.06] p-4 backdrop-blur">
              <p className="text-[11px] font-semibold uppercase tracking-[0.08em] text-white/50">People match</p>
              <p className="mt-1 text-[34px] font-semibold leading-none tracking-[-0.03em] text-[#c8f04a] tabular-nums">
                {result.total.toLocaleString()}
              </p>
              <p className="mt-2 text-[12px] text-white/55">Searching is free. Names unlock when the segment runs.</p>
            </div>
            <button
              type="button"
              onClick={showCompanies}
              disabled={!stats.companies}
              className="group rounded-2xl border border-white/10 bg-white/[0.06] p-4 text-left backdrop-blur transition-colors hover:border-[#c8f04a]/40 hover:bg-white/[0.09] disabled:pointer-events-none"
            >
              <p className="flex items-center justify-between text-[11px] font-semibold uppercase tracking-[0.08em] text-white/50">
                Companies
                {stats.companies ? (
                  <span className="inline-flex items-center gap-1 normal-case tracking-normal text-[#c8f04a]/80 group-hover:text-[#c8f04a]">
                    See all <ArrowRight className="h-3 w-3" />
                  </span>
                ) : null}
              </p>
              <p className="mt-1 text-[34px] font-semibold leading-none tracking-[-0.03em] tabular-nums">{stats.companies}</p>
              <p className="mt-1 text-[11px] text-white/45">In the {people.length.toLocaleString()} people shown</p>
              <SizeBar sizes={stats.sizes} />
            </button>
            <TopList title="Top roles" items={stats.titles} />
            <TopList title="Where they are" items={stats.places} />
          </div>
        ) : null}
      </div>
    </section>
  );

  if (busy === "plan" && !result) {
    return (
      <div ref={rootRef} className="space-y-6">
        {banner}
        <Thinking />
      </div>
    );
  }

  if (failed && !result) {
    return (
      <div ref={rootRef} className="space-y-6">
        {banner}
        <div className="mx-auto max-w-md rounded-[24px] border border-black/[0.06] bg-white px-6 py-10 text-center dark:border-white/[0.08] dark:bg-card">
          <p className="text-[15px] font-semibold text-gray-900 dark:text-foreground">That search didn’t work</p>
          <p className="mt-1.5 text-[13px] text-muted-foreground">{failed}</p>
          <button
            type="button"
            onClick={() => void runText(text.trim() || initialText)}
            className="mt-5 inline-flex h-9 items-center gap-1.5 rounded-full border border-black/[0.08] px-4 text-[13px] font-medium hover:bg-gray-50 dark:border-white/10 dark:hover:bg-white/[0.06]"
          >
            <RotateCcw className="h-3.5 w-3.5" /> Try again
          </button>
        </div>
      </div>
    );
  }

  if (!plan || !result) return null;

  const filterCount = Object.values(plan.filters).reduce((n, v) => n + (v?.length ?? 0), 0);

  return (
    <div ref={rootRef} className="space-y-5">
      {banner}

      <div className={cn("grid items-start gap-5", wide ? "grid-cols-[350px_minmax(0,1fr)]" : "grid-cols-1")}>
        {/* What Atlas understood */}
        <aside
          className={cn(
            "gap-3 [scrollbar-width:thin]",
            wide ? "sticky top-20 flex max-h-[calc(100vh-7rem)] flex-col overflow-y-auto pb-2" : "grid md:grid-cols-2",
          )}
        >
          <div
            className={cn(
              "rounded-[24px] border border-black/[0.06] bg-white p-5 shadow-[0_1px_2px_rgba(16,24,16,0.04)] dark:border-white/[0.08] dark:bg-card",
              !wide && "md:col-span-2",
            )}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="text-[14px] font-semibold text-gray-950 dark:text-foreground">What Atlas understood</p>
                <p className="mt-0.5 text-[12px] text-muted-foreground">{filterCount} filters · edit any, then update</p>
              </div>
              {dirty ? (
                <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-700 ring-1 ring-inset ring-amber-600/15">Edited</span>
              ) : null}
            </div>

            <label className="mt-4 block">
              <span className="text-[11px] font-medium text-gray-500 dark:text-muted-foreground">Segment name</span>
              <input
                value={plan.name}
                onChange={(e) => setPlan({ ...plan, name: e.target.value })}
                className="mt-1.5 h-10 w-full rounded-xl border border-black/[0.08] bg-[#fafaf8] px-3 text-[13px] font-semibold text-gray-950 outline-none transition-colors focus:border-primary/40 focus:bg-white dark:border-white/10 dark:bg-white/[0.03] dark:text-foreground"
              />
            </label>

            <div className={cn(!wide && "grid gap-x-8 md:grid-cols-2")}>
            {GROUPS.map((g) => (
              <div key={g.title} className="mt-5 border-t border-dashed border-gray-200 pt-4 dark:border-border">
                <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400">
                  <g.icon className="h-3.5 w-3.5" /> {g.title}
                </p>
                <div className="mt-3 space-y-3.5">
                  {g.fields.map((f) => (
                    <ChipField
                      key={f.key}
                      label={f.label}
                      values={plan.filters[f.key] ?? []}
                      onChange={(v) => setFilter(f.key, v)}
                      placeholder={f.placeholder}
                      options={f.options}
                      format={f.format}
                    />
                  ))}
                </div>
              </div>
            ))}
            </div>

            {dirty ? (
              <button
                type="button"
                disabled={!!busy}
                onClick={() => void runPlan(1)}
                className="sticky bottom-0 mt-5 inline-flex h-11 w-full items-center justify-center gap-1.5 rounded-xl bg-gray-950 text-[13px] font-semibold text-white shadow-[0_10px_24px_-12px_rgba(0,0,0,0.6)] transition-colors hover:bg-gray-800 disabled:opacity-50 dark:bg-white dark:text-gray-950"
              >
                {busy === "refresh" ? <Loader2 className="h-4 w-4 animate-spin" /> : <RotateCcw className="h-4 w-4" />}
                Update results
              </button>
            ) : null}
          </div>

          <div className={cn("relative overflow-hidden rounded-[24px] border border-[#3f8f43]/20 bg-gradient-to-br from-[#f4fbe8] via-white to-white p-5 dark:border-[#c8f04a]/15 dark:from-[#c8f04a]/[0.07] dark:via-card dark:to-card", !wide && !plan.notes.length && "md:col-span-2")}>
            <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-[#3f8f43] dark:text-[#c8f04a]">
              <ShieldCheck className="h-3.5 w-3.5" /> On their website
            </p>
            <p className="mt-1.5 text-[12px] leading-relaxed text-gray-600 dark:text-muted-foreground">
              Scout reads each company’s site and only reaches out when every check is a clear yes.
            </p>
            <div className="mt-3">
              <ChipField label="Website checks (up to 3)" values={siteChecks} onChange={setSiteChecks} placeholder="e.g. Has a pricing page" />
            </div>
          </div>

          {plan.notes.length ? (
            <div className="rounded-[24px] border border-amber-200/70 bg-amber-50/70 p-5 dark:border-amber-500/20 dark:bg-amber-500/[0.06]">
              <p className="flex items-center gap-1.5 text-[12px] font-semibold text-amber-900 dark:text-amber-200">
                <Info className="h-3.5 w-3.5" /> Worth knowing
              </p>
              <ul className="mt-2 space-y-1.5 text-[12px] leading-relaxed text-amber-900/80 dark:text-amber-100/80">
                {plan.notes.map((n) => (
                  <li key={n} className="flex gap-2">
                    <span className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-amber-500" />
                    {n}
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </aside>

        {/* People */}
        <section ref={resultsRef} className="min-w-0 scroll-mt-20 overflow-hidden rounded-[24px] border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,16,0.04),0_24px_60px_-36px_rgba(16,24,16,0.35)] dark:border-white/[0.08] dark:bg-card">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-100 px-5 py-3.5 dark:border-border">
            <div className="flex items-center gap-3">
              <span className="flex -space-x-1.5">
                {people.slice(0, 4).map((p) => (
                  <Initials key={p.id} person={p} small />
                ))}
              </span>
              <div>
                <p className="text-[14px] font-semibold text-gray-950 dark:text-foreground">
                  {result.total === 0
                    ? "No one matches yet"
                    : view === "companies"
                      ? `${allCompanies.length.toLocaleString()} ${allCompanies.length === 1 ? "company" : "companies"} in ${people.length.toLocaleString()} people`
                      : `Showing ${people.length.toLocaleString()} of ${result.total.toLocaleString()}`}
                </p>
                <p className="text-[12px] text-muted-foreground">
                  {result.total === 0
                    ? "Try removing a filter or widening the company size."
                    : view === "companies"
                      ? "Every company in the people loaded so far. Show more to add companies."
                      : "A sample of who Scout will reach. Nothing is spent yet."}
                </p>
              </div>
            </div>
            {people.length ? (
              <div role="tablist" aria-label="Show results as" className="inline-flex rounded-full bg-gray-100 p-0.5 text-[12px] font-medium dark:bg-white/[0.06]">
                {([
                  ["people", "People", people.length, Users],
                  ["companies", "Companies", allCompanies.length, Building2],
                ] as const).map(([key, label, count, Icon]) => (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={view === key}
                    onClick={() => setView(key)}
                    className={cn(
                      "inline-flex items-center gap-1.5 rounded-full px-3 py-1 transition-all",
                      view === key ? "bg-white text-gray-950 shadow-sm dark:bg-white/[0.12] dark:text-white" : "text-gray-500",
                    )}
                  >
                    <Icon className="h-3.5 w-3.5" /> {label}
                    <span className="tabular-nums text-gray-400">{count.toLocaleString()}</span>
                  </button>
                ))}
              </div>
            ) : null}
            {siteChecks.length && people.length ? (
              <div className="flex flex-wrap items-center gap-2">
                {checkedCount > 0 ? (
                  <div role="tablist" className="inline-flex rounded-full bg-gray-100 p-0.5 text-[12px] font-medium dark:bg-white/[0.06]">
                    {[
                      [false, `All ${people.length}`],
                      [true, `Matches ${matchCount}`],
                    ].map(([on, label]) => (
                      <button
                        key={String(on)}
                        type="button"
                        role="tab"
                        aria-selected={onlyMatches === on}
                        onClick={() => setOnlyMatches(on as boolean)}
                        className={cn(
                          "rounded-full px-3 py-1 transition-all",
                          onlyMatches === on ? "bg-white text-gray-950 shadow-sm dark:bg-white/[0.12] dark:text-white" : "text-gray-500",
                        )}
                      >
                        {label as string}
                      </button>
                    ))}
                  </div>
                ) : null}
                {uncheckedDomains.length ? (
                  <button
                    type="button"
                    disabled={checking}
                    onClick={() => void checkWebsites()}
                    className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gray-950 px-4 text-[12px] font-semibold text-white shadow-[0_8px_18px_-10px_rgba(0,0,0,0.7)] transition-all hover:bg-gray-800 disabled:opacity-60 dark:bg-[#c8f04a] dark:text-[#0f1a12]"
                  >
                    {checking ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <ShieldCheck className="h-3.5 w-3.5 text-[#c8f04a] dark:text-[#0f1a12]" />}
                    Check {uncheckedDomains.length} {uncheckedDomains.length === 1 ? "website" : "websites"}
                    <span className="rounded-full bg-white/15 px-1.5 py-px text-[11px] dark:bg-black/10">{checkCost} credits</span>
                  </button>
                ) : null}
              </div>
            ) : null}
          </div>

          {busy === "refresh" ? (
            <div className="flex items-center justify-center gap-2 py-24 text-[13px] text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin" /> Updating results…
            </div>
          ) : shown.length === 0 ? (
            <div className="px-6 py-20 text-center text-[13px] text-muted-foreground">
              {onlyMatches ? "No checked company matches yet. Check more websites or load more people." : "No people to show."}
            </div>
          ) : view === "companies" ? (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-sm">
                <thead>
                  <tr className="bg-[#fafaf8] text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400 dark:bg-white/[0.02]">
                    <th className="px-5 py-2.5">Company</th>
                    <th className="px-3 py-2.5">Size</th>
                    <th className="px-3 py-2.5">Location</th>
                    <th className="px-3 py-2.5">People here</th>
                    {siteChecks.length ? <th className="px-5 py-2.5 text-right">Website check</th> : <th className="w-10" />}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-border">
                  {companies.map((g) => {
                    const c = g.domain ? (checks[g.domain] as SiteCheck | undefined) : undefined;
                    const open = openCompany === g.key;
                    const titles = [...new Set(g.people.map((x) => x.title).filter(Boolean))];
                    return (
                      <CompanyRow
                        key={g.key}
                        group={g}
                        open={open}
                        dim={c?.status === "no_match"}
                        titles={titles}
                        check={siteChecks.length ? (g.domain ? <SiteBadge check={checks[g.domain]} /> : <span className="text-[12px] text-gray-400">Checked when found</span>) : null}
                        onToggle={() => setOpenCompany(open ? null : g.key)}
                      />
                    );
                  })}
                </tbody>
              </table>
            </div>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <thead>
                  <tr className="bg-[#fafaf8] text-left text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-400 dark:bg-white/[0.02]">
                    <th className="px-5 py-2.5">Person</th>
                    <th className="px-3 py-2.5">Company</th>
                    <th className="px-3 py-2.5">Size</th>
                    <th className="px-3 py-2.5">Location</th>
                    {siteChecks.length ? <th className="px-5 py-2.5 text-right">Website check</th> : null}
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-border">
                  {shown.map((p) => {
                    const c = checks[p.domain] as SiteCheck | undefined;
                    return (
                      <tr
                        key={p.id}
                        className={cn(
                          "group transition-colors hover:bg-[#fafbf7] dark:hover:bg-white/[0.02]",
                          c?.status === "no_match" && "opacity-55",
                        )}
                      >
                        <td className="px-5 py-3.5">
                          <div className="flex items-center gap-3">
                            <Initials person={p} />
                            <div className="min-w-0">
                              <p className="truncate font-semibold text-gray-950 dark:text-foreground">
                                {p.first_name} <span className="font-medium text-gray-400">{p.last_name}</span>
                              </p>
                              <p className="truncate text-[12px] text-muted-foreground">{p.title || "—"}</p>
                            </div>
                          </div>
                        </td>
                        <td className="px-3 py-3.5">
                          <div className="flex items-center gap-2.5">
                            <CompanyTile name={p.company} />
                            <div className="min-w-0">
                              <p className="truncate font-medium text-gray-900 dark:text-foreground">{p.company || "—"}</p>
                              <p className="truncate text-[12px] text-muted-foreground">
                                {p.domain ? (
                                  <a
                                    href={`https://${p.domain}`}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="hover:text-gray-900 hover:underline dark:hover:text-foreground"
                                  >
                                    {p.domain}
                                  </a>
                                ) : null}
                                {p.domain && p.industry ? " · " : null}
                                {p.industry}
                              </p>
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3.5 text-[13px] tabular-nums text-gray-600 dark:text-muted-foreground">
                          {p.employees ? `${p.employees.toLocaleString()}` : "—"}
                        </td>
                        <td className="px-3 py-3.5">
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-[13px] text-gray-600 dark:text-muted-foreground">
                            <MapPin className="h-3.5 w-3.5 text-gray-300" />
                            {p.location || "—"}
                          </span>
                        </td>
                        {siteChecks.length ? (
                          <td className="whitespace-nowrap px-5 py-3.5 text-right">
                            {p.domain ? <SiteBadge check={checks[p.domain]} /> : <span className="text-[12px] text-gray-400">Checked when found</span>}
                          </td>
                        ) : null}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          {result.has_more && busy !== "refresh" ? (
            <div className="border-t border-gray-100 p-3 text-center dark:border-border">
              <button
                type="button"
                disabled={!!busy || dirty}
                onClick={() => void runPlan(result.page + 1)}
                title={dirty ? "Update results first" : undefined}
                className="inline-flex h-9 items-center gap-1.5 rounded-full border border-black/[0.07] px-4 text-[13px] font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:opacity-50 dark:border-white/10 dark:text-foreground dark:hover:bg-white/[0.06]"
              >
                {busy === "more" ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
                Show {Math.min(result.per_page, result.total - people.length).toLocaleString()} more
              </button>
            </div>
          ) : null}
        </section>
      </div>

      {/* Hand-off */}
      <div className="sticky bottom-5 z-20">
        <div className="flex items-center justify-between gap-3 rounded-[22px] border border-white/10 bg-[#0f1a12]/95 px-5 py-3.5 text-white shadow-[0_24px_60px_-20px_rgba(15,26,18,0.7)] backdrop-blur">
          <div className="flex min-w-0 items-center gap-3">
            <span className="flex -space-x-2">
              {(["scout", "quill", "relay"] as AgentId[]).map((id) => (
                <AgentAvatar key={id} id={id} size="sm" className="ring-2 ring-[#0f1a12]" />
              ))}
            </span>
            <p className="min-w-0 text-[13px] text-white/70">
              <span className="font-semibold text-white">Happy with who you see?</span>
              {wide ? (
                <>
                  {" "}
                  Scout keeps finding people like these{siteChecks.length ? " and checks every website" : ""}, Quill writes, Relay sends.
                </>
              ) : null}
            </p>
          </div>
          {saveButton("bar")}
        </div>
      </div>
    </div>
  );
}
