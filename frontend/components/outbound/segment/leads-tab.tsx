/**
 * Leads tab: who this segment reaches, by company or by person, with a
 * breakdown by country and company size on top.
 */
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import {
  Ban,
  Building2,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  Globe,
  MapPin,
  Search,
  SlidersHorizontal,
  Users,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { SectionLoader } from "@/components/ui/loader";
import { AGENTS, AgentAvatar, type AgentId } from "@/components/outbound/agents";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { STAGE_LABEL, outbound, type Campaign, type CampaignLeadStage, type SegmentInsights } from "@/lib/outbound";
import { BarRow, Country, Segmented, card, label } from "./shared";

/** The pipeline grouped by the agent doing the work. */
const PHASES: { key: string; label: string; agent?: AgentId; stages: CampaignLeadStage[] }[] = [
  { key: "all", label: "All", stages: [] },
  { key: "research", label: "Researching", agent: "scout", stages: ["sourced", "enriched", "verified"] },
  { key: "writing", label: "Writing", agent: "quill", stages: ["drafted"] },
  { key: "sending", label: "In sequence", agent: "relay", stages: ["enrolled", "finished"] },
  { key: "replied", label: "Replied", agent: "echo", stages: ["replied", "interested", "meeting", "not_interested"] },
  { key: "issues", label: "Issues", agent: "atlas", stages: ["bounced", "skipped", "failed"] },
  { key: "stopped", label: "Do not contact", stages: ["unsubscribed", "excluded"] },
];

const STAGE_AGENT: Record<CampaignLeadStage, AgentId> = {
  sourced: "scout",
  enriched: "scout",
  verified: "scout",
  drafted: "quill",
  enrolled: "relay",
  finished: "relay",
  bounced: "relay",
  replied: "echo",
  interested: "echo",
  meeting: "echo",
  not_interested: "echo",
  skipped: "atlas",
  failed: "atlas",
  unsubscribed: "relay",
  excluded: "atlas",
};

const STAGE_DOT: Partial<Record<CampaignLeadStage, string>> = {
  replied: "bg-emerald-500",
  interested: "bg-emerald-500",
  meeting: "bg-emerald-500",
  enrolled: "bg-sky-500",
  drafted: "bg-violet-500",
  bounced: "bg-red-500",
  failed: "bg-red-500",
  not_interested: "bg-gray-400",
  skipped: "bg-gray-300",
  finished: "bg-gray-400",
  unsubscribed: "bg-amber-500",
  excluded: "bg-red-300",
};

function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function useDebounced(value: string, ms = 300) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value.trim()), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}

function SearchBox({ value, onChange, placeholder }: { value: string; onChange: (v: string) => void; placeholder: string }) {
  return (
    <div className="relative w-full sm:w-60">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
      <input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-9 w-full rounded-xl border border-gray-200/80 bg-white pl-8 pr-3 text-xs shadow-sm outline-none transition-shadow placeholder:text-gray-400 focus:border-primary/40 focus:ring-4 focus:ring-primary/10 dark:border-border dark:bg-card"
      />
    </div>
  );
}

function Pager({ page, hasPrev, hasNext, onPage }: { page: number; hasPrev: boolean; hasNext: boolean; onPage: (p: number) => void }) {
  if (!hasPrev && !hasNext) return null;
  const btn =
    "flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-gray-100 disabled:opacity-40 dark:hover:bg-muted";
  return (
    <div className="flex items-center justify-between gap-2 border-t border-gray-100 px-4 py-2.5 text-xs text-muted-foreground dark:border-border">
      <span>Page {page}</span>
      <div className="flex items-center gap-1">
        <button type="button" disabled={!hasPrev} onClick={() => onPage(page - 1)} className={btn} aria-label="Previous page">
          <ChevronLeft className="h-4 w-4" />
        </button>
        <button type="button" disabled={!hasNext} onClick={() => onPage(page + 1)} className={btn} aria-label="Next page">
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>
    </div>
  );
}

