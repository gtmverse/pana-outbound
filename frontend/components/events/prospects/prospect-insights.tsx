import { useMemo } from "react";
import { ArrowRight, ChevronRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import {
  EVIDENCE_KIND_LABELS,
  compareRelevance,
  countPerDay,
  evidenceKindOf,
  evidenceTierOf,
  fitBandOf,
  seniorityOf,
  type EvidenceKind,
  type EvidenceTier,
  type ProspectCompany,
  type ProspectContact,
} from "@/lib/eventProspects";
import { AvatarStack, CompanyLogo, ProspectAvatar, fitTone } from "./prospect-ui";

export type PeoplePreset = {
  fit?: string[];
  status?: string;
  company?: string;
  tier?: string[];
  sort?: "relevance" | "fit";
};

const pct = (n: number, total: number) => (total ? Math.round((n / total) * 100) : 0);
const plural = (n: number, one: string, many: string) => `${n} ${n === 1 ? one : many}`;

const TIER_COLOR: Record<EvidenceTier, string> = {
  confirmed: "bg-emerald-500",
  signal: "bg-amber-400",
  fit: "bg-gray-300 dark:bg-gray-600",
};

function Panel({
  title,
  sub,
  action,
  children,
  className,
}: {
  title: string;
  sub?: string;
  action?: React.ReactNode;
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <section
      className={cn(
        "flex min-w-0 flex-col gap-4 rounded-xl border border-gray-200/90 bg-white p-5 shadow-2xs dark:border-gray-800 dark:bg-gray-950",
        className,
      )}
    >
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
          {sub ? <p className="mt-0.5 text-xs text-gray-500">{sub}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

const MEET_FIRST_LIMIT = 6;

function LinkButton({ onClick, children }: { onClick: () => void; children: React.ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-primary hover:underline"
    >
      {children} <ArrowRight className="h-3 w-3" />
    </button>
  );
}

/** One segmented bar with a legend underneath. */
function SegmentBar({ parts }: { parts: { label: string; value: number; className: string }[] }) {
  const total = parts.reduce((s, p) => s + p.value, 0);
  return (
    <div className="space-y-2">
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
        {parts.map((p) =>
          p.value ? <span key={p.label} className={p.className} style={{ flex: p.value }} title={`${p.label}: ${p.value}`} /> : null,
        )}
        {total === 0 ? <span className="flex-1" /> : null}
      </div>
      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-gray-500">
        {parts.map((p) => (
          <span key={p.label} className="inline-flex items-center gap-1.5">
            <i className={cn("h-2 w-2 rounded-full", p.className)} />
            <span className="tabular-nums text-gray-700 dark:text-gray-300">{p.value}</span> {p.label}
          </span>
        ))}
      </div>
    </div>
  );
}

function Tile({
  label,
  value,
  caption,
  onClick,
  children,
}: {
  label: string;
  value: number;
  caption: string;
  onClick?: () => void;
  children: React.ReactNode;
}) {
  return (
    <div className="flex min-w-0 flex-col gap-3 p-5">
      <div className="flex items-center justify-between gap-2">
        <p className="text-xs font-medium text-gray-500">{label}</p>
        {onClick ? (
          <button
            type="button"
            onClick={onClick}
            aria-label={`See ${label.toLowerCase()}`}
            className="rounded-md p-1 text-gray-400 transition-colors hover:bg-gray-100 hover:text-gray-700 dark:hover:bg-gray-800"
          >
            <ChevronRight className="h-4 w-4" />
          </button>
        ) : null}
      </div>
      <div className="flex items-baseline gap-2">
        <span className="text-3xl font-semibold leading-none tracking-tight tabular-nums text-gray-900 dark:text-gray-100">
          {value}
        </span>
        <span className="text-sm text-gray-500">{caption}</span>
      </div>
      {children}
    </div>
  );
}

function BuzzChart({ dates }: { dates: string[] }) {
  const days = 21;
  const buckets = useMemo(() => countPerDay(dates, days), [dates]);
  const total = buckets.reduce((sum, b) => sum + b.count, 0);
  const lastWeek = buckets.slice(-7).reduce((s, b) => s + b.count, 0);
  const weekBefore = buckets.slice(-14, -7).reduce((s, b) => s + b.count, 0);
  const peak = Math.max(...buckets.map((b) => b.count));
  const busiest = buckets.reduce((best, b) => (b.count > best.count ? b : best), buckets[0]);
  const max = Math.max(2, peak + (peak % 2));
  const W = 360;
  const H = 132;
  const x0 = 22;
  const x1 = 356;
  const y0 = 8;
  const y1 = 104;
  const bw = (x1 - x0) / days;
  const y = (v: number) => y1 - (v / max) * (y1 - y0);
  const fmt = (d: Date) => d.toLocaleDateString("en-GB", { month: "short", day: "numeric" });

  const trend =
    total === 0
      ? "No posts yet. People tend to post more as the event gets closer."
      : lastWeek > weekBefore
        ? `Picking up: ${lastWeek} posts this week, up from ${weekBefore} the week before.`
        : lastWeek < weekBefore
          ? `Quieter: ${lastWeek} posts this week, down from ${weekBefore} the week before.`
          : `Steady: ${lastWeek} posts this week.`;

  return (
    <Panel title="Event buzz" sub={trend} className="lg:col-span-2">
      {total === 0 ? (
        <div className="flex flex-1 items-center justify-center rounded-lg border border-dashed border-gray-200 py-10 text-xs text-gray-400 dark:border-gray-800">
          Nothing in the last {days} days
        </div>
      ) : (
        <svg viewBox={`0 0 ${W} ${H}`} className="h-auto w-full" role="img" aria-label={`Posts per day about the event, last ${days} days`}>
          {[0, max / 2, max].map((v) => (
            <g key={v}>
              <line x1={x0} x2={x1} y1={y(v)} y2={y(v)} className="stroke-gray-100 dark:stroke-gray-800" strokeWidth={1} />
              <text x={x0 - 6} y={y(v) + 3.5} textAnchor="end" fontSize={9} className="fill-gray-400">
                {v}
              </text>
            </g>
          ))}
          {buckets.map((b, i) => (
            <rect
              key={i}
              x={x0 + i * bw + 1.5}
              y={y(b.count)}
              width={bw - 3}
              height={Math.max(y1 - y(b.count), 0)}
              rx={2}
              className={i === days - 1 ? "fill-primary" : "fill-primary/30 dark:fill-primary/40"}
            >
              <title>{`${fmt(b.date)}: ${plural(b.count, "post", "posts")}`}</title>
            </rect>
          ))}
          {[0, 10, days - 1].map((i) => (
            <text
              key={i}
              x={i === 0 ? x0 : i === days - 1 ? x1 : x0 + i * bw + bw / 2}
              y={H - 6}
              textAnchor={i === 0 ? "start" : i === days - 1 ? "end" : "middle"}
              fontSize={9}
              className="fill-gray-400"
            >
              {i === days - 1 ? "Today" : fmt(buckets[i].date)}
            </text>
          ))}
        </svg>
      )}
      {total > 0 ? (
        <dl className="mt-auto grid grid-cols-3 divide-x divide-gray-100 rounded-lg bg-gray-50/80 py-2.5 text-center dark:divide-gray-800 dark:bg-gray-900/60">
          {[
            ["Last 21 days", plural(total, "post", "posts")],
            ["This week", plural(lastWeek, "post", "posts")],
            ["Busiest day", fmt(busiest.date)],
          ].map(([label, value]) => (
            <div key={label} className="px-2">
              <dt className="text-[11px] text-gray-500">{label}</dt>
              <dd className="mt-0.5 text-sm font-semibold tabular-nums text-gray-900 dark:text-gray-100">{value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
    </Panel>
  );
}

export function ProspectInsights({
  contacts,
  companies,
  signalDates,
  onShowPeople,
  onShowCompanies,
  onOpenPerson,
}: {
  contacts: ProspectContact[];
  companies: ProspectCompany[];
  signalDates: string[];
  onShowPeople: (preset?: PeoplePreset) => void;
  onShowCompanies: () => void;
  onOpenPerson?: (c: ProspectContact) => void;
}) {
  const s = useMemo(() => {
    const n = contacts.length;
    const tiers = { confirmed: 0, signal: 0, fit: 0 };
    contacts.forEach((c) => (tiers[evidenceTierOf(c)] += 1));
    const senior = contacts.filter((c) => ["executive", "director"].includes(seniorityOf(c.title))).length;
    const leads = contacts.filter((c) => c.contactStatus === "lead").length;
    const revealed = contacts.filter((c) => ["unlocked", "enriching", "failed"].includes(c.contactStatus)).length;
    const strongNewList = contacts
      .filter((c) => fitBandOf(c.fit) === "strong" && c.contactStatus === "hidden")
      .sort(compareRelevance);
    const strong = contacts.filter((c) => fitBandOf(c.fit) === "strong").length;

    const participants = companies.filter((c) => c.source === "exhibitor" || c.source === "sponsor").length;
    const icpCompanies = companies.filter((c) => c.matchTags.length > 0 && !c.excludedReason).length;

    const kinds = new Map<EvidenceKind, { count: number; tier: EvidenceTier }>();
    contacts.forEach((c) => {
      const kind = evidenceKindOf(c);
      const prev = kinds.get(kind);
      kinds.set(kind, { count: (prev?.count ?? 0) + 1, tier: prev?.tier ?? evidenceTierOf(c) });
    });
    const evidence = [...kinds.entries()].map(([kind, v]) => ({ kind, ...v })).sort((a, b) => b.count - a.count);

    const bands = { strong: 0, partial: 0, weak: 0, unscored: 0 };
    contacts.forEach((c) => (bands[fitBandOf(c.fit)] += 1));

    // Best fits first, but never leave the list short: weaker fits fill the rest
    // (their score shows in grey, so the difference stays visible).
    const notLeads = contacts.filter((c) => c.contactStatus !== "lead");
    const meetFirst = [...notLeads]
      .sort((a, b) => (b.fit ?? -1) - (a.fit ?? -1) || compareRelevance(a, b))
      .slice(0, MEET_FIRST_LIMIT);
    const meetFirstTotal = notLeads.length;

    const topCompanies = companies
      .filter((c) => c.contactCount > 0 && !c.excludedReason)
      .sort((a, b) => b.contactCount - a.contactCount)
      .slice(0, 5);

    return { n, tiers, senior, leads, revealed, strongNewList, strong, participants, icpCompanies, evidence, bands, meetFirst, meetFirstTotal, topCompanies };
  }, [contacts, companies]);

  const C = companies.length;
  const toReview = s.n - s.leads - s.revealed;

  const summary =
    s.n === 0
      ? `${plural(C, "company is", "companies are")} linked to the event so far. People will show up here as we find them.`
      : `${plural(s.n, "person", "people")} from ${plural(C, "company", "companies")} look likely to attend. ` +
        `${s.tiers.confirmed} ${s.tiers.confirmed === 1 ? "has" : "have"} confirmed, and ${s.strong} ${s.strong === 1 ? "is a" : "are a"} strong fit for your ICP.`;

  const bandRows: { key: keyof typeof s.bands; label: string; className: string }[] = [
    { key: "strong", label: "Strong", className: "bg-emerald-500" },
    { key: "partial", label: "Partial", className: "bg-amber-400" },
    { key: "weak", label: "Weak", className: "bg-gray-300 dark:bg-gray-600" },
    { key: "unscored", label: "Not scored", className: "bg-gray-200 dark:bg-gray-700" },
  ];

  return (
    <div className="space-y-5">
      <div>
        <h2 className="text-lg font-semibold tracking-tight text-gray-900 dark:text-gray-100">Who&apos;s showing up</h2>
        <p className="mt-1 max-w-3xl text-sm leading-relaxed text-gray-600 dark:text-gray-400">{summary}</p>
      </div>

      <div className="grid divide-y divide-gray-200/90 overflow-hidden rounded-xl border border-gray-200/90 bg-white shadow-2xs dark:divide-gray-800 dark:border-gray-800 dark:bg-gray-950 md:grid-cols-3 md:divide-x md:divide-y-0">
        <Tile label="People" value={s.n} caption="likely to attend" onClick={s.n ? () => onShowPeople() : undefined}>
          <SegmentBar
            parts={[
              { label: "confirmed", value: s.tiers.confirmed, className: TIER_COLOR.confirmed },
              { label: "from posts", value: s.tiers.signal, className: TIER_COLOR.signal },
              { label: "ICP only", value: s.tiers.fit, className: TIER_COLOR.fit },
            ]}
          />
        </Tile>
        <Tile label="Companies" value={C} caption="linked to the event" onClick={C ? onShowCompanies : undefined}>
          <SegmentBar
            parts={[
              { label: "match your ICP", value: s.icpCompanies, className: "bg-emerald-500" },
              { label: "other", value: Math.max(0, C - s.icpCompanies), className: "bg-gray-300 dark:bg-gray-600" },
            ]}
          />
        </Tile>
        <Tile
          label="Your pipeline"
          value={s.leads}
          caption={s.leads === 1 ? "lead added" : "leads added"}
          onClick={s.leads ? () => onShowPeople({ status: "lead" }) : undefined}
        >
          <SegmentBar
            parts={[
              { label: "leads", value: s.leads, className: "bg-primary" },
              { label: "revealed", value: s.revealed, className: "bg-primary/40" },
              { label: "to review", value: Math.max(0, toReview), className: "bg-gray-200 dark:bg-gray-700" },
            ]}
          />
        </Tile>
      </div>

      {s.strongNewList.length > 0 ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/20 bg-primary/[0.04] px-4 py-3">
          <div className="flex min-w-0 items-center gap-3">
            <AvatarStack people={s.strongNewList} max={3} />
            <p className="text-sm text-gray-800 dark:text-gray-200">
              <strong className="font-semibold">
                {s.strongNewList[0].name.split(" ")[0]}
                {s.strongNewList.length > 1
                  ? ` and ${plural(s.strongNewList.length - 1, "other strong fit", "other strong fits")}`
                  : ""}
              </strong>{" "}
              {s.strongNewList.length === 1 ? "hasn't" : "haven't"} been reviewed yet.
              <span className="hidden text-gray-500 sm:inline"> Reveal their email and add them as leads before the event.</span>
            </p>
          </div>
          <Button size="sm" onClick={() => onShowPeople({ fit: ["strong"], status: "new" })}>
            Review {s.strongNewList.length === 1 ? "now" : "them"}
          </Button>
        </div>
      ) : null}

      <div className="grid gap-4 lg:grid-cols-5">
        <Panel
          title="People to meet first"
          sub="Ranked by ICP fit, not added as leads yet"
          className="lg:col-span-3"
        >
          {s.meetFirst.length === 0 ? (
            <p className="py-6 text-center text-xs text-gray-400">
              {s.n ? "Everyone found so far is already a lead." : "No people found yet."}
            </p>
          ) : (
            <ul className="-mx-2 divide-y divide-gray-100 dark:divide-gray-800/80">
              {s.meetFirst.map((c) => {
                const tier = evidenceTierOf(c);
                const tone = fitTone(fitBandOf(c.fit));
                return (
                  <li key={c.key}>
                    <button
                      type="button"
                      onClick={() => (onOpenPerson ? onOpenPerson(c) : onShowPeople())}
                      className="group flex w-full items-center gap-3 rounded-lg px-2 py-2.5 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-900"
                    >
                      <ProspectAvatar c={c} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-sm font-medium text-gray-900 dark:text-gray-100">{c.name}</span>
                        <span className="block truncate text-xs text-gray-500">
                          {[c.title, c.company].filter(Boolean).join(" · ")}
                        </span>
                      </span>
                      <span className="hidden min-w-0 items-center gap-1.5 text-xs text-gray-600 dark:text-gray-400 sm:flex">
                        <i className={cn("h-1.5 w-1.5 shrink-0 rounded-full", TIER_COLOR[tier])} />
                        <span className="truncate">{EVIDENCE_KIND_LABELS[evidenceKindOf(c)]}</span>
                      </span>
                      <span className={cn("w-8 text-right text-sm font-semibold tabular-nums", tone.text)}>{c.fit ?? "—"}</span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-gray-300 transition-colors group-hover:text-gray-500" />
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
          {s.meetFirstTotal > s.meetFirst.length ? (
            <div className="mt-auto flex items-center justify-between gap-2 border-t border-gray-100 pt-3 text-xs text-gray-500 dark:border-gray-800">
              <span className="tabular-nums">
                Showing {s.meetFirst.length} of {s.meetFirstTotal} people not yet in leads
              </span>
              <LinkButton onClick={() => onShowPeople({ sort: "fit" })}>See everyone by fit</LinkButton>
            </div>
          ) : null}
        </Panel>

        <BuzzChart dates={signalDates} />
      </div>

      <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
        <Panel title="How we know they're going" sub="An RSVP or speaker slot is stronger than a post">
          {s.evidence.length === 0 ? (
            <p className="text-xs text-gray-400">No people yet.</p>
          ) : (
            <div className="space-y-3">
              {s.evidence.map((row) => (
                <button
                  key={row.kind}
                  type="button"
                  onClick={() => onShowPeople({ tier: [row.tier] })}
                  className="group block w-full text-left"
                >
                  <span className="flex items-center justify-between gap-3 text-[13px]">
                    <span className="truncate text-gray-700 group-hover:text-gray-900 dark:text-gray-300 dark:group-hover:text-gray-100">
                      {EVIDENCE_KIND_LABELS[row.kind]}
                    </span>
                    <span className="tabular-nums text-gray-500">{row.count}</span>
                  </span>
                  <span className="mt-1.5 block h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                    <span className={cn("block h-full rounded-full", TIER_COLOR[row.tier])} style={{ width: `${pct(row.count, s.n)}%` }} />
                  </span>
                </button>
              ))}
            </div>
          )}
        </Panel>

        <Panel title="Fit with your ICP" sub={`${pct(s.senior, s.n)}% are Director level or above`}>
          {s.n === 0 ? (
            <p className="text-xs text-gray-400">No people yet.</p>
          ) : (
            <ul className="space-y-1">
              {bandRows.map((b) => (
                <li key={b.key}>
                  <button
                    type="button"
                    disabled={!s.bands[b.key]}
                    onClick={() => onShowPeople({ fit: [b.key] })}
                    className="flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left text-[13px] transition-colors hover:bg-gray-50 disabled:cursor-default disabled:opacity-40 disabled:hover:bg-transparent dark:hover:bg-gray-900"
                  >
                    <i className={cn("h-2.5 w-2.5 shrink-0 rounded-full", b.className)} />
                    <span className="flex-1 text-gray-700 dark:text-gray-300">{b.label}</span>
                    <span className="h-1.5 w-24 overflow-hidden rounded-full bg-gray-100 dark:bg-gray-800">
                      <span className={cn("block h-full rounded-full", b.className)} style={{ width: `${pct(s.bands[b.key], s.n)}%` }} />
                    </span>
                    <span className="w-6 text-right font-medium tabular-nums text-gray-900 dark:text-gray-100">{s.bands[b.key]}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>

        <Panel
          title="Most represented companies"
          sub="Where most of the people work"
          className="md:col-span-2 xl:col-span-1"
        >
          {s.topCompanies.length === 0 ? (
            <p className="text-xs text-gray-400">No companies with people yet.</p>
          ) : (
            <ul className="-mx-2 space-y-0.5">
              {s.topCompanies.map((co) => (
                <li key={co.key}>
                  <button
                    type="button"
                    onClick={() => onShowPeople({ company: co.name })}
                    className="flex w-full items-center gap-3 rounded-lg px-2 py-1.5 text-left transition-colors hover:bg-gray-50 dark:hover:bg-gray-900"
                  >
                    <CompanyLogo name={co.name} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-gray-900 dark:text-gray-100">{co.name}</span>
                      <span className="block truncate text-xs text-gray-500">{co.relationship}</span>
                    </span>
                    <span className="text-xs tabular-nums text-gray-500">{plural(co.contactCount, "person", "people")}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}
