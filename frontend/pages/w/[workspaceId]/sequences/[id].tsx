/**
 * One segment's sequence: how it runs (auto, review first, manual), the
 * steps drawn the way the builder draws them with each step's numbers, and
 * the builder itself to edit and save them.
 */
import { useRef, useState, type ReactElement, type ReactNode } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import { ArrowLeft, ArrowRight, Check, ChevronDown, Loader2, PenLine, Target, User } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { AgentAvatar } from "@/components/outbound/agents";
import { DraftSetup } from "@/components/outbound/draft-setup";
import { ManualDraftsSheet, ModeMenu, StatePill, host, stateOf } from "@/components/outbound/sequence-ui";
import {
  CampaignSequence,
  pct,
  sequencePlanKey,
  useSequenceAnalytics,
  type CampaignSequenceHandle,
} from "@/components/outbound/sequence-view";
import { pageTitle } from "@/lib/brand";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { useAccess } from "@/lib/permissions";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { MODE_LABEL, errorMessage, outbound, type Campaign, type CampaignMode } from "@/lib/outbound";

/** Who does what in this mode, as a flow. */
function ModeFlow({ c }: { c: Campaign }) {
  const { state } = stateOf(c);
  const waitingOnYou = state === "needs_you";
  type Node = { who: ReactNode; title: string; sub: string; you?: boolean };
  const scout: Node = { who: <AgentAvatar id="scout" size="sm" />, title: "Scout finds people", sub: "Matching this segment, verified emails" };
  const relay: Node = { who: <AgentAvatar id="relay" size="sm" />, title: "Relay sends", sub: "Your mailboxes, Mon–Fri 9–5 their time" };
  const echo: Node = { who: <AgentAvatar id="echo" size="sm" />, title: "Echo handles replies", sub: "A reply stops the sequence" };
  const you = (title: string, sub: string): Node => ({ who: <span className="flex h-7 w-7 items-center justify-center rounded-full bg-amber-100 text-amber-800"><User className="h-3.5 w-3.5" /></span>, title, sub, you: true });
  const quill: Node = { who: <AgentAvatar id="quill" size="sm" />, title: "Quill writes each email", sub: c.tone ? `Personal to each person · ${c.tone} tone` : "Personal to each person" };
  const nodes: Node[] =
    c.mode === "manual"
      ? [scout, you("You write each email", "Edit every step, then send"), relay, echo]
      : c.mode === "review_first"
        ? [scout, quill, you(c.review_approved ? "You approved the first batch" : "You approve the first batch", c.review_approved ? "Now it runs on its own" : "Nothing sends until you do"), relay]
        : [scout, quill, relay, echo];
  return (
    <ol className="grid gap-2 sm:grid-cols-4">
      {nodes.map((n, i) => (
        <li key={n.title} className={cn("relative rounded-2xl border p-3", n.you ? (waitingOnYou ? "border-amber-300 bg-amber-50" : "border-amber-200/70 bg-amber-50/50") : "border-gray-100 bg-gray-50/70 dark:border-border dark:bg-background/40")}>
          <div className="flex items-center gap-2">
            {n.who}
            <span className="text-[10px] font-semibold uppercase tracking-[0.08em] text-gray-400">Step {i + 1}</span>
          </div>
          <p className="mt-2 text-[13px] font-semibold text-gray-950 dark:text-foreground">{n.title}</p>
          <p className="mt-0.5 text-[11px] text-gray-500">{n.sub}</p>
          {i < nodes.length - 1 ? <ArrowRight className="absolute -right-2.5 top-1/2 z-10 hidden h-4 w-4 -translate-y-1/2 rounded-full bg-white text-gray-300 sm:block dark:bg-card" /> : null}
        </li>
      ))}
    </ol>
  );
}