function Breakdown({ insights }: { insights?: SegmentInsights }) {
  const geo = insights?.geography ?? [];
  const sizes = insights?.company_size ?? [];
  const geoMax = Math.max(0, ...geo.map((g) => g.count));
  const sizeMax = Math.max(0, ...sizes.map((g) => g.count));
  return (
    <div>
      <p className={cn(label, "mb-2")}>Segment breakdown</p>
      <div className="grid gap-3 md:grid-cols-2">
        <div className={cn(card, "p-4")}>
          <p className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-gray-600 dark:text-muted-foreground">
            <MapPin className="h-3.5 w-3.5" /> People by country
          </p>
          {!insights ? (
            <p className="py-3 text-xs text-muted-foreground">Loading…</p>
          ) : geo.length ? (
            geo.map((g) => <BarRow key={g.key} name={<Country name={g.key} />} value={g.count} max={geoMax} />)
          ) : (
            <p className="py-3 text-xs text-muted-foreground">Shows once Scout unlocks the first people.</p>
          )}
        </div>
        <div className={cn(card, "p-4")}>
          <p className="mb-2 flex items-center gap-1.5 text-[13px] font-medium text-gray-600 dark:text-muted-foreground">
            <Users className="h-3.5 w-3.5" /> Companies by size
          </p>
          {!insights ? (
            <p className="py-3 text-xs text-muted-foreground">Loading…</p>
          ) : sizes.length ? (
            sizes.map((g) => <BarRow key={g.key} name={g.key} value={g.count} max={sizeMax} />)
          ) : (
            <p className="py-3 text-xs text-muted-foreground">Shows once Scout unlocks the first people.</p>
          )}
        </div>
      </div>
    </div>
  );
}

