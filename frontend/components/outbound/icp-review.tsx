/** Setup step 3: pick who to target, with a live preview of who that reaches. */
import type { ReactNode } from "react";
import useSWR from "swr";
import { Briefcase, Check, Eye, Loader2, MapPin, RefreshCw, Sparkles, Star, Users } from "lucide-react";
import { AgentAvatar } from "@/components/outbound/agents";
import { AgentLine, AiTag, DarkCard, MONO_LABEL, StepTitle } from "@/components/outbound/setup-ui";
import { cn } from "@/lib/utils";
import { outbound, type Icp } from "@/lib/outbound";

export type IcpMode = "suggested" | "describe" | "manual";

const list = (xs: string[] | undefined, n = 3) => (xs ?? []).slice(0, n).join(", ");

function Facts({ icp }: { icp: Icp }) {
  const f = icp.filters;
  const cells: [ReactNode, string, string][] = [
    [<Users key="w" className="h-3 w-3" />, "Who", list(f.person_titles) || list(f.person_seniorities) || "Any"],
    [<Briefcase key="i" className="h-3 w-3" />, "Industry", list(f.organization_industries, 2) || list(f.q_organization_keyword_tags, 2) || "Any"],
    [<MapPin key="l" className="h-3 w-3" />, "Where", list(f.organization_locations, 2) || list(f.person_locations, 2) || "Any"],
  ];
  return (
    <div className="mt-3 grid grid-cols-3 divide-x divide-gray-200/80 rounded-xl bg-gray-50 dark:divide-border dark:bg-background/40">
      {cells.map(([icon, label, value]) => (
        <div key={label} className="min-w-0 px-3 py-2.5">
          <p className={cn(MONO_LABEL, "flex items-center gap-1")}>
            {icon}
            {label}
          </p>
          <p className="mt-1 line-clamp-2 text-xs text-gray-800 dark:text-foreground">{value}</p>
        </div>
      ))}
    </div>
  );
}

function IcpCard({ icp, n, selected, top, onSelect }: { icp: Icp; n?: number; selected: boolean; top?: boolean; onSelect: () => void }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      className={cn(
        "w-full rounded-2xl border bg-white p-4 text-left transition dark:bg-card",
        selected ? "border-[#9bc53d] ring-2 ring-[#c8f04a]" : "border-gray-200 hover:border-gray-300 dark:border-border",
      )}
    >
      <div className="flex items-start gap-3">
        {n !== undefined ? (
          <span
            className={cn(
              "flex h-6 min-w-6 items-center justify-center rounded-md px-1 font-mono text-[10px]",
              selected ? "bg-gray-950 text-[#c8f04a]" : "bg-gray-100 text-gray-500 dark:bg-muted",
            )}
          >
            {String(n).padStart(2, "0")}
          </span>
        ) : (
          <Star className="mt-1 h-3.5 w-3.5 text-gray-400" />
        )}
        <div className="min-w-0 flex-1">
          <p className="text-[13px] font-semibold text-gray-950 dark:text-foreground">{icp.name}</p>
          {top ? (
            <p className="mt-0.5 flex items-center gap-1 text-[11px] text-gray-600">
              <Sparkles className="h-3 w-3 text-[#6b8f1d]" /> Atlas&apos;s top pick
            </p>
          ) : null}
        </div>
        <span
          className={cn(
            "flex h-5 w-5 shrink-0 items-center justify-center rounded-full border",
            selected ? "border-[#14331f] bg-[#c8f04a] text-[#14331f]" : "border-gray-300",
          )}
        >
          {selected ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
        </span>
      </div>
      {icp.description ? <p className="mt-2 text-xs text-gray-500">{icp.description}</p> : null}
      <Facts icp={icp} />
    </button>
  );
}

function Initials({ name }: { name: string }) {
  const parts = name.split(" ").filter(Boolean);
  const text = ((parts[0]?.[0] ?? "") + (parts[1]?.[0] ?? "")).toUpperCase() || "?";
  const hue = [...name].reduce((a, c) => a + c.charCodeAt(0), 0) % 5;
  const bg = ["bg-violet-400", "bg-sky-400", "bg-amber-400", "bg-emerald-400", "bg-pink-400"][hue];
  return <span className={cn("flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-[10px] font-semibold text-white", bg)}>{text}</span>;
}

