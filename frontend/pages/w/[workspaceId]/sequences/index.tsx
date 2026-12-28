/**
 * Sequences: every segment's sequence, by how it runs.
 *
 *   Auto          Quill writes, Relay sends on its own: shows it working.
 *   Review first  The first batch waits for your approval.
 *   Manual        Scout finds people; you write and send each person's emails.
 *
 * A row opens the sequence's own page (sequences/[id]): its steps and analytics.
 */
import { useEffect, useMemo, useState, type ReactElement } from "react";
import Head from "next/head";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ArrowRight, Check, ChevronRight, Loader2, Mail, PenLine, Plus } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { SequenceChips } from "@/components/outbound/sequence-editor";
import {
  LIVE,
  MODES,
  ManualDraftsSheet,
  ModeMenu,
  STATE_ORDER,
  StatePill,
  host,
  plural,
  stateOf,
} from "@/components/outbound/sequence-ui";
import { pageTitle } from "@/lib/brand";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { useAccess } from "@/lib/permissions";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { MODE_LABEL, errorMessage, listResults, outbound, type Campaign, type CampaignMode } from "@/lib/outbound";

/** Found → sent → replied, as one line. */
function Funnel({ c }: { c: Campaign }) {
  const items: [string, number][] = [
    ["found", c.stats?.sourced ?? 0],
    ["sent", c.stats?.sent ?? 0],
    ["replied", c.stats?.replied ?? 0],
  ];
  return (
    <div className="flex items-center gap-1.5 text-xs">
      {items.map(([k, v], i) => (
        <span key={k} className="flex items-center gap-1.5">
          {i ? <ChevronRight className="h-3 w-3 text-gray-300" /> : null}
          <span className="tabular-nums">
            <span className={cn("font-semibold", v ? "text-gray-950 dark:text-foreground" : "text-gray-400")}>{v.toLocaleString()}</span>{" "}
            <span className="text-gray-400">{k}</span>
          </span>
        </span>
      ))}
    </div>
  );
}

function SequenceRow({
  c,
  workspaceId,
  canEdit,
  busy,
  onApprove,
  onWrite,
  onMode,
}: {
  c: Campaign;
  workspaceId: string;
  canEdit: boolean;
  busy: boolean;
  onApprove: () => void;
  onWrite: () => void;
  onMode: (m: CampaignMode) => void;
}) {
  const steps = c.channel_steps ?? [];
  const site = host(c.source_website);
  const { state } = stateOf(c);
  const href = workspacePath(workspaceId, `/sequences/${c.id}`);
  return (
    <li className={cn("group grid items-center gap-x-6 gap-y-2 px-5 py-4 transition-colors hover:bg-gray-50/70 dark:hover:bg-white/[0.03] md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_auto_auto]", state === "needs_you" && "bg-amber-50/40")}>
      <div className="min-w-0">
        <Link href={href} className="block truncate text-sm font-semibold text-gray-950 hover:underline dark:text-foreground">{c.name}</Link>
        <div className="mt-1.5 flex min-w-0 flex-wrap items-center gap-2">
          <StatePill c={c} />
          {site ? <span className="truncate text-[11px] text-gray-400">{site}</span> : null}
          {c.mode === "autopilot" && c.tone ? <span className="truncate text-[11px] text-gray-400">· {c.tone} tone</span> : null}
        </div>
      </div>

      <div className="min-w-0">
        {steps.length ? <SequenceChips steps={steps} /> : <span className="inline-flex items-center gap-1.5 text-xs text-gray-500"><Mail className="h-3.5 w-3.5 text-[#ea4335]" /> Email sequence</span>}
      </div>

      <Funnel c={c} />

      <div className="flex items-center justify-end gap-1.5">
        {canEdit && c.mode === "manual" && state === "needs_you" ? (
          <button type="button" onClick={onWrite}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-gray-950 px-3.5 text-xs font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
            <PenLine className="h-3.5 w-3.5" /> Write emails
          </button>
        ) : canEdit && c.mode === "review_first" && state === "needs_you" ? (
          <button type="button" onClick={onApprove} disabled={busy}
            className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#c8f04a] px-3.5 text-xs font-semibold text-[#14331f] hover:bg-[#bde63c] disabled:opacity-50">
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Approve and send
          </button>
        ) : null}
        {canEdit ? <ModeMenu c={c} busy={busy} onMode={onMode} /> : null}
        <Link href={href} aria-label={`Open ${c.name}`} className="hidden h-8 w-8 items-center justify-center rounded-full text-gray-300 group-hover:text-gray-500 md:flex">
          <ChevronRight className="h-4 w-4" />
        </Link>
      </div>
    </li>
  );
}