function CompaniesTable({ workspaceId: ws, campaignId }: { workspaceId: string; campaignId: string }) {
  const [query, setQuery] = useState("");
  const q = useDebounced(query);
  const [page, setPage] = useState(1);
  const { data, isLoading } = useSWR(
    ["outbound-campaign-companies", ws, campaignId, q, page],
    () => outbound.listCampaignCompanies(ws, campaignId, { q, page }),
    { keepPreviousData: true, refreshInterval: 60000 },
  );
  return (
    <>
      <div className="mb-3 flex justify-end">
        <SearchBox
          value={query}
          onChange={(v) => {
            setQuery(v);
            setPage(1);
          }}
          placeholder="Search company, domain or industry…"
        />
      </div>
      <div className={cn(card, "overflow-hidden")}>
        {isLoading && !data ? (
          <div className="py-10">
            <SectionLoader />
          </div>
        ) : !data?.results.length ? (
          <p className="px-5 py-12 text-center text-sm text-muted-foreground">
            {q ? "No companies match." : "No companies yet. They show up as Scout unlocks people."}
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[760px] text-[13px]">
                <thead>
                  <tr className="border-b border-gray-100 text-left dark:border-border">
                    <th className={cn(label, "px-4 py-2.5")}>Name</th>
                    <th className={cn(label, "px-3 py-2.5")}>Domain</th>
                    <th className={cn(label, "px-3 py-2.5")}>Description</th>
                    <th className={cn(label, "px-3 py-2.5")}>Country</th>
                    <th className={cn(label, "px-3 py-2.5")}>Size</th>
                    <th className={cn(label, "px-3 py-2.5")}>Industry</th>
                    <th className={cn(label, "px-4 py-2.5 text-right")}>People</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-border">
                  {data.results.map((c) => (
                    <tr key={c.id} className="transition-colors hover:bg-gray-50/70 dark:hover:bg-muted/30">
                      <td className="max-w-[12rem] px-4 py-2.5">
                        <Link
                          href={workspacePath(ws, `/accounts/${c.id}`)}
                          className="block truncate font-medium text-gray-950 hover:text-primary dark:text-foreground"
                        >
                          {c.name || "—"}
                        </Link>
                      </td>
                      <td className="px-3 py-2.5">
                        {c.domain ? (
                          <a
                            href={`https://${c.domain}`}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 text-gray-700 hover:underline dark:text-foreground"
                          >
                            <Globe className="h-3.5 w-3.5 text-gray-400" />
                            {c.domain}
                          </a>
                        ) : (
                          <span className="text-gray-300">—</span>
                        )}
                      </td>
                      <td className="max-w-[16rem] px-3 py-2.5 text-gray-600 dark:text-muted-foreground">
                        <span className="line-clamp-1" title={c.description}>
                          {c.description || "—"}
                        </span>
                      </td>
                      <td className="px-3 py-2.5 text-gray-700 dark:text-foreground">
                        <Country name={c.country} short />
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-gray-700 dark:text-foreground">{c.company_size || "—"}</td>
                      <td className="max-w-[12rem] px-3 py-2.5 text-gray-600 dark:text-muted-foreground">
                        <span className="line-clamp-1" title={c.industry}>
                          {c.industry || "—"}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right tabular-nums text-gray-700 dark:text-foreground">{c.people}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <Pager page={page} hasPrev={page > 1} hasNext={Boolean(data.next)} onPage={setPage} />
          </>
        )}
      </div>
    </>
  );
}

function PeopleTable({ workspaceId: ws, campaignId }: { workspaceId: string; campaignId: string }) {
  const router = useRouter();
  const [phase, setPhase] = useState("all");
  const [stage, setStage] = useState<"all" | CampaignLeadStage>("all");
  const [query, setQuery] = useState("");
  const q = useDebounced(query);
  const [page, setPage] = useState(1);
  const phaseDef = PHASES.find((p) => p.key === phase) ?? PHASES[0];
  const stageParam = stage !== "all" ? stage : phaseDef.stages.join(",");
  const { data: leads, isLoading } = useSWR(
    ["outbound-campaign-leads", ws, campaignId, stageParam, q, page],
    () => outbound.listCampaignLeads(ws, campaignId, { stage: stageParam, q, page }),
    { keepPreviousData: true, refreshInterval: 30000 },
  );
  const stageCounts: Partial<Record<CampaignLeadStage, number>> = leads?.stage_counts ?? {};
  const total = Object.values(stageCounts).reduce((t: number, v) => t + (v ?? 0), 0);
  const filtered = phase !== "all" || stage !== "all" || Boolean(q);
  const reset = () => {
    setPhase("all");
    setStage("all");
    setQuery("");
    setPage(1);
  };

  return (
    <>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="inline-flex flex-wrap rounded-xl border border-gray-200/80 bg-white p-1 shadow-sm dark:border-border dark:bg-card">
          {PHASES.map((ph) => {
            const n = ph.stages.length ? ph.stages.reduce((t, st) => t + (stageCounts[st] ?? 0), 0) : total;
            const active = phase === ph.key;
            return (
              <button
                key={ph.key}
                type="button"
                onClick={() => {
                  setPhase(ph.key);
                  setStage("all");
                  setPage(1);
                }}
                className={cn(
                  "inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-all",
                  active
                    ? "bg-gray-900 text-white shadow-sm dark:bg-white dark:text-gray-900"
                    : "text-gray-600 hover:bg-gray-50 hover:text-gray-950 dark:text-muted-foreground dark:hover:bg-muted",
                )}
              >
                {ph.agent ? <AgentAvatar id={ph.agent} size="xs" /> : null}
                {ph.label}
                <span
                  className={cn(
                    "min-w-[18px] rounded-full px-1.5 text-[10px] tabular-nums",
                    active ? "bg-white/15 text-white dark:bg-gray-900/10 dark:text-gray-900" : "bg-gray-100 text-gray-500 dark:bg-muted",
                  )}
                >
                  {leads ? n : "–"}
                </span>
              </button>
            );
          })}
        </div>

        {phaseDef.stages.length > 1 ? (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                type="button"
                className={cn(
                  "inline-flex h-9 items-center gap-2 rounded-xl border bg-white px-3 text-xs font-medium shadow-sm transition-colors hover:bg-gray-50 dark:bg-card dark:hover:bg-muted",
                  stage !== "all" ? "border-primary/40 text-gray-950 dark:text-foreground" : "border-gray-200/80 text-gray-600 dark:border-border",
                )}
              >
                {stage !== "all" ? (
                  <span className={cn("h-2 w-2 rounded-full", STAGE_DOT[stage] ?? "bg-gray-300")} />
                ) : (
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                )}
                {stage !== "all" ? STAGE_LABEL[stage] : "Any stage"}
                <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="start" className="w-52 rounded-xl p-1.5">
              <DropdownMenuItem
                onSelect={() => {
                  setStage("all");
                  setPage(1);
                }}
                className="flex items-center gap-2 rounded-lg text-xs"
              >
                <span className="h-2 w-2 rounded-full border border-gray-300" />
                Any stage
                {stage === "all" ? <Check className="ml-auto h-3.5 w-3.5 text-primary" /> : null}
              </DropdownMenuItem>
              <div className="my-1 h-px bg-gray-100 dark:bg-border" />
              {phaseDef.stages.map((st) => (
                <DropdownMenuItem
                  key={st}
                  onSelect={() => {
                    setStage(st);
                    setPage(1);
                  }}
                  className="flex items-center gap-2 rounded-lg text-xs"
                >
                  <span className={cn("h-2 w-2 rounded-full", STAGE_DOT[st] ?? "bg-gray-300")} />
                  {STAGE_LABEL[st]}
                  <span className="ml-auto tabular-nums text-gray-400">{stageCounts[st] ?? 0}</span>
                  {stage === st ? <Check className="h-3.5 w-3.5 text-primary" /> : null}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        ) : null}

        <div className="ml-auto w-full sm:w-auto">
          <SearchBox
            value={query}
            onChange={(v) => {
              setQuery(v);
              setPage(1);
            }}
            placeholder="Search name, company or title…"
          />
        </div>
      </div>

      {filtered ? (
        <div className="-mt-1 mb-3 flex items-center gap-2 text-xs text-muted-foreground">
          Showing {(leads?.count ?? 0).toLocaleString()} {leads?.count === 1 ? "person" : "people"}
          <button
            type="button"
            onClick={reset}
            className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-primary hover:bg-primary/10"
          >
            <X className="h-3 w-3" /> Clear filters
          </button>
        </div>
      ) : null}

      <div className={cn(card, "overflow-hidden")}>
        {isLoading && !leads ? (
          <div className="py-10">
            <SectionLoader />
          </div>
        ) : !leads?.results?.length ? (
          <p className="px-5 py-12 text-center text-sm text-muted-foreground">
            {filtered ? "No one matches these filters." : "No one yet."}
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full min-w-[640px] text-[13px]">
                <thead>
                  <tr className="border-b border-gray-100 text-left dark:border-border">
                    <th className={cn(label, "px-4 py-2.5")}>Person</th>
                    <th className={cn(label, "px-3 py-2.5")}>Company</th>
                    <th className={cn(label, "px-3 py-2.5")}>Country</th>
                    <th className={cn(label, "px-3 py-2.5")}>Size</th>
                    <th className={cn(label, "px-4 py-2.5")}>Stage</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-gray-100 dark:divide-border">
                  {leads.results.map((l) => {
                    const owner = STAGE_AGENT[l.stage] ?? "atlas";
                    return (
                      <tr key={l.id} className="align-top transition-colors hover:bg-gray-50/70 dark:hover:bg-muted/30">
                        <td className="px-4 py-3">
                          {l.lead_id ? (
                            <Link
                              className="font-medium text-gray-950 hover:text-primary dark:text-foreground"
                              href={`${workspacePath(ws, `/leads/${l.lead_id}`)}?returnTo=${encodeURIComponent(router.asPath)}`}
                            >
                              {l.name || "—"}
                            </Link>
                          ) : (
                            <span className="font-medium text-gray-950 dark:text-foreground">{l.name || "—"}</span>
                          )}
                          {l.title ? <p className="text-xs text-muted-foreground">{l.title}</p> : null}
                          {l.personalization?.opener ? (
                            <p className="mt-1.5 flex max-w-md items-start gap-1.5 text-xs text-gray-600 dark:text-muted-foreground">
                              <AgentAvatar id="quill" size="xs" className="mt-px" />
                              <span className="line-clamp-2 italic">“{l.personalization.opener}”</span>
                            </p>
                          ) : null}
                        </td>
                        <td className="px-3 py-3">
                          <p className="text-gray-800 dark:text-foreground">{l.company || "—"}</p>
                          {l.domain ? <p className="text-xs text-muted-foreground">{l.domain}</p> : null}
                        </td>
                        <td className="px-3 py-3 text-gray-700 dark:text-foreground">
                          <Country name={l.country ?? ""} short />
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 tabular-nums text-gray-700 dark:text-foreground">{l.company_size || "—"}</td>
                        <td className="px-4 py-3">
                          <span className="inline-flex items-center gap-1.5 whitespace-nowrap text-xs font-medium text-gray-700 dark:text-foreground">
                            <span className={cn("h-1.5 w-1.5 rounded-full", STAGE_DOT[l.stage] ?? "bg-gray-300")} />
                            {STAGE_LABEL[l.stage] ?? l.stage}
                          </span>
                          <p className="mt-0.5 whitespace-nowrap text-[11px] text-muted-foreground" title={l.updated_at ? new Date(l.updated_at).toLocaleString() : undefined}>
                            <span className={AGENTS[owner].text}>{AGENTS[owner].name}</span> · {timeAgo(l.updated_at)}
                          </p>
                          {l.error ? (
                            <p
                              className={cn(
                                "mt-1 max-w-[14rem] text-[11px]",
                                ["skipped", "unsubscribed", "excluded"].includes(l.stage) ? "text-muted-foreground" : "text-red-600",
                              )}
                            >
                              {l.error}
                            </p>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
            <Pager page={page} hasPrev={page > 1} hasNext={Boolean(leads.next)} onPage={setPage} />
          </>
        )}
      </div>
    </>
  );
}

export function LeadsTab({
  workspaceId,
  campaign,
  insights,
}: {
  workspaceId: string;
  campaign: Campaign;
  insights?: SegmentInsights;
}) {
  const [view, setView] = useState<"companies" | "people">("people");
  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <Segmented<"companies" | "people">
          value={view}
          onChange={setView}
          items={[
            { key: "companies", label: "Companies", icon: <Building2 />, count: insights?.companies },
            { key: "people", label: "People", icon: <Users />, count: insights?.people },
          ]}
        />
        <Link
          href={workspacePath(workspaceId, "/leads/do-not-contact")}
          className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-gray-900 dark:hover:text-foreground"
        >
          <Ban className="h-3.5 w-3.5" /> Do-not-contact list
        </Link>
      </div>
      <Breakdown insights={insights} />
      {view === "companies" ? (
        <CompaniesTable workspaceId={workspaceId} campaignId={campaign.id} />
      ) : (
        <PeopleTable workspaceId={workspaceId} campaignId={campaign.id} />
      )}
    </div>
  );
}