function Stat({ label, value, hint, tone }: { label: string; value: ReactNode; hint?: string; tone?: "amber" }) {
  return (
    <div className={cn("rounded-[20px] border px-4 py-3.5", tone === "amber" ? "border-amber-200 bg-amber-50" : "border-black/[0.06] bg-white dark:border-white/[0.08] dark:bg-card")}>
      <p className="text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">{label}</p>
      <p className="mt-0.5 text-2xl font-semibold tabular-nums tracking-tight text-gray-950 dark:text-foreground">{value}</p>
      {hint ? <p className="text-[11px] text-muted-foreground">{hint}</p> : null}
    </div>
  );
}


function SequenceDetailPage() {
  const workspaceId = useWorkspaceId();
  const router = useRouter();
  const id = typeof router.query.id === "string" ? router.query.id : null;
  const access = useAccess();
  const canEdit = access.can("segments", "edit");
  const canDelete = access.can("segments", "delete");
  const [busy, setBusy] = useState(false);
  const [writingFor, setWritingFor] = useState(false);
  const seq = useRef<CampaignSequenceHandle>(null);

  const { data: campaign, error, mutate } = useSWR(
    workspaceId && id ? ["outbound-campaign", workspaceId, id] : null,
    () => outbound.getCampaign(workspaceId as string, id as string),
    { refreshInterval: 15000 },
  );
  const { data: plan } = useSWR(
    workspaceId && id ? sequencePlanKey(workspaceId, id) : null,
    () => outbound.getCampaignSequence(workspaceId as string, id as string),
  );
  const { data: analytics } = useSequenceAnalytics(workspaceId, campaign?.email_sequence);

  const act = async (fn: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await fn();
      await mutate();
      toast.success(done);
    } catch (err) {
      toast.error(errorMessage(err, "That didn't work. Try again."));
    } finally {
      setBusy(false);
    }
  };

  if (!workspaceId) return null;
  if (error) return <p className="p-8 text-sm text-red-600">{errorMessage(error, "Could not load this sequence.")}</p>;
  if (!campaign) return <div className="py-24"><SectionLoader /></div>;

  const c: Campaign = campaign;
  const steps = plan?.steps ?? [];
  const { state } = stateOf(c);
  const enrolled = analytics?.funnel?.enrolled ?? analytics?.enrollments?.total ?? 0;
  const sent = analytics?.sends?.sent ?? c.stats?.sent ?? 0;
  const replied = analytics?.enrollments?.replied ?? c.stats?.replied ?? 0;
  const waiting = c.stats?.waiting ?? 0;
  const site = host(c.source_website);
  const emailCount = steps.filter((s) => s.channel === "email").length;
  const hasLinkedIn = steps.some((s) => s.channel === "linkedin");

  return (
    <>
      <Head>
        <title>{pageTitle(c.name)}</title>
      </Head>
      <div className="min-h-full bg-[#f6f7f5] dark:bg-background">
        <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
          <Link href={workspacePath(workspaceId, "/sequences")} className="inline-flex items-center gap-1.5 text-sm text-gray-500 hover:text-gray-900">
            <ArrowLeft className="h-3.5 w-3.5" /> Sequences
          </Link>

          <div className="mt-3 flex flex-wrap items-start justify-between gap-4">
            <div className="min-w-0">
              <h1 className="text-2xl font-semibold tracking-[-0.02em] text-gray-950 dark:text-foreground sm:text-[28px]">{c.name}</h1>
              <div className="mt-2 flex flex-wrap items-center gap-2 text-xs text-gray-500">
                <StatePill c={c} />
                <span>{emailCount} email{emailCount === 1 ? "" : "s"}{hasLinkedIn ? " + LinkedIn" : ""}</span>
                {site ? <span>· from {site}</span> : null}
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {canEdit && c.status !== "draft" ? (
                <ModeMenu c={c} busy={busy} onMode={(m: CampaignMode) => void act(() => outbound.updateCampaign(workspaceId, c.id, { mode: m }), `Now runs as ${MODE_LABEL[m]}`)}
                  label={<>{MODE_LABEL[c.mode]} <ChevronDown className="h-3 w-3" /></>} />
              ) : null}
              <Link href={workspacePath(workspaceId, `/autopilot/${c.id}`)}
                className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground">
                <Target className="h-3.5 w-3.5" /> Segment
              </Link>
              {canEdit && steps.length ? (
                <button type="button" onClick={() => seq.current?.edit()}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground">
                  <PenLine className="h-3.5 w-3.5" /> Edit sequence
                </button>
              ) : null}
              {c.status === "draft" ? null : canEdit && c.mode === "manual" && waiting ? (
                <button type="button" onClick={() => setWritingFor(true)}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-gray-950 px-3.5 text-xs font-medium text-white hover:bg-gray-800 dark:bg-foreground dark:text-background">
                  <PenLine className="h-3.5 w-3.5" /> Write emails · {waiting}
                </button>
              ) : canEdit && c.mode === "review_first" && state === "needs_you" ? (
                <button type="button" disabled={busy} onClick={() => void act(() => outbound.approveCampaign(workspaceId, c.id), "Approved. Sending now.")}
                  className="inline-flex h-8 items-center gap-1.5 rounded-full bg-[#c8f04a] px-3.5 text-xs font-semibold text-[#14331f] hover:bg-[#bde63c] disabled:opacity-50">
                  {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Check className="h-3.5 w-3.5" />} Approve and send · {waiting}
                </button>
              ) : null}
            </div>
          </div>

          {c.status === "draft" ? (
            <DraftSetup workspaceId={workspaceId} campaign={c} canEdit={canEdit} canDelete={canDelete}
              onUpdated={(u) => mutate(u, false)} onEditSequence={() => seq.current?.edit()}
              onPreview={() => seq.current?.preview()} />
          ) : (
            <>
          {/* How it runs */}
          <section className="mt-6 rounded-[24px] border border-black/[0.06] bg-white p-4 dark:border-white/[0.08] dark:bg-card">
            <div className="mb-3 flex flex-wrap items-baseline justify-between gap-2">
              <p className="text-sm font-semibold text-gray-950 dark:text-foreground">{MODE_LABEL[c.mode]}</p>
              <p className="text-[11px] text-gray-500">Who does what, in order</p>
            </div>
            <ModeFlow c={c} />
          </section>

          {/* Analytics */}
          <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-4 lg:grid-cols-7">
            <Stat label="Found" value={(c.stats?.sourced ?? 0).toLocaleString()} />
            <Stat label="In sequence" value={enrolled.toLocaleString()} hint={`${analytics?.funnel?.active ?? 0} active`} />
            <Stat label="Sent" value={sent.toLocaleString()} />
            <Stat label="Opened" value={`${analytics?.sends?.open_rate ?? 0}%`} hint={`${analytics?.sends?.opened ?? 0} opens`} />
            <Stat label="Replied" value={replied.toLocaleString()} hint={`${pct(replied, enrolled)}% of people`} />
            <Stat
              label="Unsubscribed"
              value={(analytics?.enrollments?.unsubscribed ?? c.stats?.unsubscribed ?? 0).toLocaleString()}
              hint={`${analytics?.sends?.unsubscribe_rate ?? 0}% of emails`}
            />
            {c.mode !== "autopilot" || waiting ? (
              <Stat label="Waiting for you" value={waiting.toLocaleString()} hint={c.mode === "manual" ? "to write" : "to approve"} tone={waiting ? "amber" : undefined} />
            ) : (
              <Stat label="Bounced" value={(analytics?.enrollments?.bounced ?? 0).toLocaleString()} hint={`${analytics?.sends?.bounce_rate ?? 0}% rate`} />
            )}
          </div>
            </>
          )}

          <div className="mt-6">
            <CampaignSequence ref={seq} workspaceId={workspaceId} campaign={c} canEdit={canEdit} />
          </div>
        </div>
      </div>

      <ManualDraftsSheet workspaceId={workspaceId} campaign={writingFor ? c : null} onClose={() => setWritingFor(false)} onChanged={() => void mutate()} />
    </>
  );
}

SequenceDetailPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default SequenceDetailPage;