export function WhoYoullReach({ workspaceId, icp }: { workspaceId: string; icp: Icp | null }) {
  const { data, isLoading, isValidating, mutate } = useSWR(
    icp ? ["outbound-icp-preview", workspaceId, icp.id] : null,
    () => outbound.previewIcp(workspaceId, icp!.id),
    { revalidateOnFocus: false, shouldRetryOnError: false },
  );
  return (
    <DarkCard className="p-4">
      <div className="flex items-center gap-2.5">
        <AgentAvatar id="scout" size="sm" />
        <div>
          <p className="text-[13px] font-semibold">Who you&apos;ll reach</p>
          <p className="text-[11px] text-white/60">Scout&apos;s preview</p>
        </div>
      </div>
      <div className="mt-3 rounded-xl border border-white/15 bg-white/[0.04] p-3">
        {!icp ? (
          <p className="text-xs text-white/60">Pick a profile to see who it reaches.</p>
        ) : isLoading ? (
          <Loader2 className="h-5 w-5 animate-spin text-white/60" />
        ) : (
          <>
            <p className="flex items-baseline gap-2">
              <span className="text-[26px] font-semibold tabular-nums">{(data?.total ?? icp.estimated_total ?? 0).toLocaleString()}</span>
              <span className="text-xs text-white/60">people match</span>
            </p>
            <p className="mt-1.5 inline-flex max-w-full items-center gap-1 truncate rounded-full bg-[#c8f04a] px-2 py-0.5 text-[11px] font-medium text-[#14331f]">
              <Check className="h-3 w-3 shrink-0" strokeWidth={3} />
              <span className="truncate">{icp.name}</span>
            </p>
          </>
        )}
      </div>
      {icp && data?.sample?.length ? (
        <>
          <div className="mt-4 flex items-center justify-between">
            <p className="font-mono text-[10px] uppercase tracking-[0.08em] text-white/50">Sample matches</p>
            <button
              type="button"
              onClick={() => void mutate()}
              className="inline-flex items-center gap-1 rounded-md border border-white/15 px-2 py-0.5 text-[11px] text-white/80 hover:bg-white/10"
            >
              <RefreshCw className={cn("h-3 w-3", isValidating && "animate-spin")} /> Refresh
            </button>
          </div>
          <ul className="mt-2 space-y-1.5">
            {data.sample.slice(0, 5).map((p, i) => {
              const name = [p.first_name, p.last_name].filter(Boolean).join(" ");
              return (
                <li key={i} className="flex items-center gap-2.5 rounded-xl bg-white/[0.06] px-2.5 py-2">
                  <Initials name={name} />
                  <div className="min-w-0">
                    <p className="truncate text-xs font-medium">{name}</p>
                    <p className="truncate text-[11px] text-white/55">{[p.title, p.company].filter(Boolean).join(" · ")}</p>
                  </div>
                </li>
              );
            })}
          </ul>
        </>
      ) : null}
      <p className="mt-3 flex items-start gap-1.5 text-[11px] text-white/60">
        <Eye className="mt-px h-3 w-3 shrink-0 text-[#c8f04a]" /> Previewing is free. Full names unlock when Scout adds them.
      </p>
    </DarkCard>
  );
}

