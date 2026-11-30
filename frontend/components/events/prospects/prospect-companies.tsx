import { useMemo, useState } from "react";
import { ChevronRight, Loader2, Search, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import type { CompanySource, ProspectCompany, ProspectContact } from "@/lib/eventProspects";
import { AvatarStack, CompanyLogo } from "./prospect-ui";

const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");

type CompanyFilter = "all" | "exhibitor" | "sponsor" | "signal" | "nearby";

const SOURCE_BADGE: Record<CompanySource, { label: string; className: string }> = {
  exhibitor: { label: "Exhibitor", className: "bg-violet-50 text-violet-800 dark:bg-violet-950/50 dark:text-violet-300" },
  sponsor: { label: "Sponsor", className: "bg-primary/10 text-primary" },
  signal: { label: "From posts", className: "bg-amber-50 text-amber-800 dark:bg-amber-950/50 dark:text-amber-300" },
  contacts: { label: "People found", className: "bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300" },
  nearby: { label: "Nearby ICP", className: "bg-sky-50 text-sky-800 dark:bg-sky-950/50 dark:text-sky-300" },
};

/** Companies with posts or found people sit together under one filter. */
const filterOf = (c: ProspectCompany): CompanyFilter =>
  c.source === "contacts" ? "signal" : (c.source as CompanyFilter);

export function ProspectCompanies({
  companies,
  contacts,
  canEdit,
  enrichingKey,
  onEnrich,
  onViewPeople,
}: {
  companies: ProspectCompany[];
  contacts: ProspectContact[];
  canEdit: boolean;
  enrichingKey: string | null;
  onEnrich: (co: ProspectCompany) => void;
  onViewPeople: (co: ProspectCompany) => void;
}) {
  const [filter, setFilter] = useState<CompanyFilter>("all");
  const [query, setQuery] = useState("");

  const counts = useMemo(() => {
    const out: Record<CompanyFilter, number> = { all: companies.length, exhibitor: 0, sponsor: 0, signal: 0, nearby: 0 };
    companies.forEach((c) => (out[filterOf(c)] += 1));
    return out;
  }, [companies]);

  const peopleByCompany = useMemo(() => {
    const map = new Map<string, ProspectContact[]>();
    contacts.forEach((c) => {
      if (!c.company) return;
      const k = norm(c.company);
      map.set(k, [...(map.get(k) ?? []), c]);
    });
    return map;
  }, [contacts]);

  const q = query.trim().toLowerCase();
  const rows = companies.filter(
    (c) =>
      (filter === "all" || filterOf(c) === filter) &&
      (!q || `${c.name} ${c.domain} ${c.detail}`.toLowerCase().includes(q)),
  );

  const tabs: { value: CompanyFilter; label: string }[] = [
    { value: "all", label: "All" },
    { value: "exhibitor", label: "Exhibitors" },
    { value: "sponsor", label: "Sponsors" },
    { value: "signal", label: "From posts & people" },
    { value: "nearby", label: "Nearby ICP" },
  ];

  return (
    <div className="min-w-0 rounded-xl border border-gray-200/90 bg-white shadow-2xs dark:border-gray-800 dark:bg-gray-950">
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-gray-200/80 px-3.5 py-3 dark:border-gray-800">
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Company type">
          {tabs
            .filter((t) => t.value === "all" || counts[t.value] > 0)
            .map((t) => (
              <button
                key={t.value}
                type="button"
                aria-pressed={filter === t.value}
                onClick={() => setFilter(t.value)}
                className={cn(
                  "rounded-full border px-3 py-1 text-xs font-medium transition-colors",
                  filter === t.value
                    ? "border-gray-900 bg-gray-900 text-white dark:border-gray-100 dark:bg-gray-100 dark:text-gray-900"
                    : "border-gray-200 bg-gray-50 text-gray-600 hover:border-gray-300 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-300",
                )}
              >
                {t.label} <span className="tabular-nums opacity-70">{counts[t.value]}</span>
              </button>
            ))}
        </div>
        <div className="relative w-full sm:w-60">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
          <Input
            id="prospect-company-search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search companies"
            className="h-8 pl-8 text-sm"
          />
        </div>
      </div>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[720px] text-left text-sm">
          <thead>
            <tr className="border-b border-gray-200/80 bg-gray-50/80 text-[11px] font-semibold uppercase tracking-wider text-gray-500 dark:border-gray-800 dark:bg-gray-900/60">
              <th className="px-3.5 py-2.5">Company</th>
              <th className="px-3 py-2.5">At the event</th>
              <th className="px-3 py-2.5">ICP match</th>
              <th className="px-3 py-2.5">People found</th>
              <th className="w-px px-3 py-2.5">
                <span className="sr-only">Actions</span>
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-gray-100 dark:divide-gray-800/80">
            {rows.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-12 text-center text-sm text-gray-500">
                  No companies match.
                </td>
              </tr>
            ) : (
              rows.map((co) => {
                const badge = SOURCE_BADGE[co.source];
                const enriched = co.enrichmentStatus === "completed";
                const enriching =
                  enrichingKey === co.key || co.enrichmentStatus === "pending" || co.enrichmentStatus === "in_progress";
                const people = peopleByCompany.get(norm(co.name)) ?? [];
                const clickable = people.length > 0;
                return (
                  <tr
                    key={co.key}
                    onClick={clickable ? () => onViewPeople(co) : undefined}
                    className={cn(
                      "group transition-colors",
                      clickable && "cursor-pointer hover:bg-gray-50/80 dark:hover:bg-gray-900/60",
                      co.excludedReason && "opacity-60",
                    )}
                  >
                    <td className="max-w-[320px] px-3.5 py-3">
                      <div className="flex min-w-0 items-center gap-3" title={co.detail || undefined}>
                        <CompanyLogo name={co.name} />
                        <div className="min-w-0">
                          <p className="truncate font-medium text-gray-900 dark:text-gray-100">{co.name}</p>
                          {co.domain || co.detail ? (
                            <p className="truncate text-xs text-gray-500">{co.domain || co.detail}</p>
                          ) : null}
                        </div>
                      </div>
                    </td>
                    <td className="px-3 py-3">
                      {co.source === "contacts" || co.source === "signal" ? (
                        // The common case: someone there posted about the event. Plain text, no badge.
                        <span className="whitespace-nowrap text-xs text-gray-600 dark:text-gray-300">
                          {co.source === "signal" ? "Posted as a company" : "Staff posted about it"}
                        </span>
                      ) : (
                        <span className={cn("inline-flex whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-medium", badge.className)}>
                          {badge.label}
                        </span>
                      )}
                      {co.tier ? <p className="mt-1 text-xs text-gray-500">{co.tier}</p> : null}
                    </td>
                    <td className="px-3 py-3">
                      {co.excludedReason ? (
                        <span className="text-xs font-medium text-red-600">Excluded · {co.excludedReason}</span>
                      ) : co.matchTags.length ? (
                        <div className="flex max-w-[240px] flex-wrap gap-1">
                          {co.matchTags.map((t) => (
                            <span
                              key={t}
                              className="rounded-md bg-emerald-50 px-1.5 py-0.5 text-[11px] font-medium text-emerald-800 dark:bg-emerald-950/50 dark:text-emerald-300"
                            >
                              {t}
                            </span>
                          ))}
                        </div>
                      ) : co.domain || co.detail ? (
                        <span className="text-xs text-gray-400">No match</span>
                      ) : (
                        <span
                          className="text-xs text-gray-400"
                          title="We need the company's industry or website to compare it with your ICP. Revealing someone who works there fills this in."
                        >
                          {canEdit && co.entityId ? "Enrich to check" : "Reveal someone to check"}
                        </span>
                      )}
                    </td>
                    <td className="px-3 py-3">
                      {people.length ? (
                        <div className="flex items-center gap-2.5">
                          <AvatarStack people={people} max={3} />
                          <span className="whitespace-nowrap text-xs text-gray-600 dark:text-gray-300">
                            {people.length === 1 ? people[0].name : `${people.length} people`}
                          </span>
                        </div>
                      ) : (
                        <span className="text-xs text-gray-400">No one yet</span>
                      )}
                    </td>
                    <td className="px-3 py-3" onClick={(e) => e.stopPropagation()}>
                      <div className="flex items-center justify-end gap-1.5">
                        {canEdit && co.entityId && !enriched ? (
                          <Button
                            variant="ghost"
                            size="sm"
                            className="h-8 gap-1 text-xs text-gray-600"
                            disabled={enriching}
                            onClick={() => onEnrich(co)}
                            title="Look up company details"
                          >
                            {enriching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Sparkles className="h-3.5 w-3.5" />}
                            {enriching ? "Enriching…" : "Enrich"}
                          </Button>
                        ) : null}
                        {clickable ? (
                          <button
                            type="button"
                            onClick={() => onViewPeople(co)}
                            aria-label={`See people at ${co.name}`}
                            className="flex h-8 w-8 items-center justify-center rounded-md text-gray-400 transition-colors group-hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800"
                          >
                            <ChevronRight className="h-4 w-4" />
                          </button>
                        ) : (
                          <span className="h-8 w-8" />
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
      <div className="border-t border-gray-200/80 px-3.5 py-2.5 text-xs tabular-nums text-gray-500 dark:border-gray-800">
        {rows.length} of {companies.length} companies
      </div>
    </div>
  );
}