function SequencesPage() {
  const workspaceId = useWorkspaceId();
  const access = useAccess();
  const canEdit = access.can("segments", "edit");
  const canCreate = access.can("segments", "create");
  const [busyId, setBusyId] = useState<string | null>(null);
  const [writing, setWriting] = useState<Campaign | null>(null);
  const [tab, setTab] = useState<CampaignMode | null>(null);

  const { data, error, isLoading, mutate } = useSWR(
    workspaceId ? ["outbound-campaigns", workspaceId] : null,
    () => outbound.listCampaigns(workspaceId as string),
    { refreshInterval: 15000 },
  );
  const campaigns = useMemo(() => listResults<Campaign>(data).filter((c) => LIVE.has(c.status)), [data]);
  const byMode = useMemo(() => {
    const out = {} as Record<CampaignMode, Campaign[]>;
    for (const m of MODES) {
      out[m.mode] = campaigns
        .filter((c) => c.mode === m.mode)
        .sort((a, b) => STATE_ORDER[stateOf(a).state] - STATE_ORDER[stateOf(b).state]);
    }
    return out;
  }, [campaigns]);
  const needYou = (m: CampaignMode) => byMode[m]?.filter((c) => stateOf(c).state === "needs_you").length ?? 0;
  const noMailbox = campaigns.filter((c) => stateOf(c).state === "mailbox").length;

  // Open on the mode that needs you, else the busiest one.
  useEffect(() => {
    if (tab || !campaigns.length) return;
    const first = MODES.find((m) => needYou(m.mode)) ?? [...MODES].sort((a, b) => byMode[b.mode].length - byMode[a.mode].length)[0];
    setTab(first.mode);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaigns.length]);
  const active = tab ?? "autopilot";
  const current = MODES.find((m) => m.mode === active)!;
  const list = byMode[active] ?? [];

  const run = async (c: Campaign, fn: () => Promise<unknown>, done: string) => {
    setBusyId(c.id);
    try {
      await fn();
      await mutate();
      toast.success(done);
    } catch (err) {
      toast.error(errorMessage(err, "That didn't work. Try again."));
    } finally {
      setBusyId(null);
    }
  };

  if (!workspaceId) return null;
  return (
    <>
      <Head>
        <title>{pageTitle("Sequences")}</title>
      </Head>
      <div className="min-h-full bg-[#f6f7f5] dark:bg-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
          <div className="flex flex-wrap items-end justify-between gap-4">
            <div className="max-w-2xl">
              <h1 className="text-2xl font-semibold tracking-[-0.02em] text-gray-950 dark:text-foreground sm:text-[28px]">Sequences</h1>
              <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
                What each segment sends, and who does the writing. Auto runs on its own; review first and manual wait for you.
              </p>
            </div>
            {canCreate ? (
              <Link href={workspacePath(workspaceId, "/autopilot/setup")}
                className="inline-flex h-9 items-center gap-1.5 rounded-full bg-gray-950 px-4 text-sm font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
                <Plus className="h-4 w-4" /> New segment
              </Link>
            ) : null}
          </div>

          {isLoading ? (
            <div className="py-16"><SectionLoader /></div>
          ) : error ? (
            <p className="mt-8 text-sm text-red-600">{errorMessage(error, "Could not load sequences.")}</p>
          ) : (
            <>
              {/* Modes */}
              <div role="tablist" aria-label="How sequences run" className="mt-6 grid gap-3 sm:grid-cols-3">
                {MODES.map((m) => {
                  const on = m.mode === active;
                  const n = byMode[m.mode].length;
                  const waiting = needYou(m.mode);
                  const working = byMode[m.mode].filter((c) => stateOf(c).state === "working").length;
                  return (
                    <button key={m.mode} type="button" role="tab" aria-selected={on} onClick={() => setTab(m.mode)}
                      className={cn(
                        "rounded-[20px] border p-4 text-left transition",
                        on
                          ? "border-gray-950 bg-gray-950 text-white shadow-[0_18px_40px_-24px_rgba(16,24,16,0.6)] ring-2 ring-[#c8f04a] dark:border-foreground"
                          : "border-black/[0.06] bg-white hover:border-black/[0.12] dark:border-white/[0.08] dark:bg-card",
                      )}>
                      <div className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-2.5">
                          <span className={cn("flex h-8 w-8 items-center justify-center rounded-full", on ? "bg-[#c8f04a] text-[#14331f]" : "bg-gray-100 text-gray-700 dark:bg-muted dark:text-foreground")}>{m.icon}</span>
                          <span className="text-sm font-semibold">{m.title}</span>
                        </span>
                        <span className={cn("text-2xl font-semibold tabular-nums tracking-tight", on ? "text-white" : "text-gray-950 dark:text-foreground")}>{n}</span>
                      </div>
                      <p className={cn("mt-2 text-xs", on ? "text-white/65" : "text-gray-500")}>{m.hint}</p>
                      <p className="mt-3 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-medium">
                        {waiting ? <span className={on ? "text-[#e3f9a0]" : "text-amber-700"}>● {waiting} need{waiting === 1 ? "s" : ""} you</span> : null}
                        {working ? <span className={on ? "text-white/80" : "text-emerald-700"}>● {working} working</span> : null}
                        {!waiting && !working ? <span className={on ? "text-white/50" : "text-gray-400"}>{n ? "Nothing running" : "None yet"}</span> : null}
                      </p>
                    </button>
                  );
                })}
              </div>

              {noMailbox ? (
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-amber-200/80 bg-amber-50 px-4 py-3 text-sm text-amber-900">
                  <span>
                    <span className="font-semibold">{plural(noMailbox, "segment")} can&apos;t send yet.</span> Connect a mailbox and they start on the next run.
                  </span>
                  <Link href={workspacePath(workspaceId, "/settings/integrations")}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full bg-amber-900 px-3.5 text-xs font-medium text-white hover:bg-amber-950">
                    Connect a mailbox <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              ) : null}

              {/* Sequences in this mode */}
              <section role="tabpanel" aria-label={current.title}
                className="mt-4 overflow-hidden rounded-[24px] border border-black/[0.06] bg-white shadow-[0_1px_2px_rgba(16,24,16,0.04),0_18px_40px_-28px_rgba(16,24,16,0.25)] dark:border-white/[0.08] dark:bg-card">
                <header className="flex items-center justify-between gap-3 border-b border-gray-100 px-5 py-3 dark:border-border">
                  <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">
                    {current.title} · {plural(list.length, "segment")}
                  </p>
                  <p className="hidden text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400 md:block">Sequence · Progress</p>
                </header>
                {list.length ? (
                  <ul className="divide-y divide-gray-100 dark:divide-border">
                    {list.map((c) => (
                      <SequenceRow
                        key={c.id}
                        c={c}
                        workspaceId={workspaceId}
                        canEdit={canEdit}
                        busy={busyId === c.id}
                        onWrite={() => setWriting(c)}
                        onApprove={() => void run(c, () => outbound.approveCampaign(workspaceId, c.id), "Approved. Sending now.")}
                        onMode={(m) => void run(c, () => outbound.updateCampaign(workspaceId, c.id, { mode: m }), `${c.name} now runs as ${MODE_LABEL[m]}`)}
                      />
                    ))}
                  </ul>
                ) : (
                  <div className="flex flex-col items-center px-6 py-14 text-center">
                    <span className="flex h-11 w-11 items-center justify-center rounded-full bg-gray-100 text-gray-500 dark:bg-muted">{current.icon}</span>
                    <p className="mt-3 text-sm font-medium text-gray-900 dark:text-foreground">{current.empty}</p>
                    <p className="mt-1 max-w-sm text-xs text-muted-foreground">
                      Every segment has a menu (···) to change how it runs, or pick a mode when you set up a new one.
                    </p>
                  </div>
                )}
              </section>
            </>
          )}
        </div>
      </div>

      <ManualDraftsSheet workspaceId={workspaceId} campaign={writing} onClose={() => setWriting(null)} onChanged={() => void mutate()} />
    </>
  );
}

SequencesPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default SequencesPage;