export function IcpReview({
  workspaceId,
  icps,
  selectedId,
  onSelect,
  mode,
  onMode,
  site,
  children,
}: {
  workspaceId: string;
  icps: Icp[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  mode: IcpMode;
  onMode: (m: IcpMode) => void;
  site: string;
  /** Content for the "describe" and "manual" modes. */
  children?: ReactNode;
}) {
  const suggested = icps.filter((i) => i.source === "website_ai");
  const saved = icps.filter((i) => i.source !== "website_ai");
  const selected = icps.find((i) => i.id === selectedId) ?? null;

  return (
    <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_300px]">
      <div className="space-y-4">
        <StepTitle
          eyebrow={
            <AgentLine>
              <span className="font-medium text-gray-800 dark:text-foreground">Atlas</span>{" "}
              {suggested.length ? `suggested ${suggested.length} profile${suggested.length === 1 ? "" : "s"}${site ? ` from ${site}` : ""}` : "can turn your words into a profile"}
            </AgentLine>
          }
          title="Who should we target?"
          subtitle="Pick a profile, describe your customer or set the filters."
        />

        <div className="inline-flex rounded-xl border border-gray-200 bg-white p-1 dark:border-border dark:bg-card">
          {(
            [
              ["suggested", "Suggested", suggested.length + saved.length],
              ["describe", "✦ Describe in words", null],
              ["manual", "Build manually", null],
            ] as [IcpMode, string, number | null][]
          ).map(([m, label, count]) => (
            <button
              key={m}
              type="button"
              onClick={() => onMode(m)}
              className={cn(
                "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition",
                mode === m ? "bg-gray-950 text-white dark:bg-foreground dark:text-background" : "text-gray-600 hover:text-gray-950",
              )}
            >
              {label}
              {count ? (
                <span className={cn("rounded-full px-1.5 text-[10px] font-semibold", mode === m ? "bg-[#c8f04a] text-[#14331f]" : "bg-gray-100 text-gray-500")}>{count}</span>
              ) : null}
            </button>
          ))}
        </div>

        {mode === "suggested" ? (
          <>
            {suggested.length ? (
              <div className="overflow-hidden rounded-2xl border border-gray-900/80 dark:border-border">
                <DarkCard className="rounded-none px-4 py-3.5 shadow-none">
                  <div className="flex items-center gap-3">
                    <AgentAvatar id="atlas" size="sm" />
                    <div className="flex-1">
                      <p className="flex items-center gap-2 text-[13px] font-semibold">
                        Recommended by Atlas <AiTag />
                      </p>
                      <p className="text-[11px] text-white/60">
                        {suggested.length} profile{suggested.length === 1 ? "" : "s"}
                        {site ? ` from ${site}` : ""}, ranked by fit.
                      </p>
                    </div>
                    <div className="text-right">
                      <p className="text-xl font-semibold leading-none text-[#c8f04a]">{suggested.length}</p>
                      <p className="font-mono text-[10px] text-white/50">profiles</p>
                    </div>
                  </div>
                </DarkCard>
                <div className="space-y-2.5 bg-gray-50/80 p-3 dark:bg-background/40">
                  {suggested.map((icp, i) => (
                    <IcpCard key={icp.id} icp={icp} n={i + 1} top={i === 0} selected={icp.id === selectedId} onSelect={() => onSelect(icp.id)} />
                  ))}
                </div>
              </div>
            ) : null}
            {saved.length ? (
              <div className="space-y-2.5">
                <p className={MONO_LABEL}>Saved by you · {saved.length}</p>
                {saved.map((icp) => (
                  <IcpCard key={icp.id} icp={icp} selected={icp.id === selectedId} onSelect={() => onSelect(icp.id)} />
                ))}
              </div>
            ) : null}
            {!icps.length ? (
              <div className="rounded-2xl border border-dashed border-gray-300 p-8 text-center text-sm text-gray-500">
                No profiles yet. Describe your customer in words, or build one by hand.
              </div>
            ) : null}
          </>
        ) : (
          children
        )}
      </div>

      <aside className="space-y-3 lg:sticky lg:top-6 lg:self-start">
        <WhoYoullReach workspaceId={workspaceId} icp={mode === "suggested" ? selected : null} />
        <div className="rounded-2xl border border-gray-200 bg-white p-4 dark:border-border dark:bg-card">
          <p className="flex items-center gap-2 text-[13px] font-semibold text-gray-950 dark:text-foreground">
            <AgentAvatar id="atlas" size="xs" /> Start with one
          </p>
          <p className="mt-1.5 text-xs text-gray-500">Start with your best fit. Atlas moves budget to segments that reply.</p>
        </div>
      </aside>
    </div>
  );
}
