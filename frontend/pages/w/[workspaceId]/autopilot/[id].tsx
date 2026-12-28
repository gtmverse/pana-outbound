import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  ArrowRight,
  Check,
  ChevronDown,
  Globe,
  ChevronLeft,
  ChevronRight,
  ExternalLink,
  LayoutGrid,
  ListOrdered,
  PenLine,
  Users,
  Loader2,
  Pause,
  Play,
  Search,
  Settings2,
  SlidersHorizontal,
  X,
} from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import { BudgetFields, describeBudget } from "@/components/outbound/outbound-ui";
import { DraftSetup } from "@/components/outbound/draft-setup";
import { CampaignSequence, pct, sequencePlanKey, useSequenceAnalytics, type CampaignSequenceHandle } from "@/components/outbound/sequence-view";
import { renderSample, withDays } from "@/lib/sequencePlan";
import { SampleSizePicker, sampleLabel } from "@/components/outbound/sample-size";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PerformanceBadge } from "@/components/outbound/agent";
import { AGENTS, AgentAvatar, type AgentId } from "@/components/outbound/agents";
import { useHeader } from "@/lib/HeaderContext";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { useAccess } from "@/lib/permissions";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { websiteHost } from "@/lib/segmentGroups";
import {
  CAMPAIGN_STATUS_LABEL,
  EMPTY_BUDGET,
  MODE_LABEL,
  STAGE_LABEL,
  errorMessage,
  formatCredits,
  outbound,
  type Campaign,
  type CampaignBudget,
  type CampaignLeadStage,
  type CampaignStatus,
} from "@/lib/outbound";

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

/** Which agent owns a prospect at each stage. */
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

const STATUS_DOT: Record<CampaignStatus, string> = {
  active: "bg-emerald-500",
  paused: "bg-amber-500",
  draft: "bg-gray-300",
  completed: "bg-sky-500",
  stopped: "bg-gray-400",
};

const card = "rounded-2xl border border-gray-200/80 bg-white dark:border-border dark:bg-card";
const label = "text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400";

type Tab = "overview" | "sequence" | "prospects";
const TABS: Tab[] = ["overview", "sequence", "prospects"];

function TabBar({ tab, onTab, counts }: { tab: Tab; onTab: (t: Tab) => void; counts: Partial<Record<Tab, ReactNode>> }) {
  const items: { key: Tab; label: string; icon: ReactNode }[] = [
    { key: "overview", label: "Overview", icon: <LayoutGrid className="h-3.5 w-3.5" /> },
    { key: "sequence", label: "Sequence", icon: <ListOrdered className="h-3.5 w-3.5" /> },
    { key: "prospects", label: "Prospects", icon: <Users className="h-3.5 w-3.5" /> },
  ];
  return (
    <div role="tablist" aria-label="Segment" className="mt-8 flex gap-1 border-b border-gray-200/80 dark:border-border">
      {items.map((t) => {
        const on = tab === t.key;
        return (
          <button
            key={t.key}
            type="button"
            role="tab"
            aria-selected={on}
            onClick={() => onTab(t.key)}
            className={cn(
              "-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 pb-2.5 pt-1 text-[13px] font-medium transition-colors",
              on
                ? "border-gray-950 text-gray-950 dark:border-foreground dark:text-foreground"
                : "border-transparent text-gray-500 hover:text-gray-900 dark:hover:text-foreground",
            )}
          >
            {t.icon}
            {t.label}
            {counts[t.key] !== undefined ? (
              <span className={cn("rounded-full px-1.5 py-px text-[10px] tabular-nums", on ? "bg-gray-950 text-white dark:bg-foreground dark:text-background" : "bg-gray-100 text-gray-600 dark:bg-muted")}>
                {counts[t.key]}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}

function Section({
  title,
  hint,
  agent,
  action,
  children,
}: {
  title: string;
  hint?: ReactNode;
  agent?: AgentId;
  action?: ReactNode;
  children: ReactNode;
}) {
  return (
    <section className="flex h-full flex-col">
      <div className="mb-2.5 flex items-end justify-between gap-3">
        <div className="flex items-start gap-2">
          {agent ? <AgentAvatar id={agent} size="xs" className="mt-0.5" /> : null}
          <div>
            <h2 className="text-sm font-semibold text-gray-950 dark:text-foreground">{title}</h2>
            {hint ? <p className="text-xs text-muted-foreground">{hint}</p> : null}
          </div>
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

function timeAgo(iso: string | null | undefined): string {
  if (!iso) return "—";
  const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
  if (s < 60) return "just now";
  if (s < 3600) return `${Math.floor(s / 60)}m ago`;
  if (s < 86400) return `${Math.floor(s / 3600)}h ago`;
  return `${Math.floor(s / 86400)}d ago`;
}

function SegmentDetailPage() {
  const router = useRouter();
  const workspaceId = useWorkspaceId();
  const campaignId = typeof router.query.id === "string" ? router.query.id : undefined;
  const { clearHeader } = useHeader();
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState("all");
  const [stage, setStage] = useState<"all" | CampaignLeadStage>("all");
  const [query, setQuery] = useState("");
  const [debounced, setDebounced] = useState("");
  useEffect(() => {
    const t = setTimeout(() => setDebounced(query.trim()), 300);
    return () => clearTimeout(t);
  }, [query]);
  const phaseDef = PHASES.find((p) => p.key === phase) ?? PHASES[0];
  const stageParam = stage !== "all" ? stage : phaseDef.stages.join(",");
  const [page, setPage] = useState(1);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState<CampaignBudget>(EMPTY_BUDGET);
  const [savingBudget, setSavingBudget] = useState(false);
  const seq = useRef<CampaignSequenceHandle>(null);
  const [sampleOpen, setSampleOpen] = useState(false);
  const [sampleDraft, setSampleDraft] = useState(10);
  const tab: Tab = TABS.includes(router.query.tab as Tab) ? (router.query.tab as Tab) : "overview";
  const setTab = (t: Tab) =>
    void router.replace({ query: { ...router.query, tab: t } }, undefined, { shallow: true, scroll: false });
  const access = useAccess();
  const canChange = access.can("segments", "edit");
  const canDelete = access.can("segments", "delete");

  const ready = Boolean(workspaceId && campaignId);
  const { data: campaign, error, isLoading, mutate } = useSWR(
    ready ? ["outbound-campaign", workspaceId, campaignId] : null,
    () => outbound.getCampaign(workspaceId as string, campaignId as string),
    { refreshInterval: 20000 },
  );
  const { data: estimate } = useSWR(
    ready ? ["outbound-campaign-estimate", workspaceId, campaignId] : null,
    () => outbound.getCampaignEstimate(workspaceId as string, campaignId as string),
    { shouldRetryOnError: false },
  );
  const { data: leads, isLoading: leadsLoading } = useSWR(
    ready ? ["outbound-campaign-leads", workspaceId, campaignId, stageParam, debounced, page] : null,
    () =>
      outbound.listCampaignLeads(workspaceId as string, campaignId as string, {
        stage: stageParam,
        q: debounced,
        page,
      }),
    { keepPreviousData: true, refreshInterval: 30000 },
  );

  const { data: plan } = useSWR(
    ready ? sequencePlanKey(workspaceId as string, campaignId as string) : null,
    () => outbound.getCampaignSequence(workspaceId as string, campaignId as string),
  );

  const { data: seqStats } = useSequenceAnalytics(workspaceId, campaign?.email_sequence);

  useEffect(() => () => clearHeader(), [clearHeader]);

  const runAction = async (fn: () => Promise<Campaign>, ok: string) => {
    setBusy(true);
    try {
      const updated = await fn();
      await mutate(updated, false);
      toast.success(ok);
    } catch (err) {
      toast.error(errorMessage(err, "Could not update the segment"));
    } finally {
      setBusy(false);
    }
  };

  const saveBudget = async () => {
    if (!workspaceId || !campaign) return;
    setSavingBudget(true);
    try {
      const updated = await outbound.updateCampaign(workspaceId, campaign.id, { budget: budgetDraft });
      await mutate(updated, false);
      setEditingBudget(false);
      toast.success("Budget updated");
    } catch (err) {
      toast.error(errorMessage(err, "Could not save the budget"));
    } finally {
      setSavingBudget(false);
    }
  };

  if (!ready || isLoading) return <SectionLoader />;
  if (error || !campaign) {
    return (
      <div className="p-6 text-sm text-gray-500">
        Couldn&apos;t load this segment.{" "}
        <Link className="text-primary hover:underline" href={workspacePath(workspaceId, "/autopilot")}>
          Back to segments
        </Link>
      </div>
    );
  }

  const ws = workspaceId as string;
  const s = campaign.stats ?? ({} as Campaign["stats"]);
  const replyRate = s.sent ? Math.round(((s.replied ?? 0) / s.sent) * 1000) / 10 : null;
  const totalLeads = leads?.count ?? 0;
  const stageCounts: Partial<Record<CampaignLeadStage, number>> = leads?.stage_counts ?? {};
  const hasNext = Boolean(leads?.next);
  const hasPrev = page > 1;
  const done = campaign.status === "completed" || campaign.status === "stopped";

  const toggle = () => {
    if (campaign.status === "active") {
      void runAction(() => outbound.pauseCampaign(ws, campaign.id), "Segment paused");
    } else if (campaign.status === "draft") {
      void runAction(() => outbound.launchCampaign(ws, campaign.id), "Segment launched");
    } else {
      void runAction(() => outbound.resumeCampaign(ws, campaign.id), "Segment resumed");
    }
  };

  const funnel = [
    { label: "Found", value: s.sourced ?? 0, agent: "scout" as AgentId },
    { label: "Enriched", value: s.enriched ?? 0, agent: "scout" as AgentId },
    { label: "Enrolled", value: s.enrolled ?? 0, agent: "quill" as AgentId },
    { label: "Sent", value: s.sent ?? 0, agent: "relay" as AgentId },
    {
      label: "Replied",
      value: s.replied ?? 0,
      agent: "echo" as AgentId,
      hint: replyRate != null ? `${replyRate}% reply rate` : undefined,
    },
    { label: "Positive", value: s.positive ?? 0, agent: "echo" as AgentId, accent: true },
    { label: "Meetings", value: s.meetings ?? 0, agent: "echo" as AgentId, accent: true },
  ];

  return (
    <div className="min-h-full bg-[#fbfbfc] dark:bg-background">
      <div className="mx-auto w-full max-w-6xl px-4 py-8 sm:px-8">
        {/* Intro */}
        <Link
          href={workspacePath(ws, "/autopilot")}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-gray-900 dark:hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Segments
        </Link>
        <div className="mt-2 flex flex-wrap items-start justify-between gap-4">
          <div className="min-w-0 max-w-3xl">
            <div className="flex items-center gap-2.5">
              <h1 className="min-w-0 text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground sm:text-2xl">
                {campaign.name}
              </h1>
            </div>
            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-muted-foreground">
              <span className="inline-flex items-center gap-1.5 font-medium text-gray-700 dark:text-foreground">
                <span
                  className={cn(
                    "h-1.5 w-1.5 rounded-full",
                    STATUS_DOT[campaign.status] ?? "bg-gray-300",
                    campaign.status === "active" && "animate-pulse",
                  )}
                />
                {campaign.status === "active" ? "Live" : CAMPAIGN_STATUS_LABEL[campaign.status] ?? campaign.status}
              </span>
              {campaign.status === "active" && campaign.performance ? (
                <PerformanceBadge performance={campaign.performance} status={campaign.status} />
              ) : null}
              {typeof campaign.fit_score === "number" ? (
                <span className="inline-flex items-center gap-1.5" title="How well this segment fits your offer">
                  <span className="h-1 w-12 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
                    <span
                      className="block h-1 rounded-full bg-primary"
                      style={{ width: `${campaign.fit_score}%` }}
                    />
                  </span>
                  {campaign.fit_score}% fit
                </span>
              ) : null}
              {websiteHost(campaign.source_website) ? (
                <a
                  href={`https://${websiteHost(campaign.source_website)}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  title="The website this segment was suggested from"
                  className="inline-flex items-center gap-1 hover:text-gray-900 hover:underline dark:hover:text-foreground"
                >
                  <Globe className="h-3.5 w-3.5" aria-hidden />
                  From {websiteHost(campaign.source_website)}
                </a>
              ) : null}
              {campaign.auto_created ? (
                <span className="inline-flex items-center gap-1">
                  <AgentAvatar id="atlas" size="xs" /> Opened by Atlas
                </span>
              ) : null}
            </div>
          </div>
          {done || !canChange || campaign.status === "draft" ? null : (
            <Button
              size="sm"
              variant={campaign.status === "active" ? "outline" : "default"}
              className="gap-1.5"
              disabled={busy}
              onClick={toggle}
            >
              {busy ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : campaign.status === "active" ? (
                <Pause className="h-4 w-4" />
              ) : (
                <Play className="h-4 w-4" />
              )}
              {campaign.status === "active" ? "Pause segment" : "Resume segment"}
            </Button>
          )}
        </div>

        {/* Notices */}
        {campaign.mode === "review_first" && !campaign.review_approved && campaign.status === "active" ? (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-primary/20 bg-primary/5 px-4 py-3">
            <div className="flex items-start gap-2.5 text-sm text-gray-800 dark:text-foreground">
              <AgentAvatar id="quill" size="sm" />
              <span>
                <span className="font-semibold">Quill</span> has drafted the first {campaign.review_batch_size ?? 10}{" "}
                emails and is waiting for your review. Check the openers in the Drafted stage below, then approve to let
                Relay start sending.
              </span>
            </div>
            {canChange ? (
              <Button
                size="sm"
                disabled={busy}
                onClick={() => void runAction(() => outbound.approveCampaign(ws, campaign.id), "Approved — sending has started")}
              >
                Approve and start sending
              </Button>
            ) : null}
          </div>
        ) : null}

        {campaign.status === "paused" && campaign.pause_reason ? (
          /by (the )?(user|you)\b/i.test(campaign.pause_reason) ? (
            <div className="mt-5 flex items-center gap-2.5 rounded-2xl border border-gray-200/80 bg-white px-4 py-3 text-sm text-gray-700 dark:border-border dark:bg-card dark:text-foreground">
              <Pause className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
              <span>
                <span className="font-semibold text-gray-950 dark:text-foreground">You paused this segment.</span>{" "}
                Nothing new is found or sent until you resume it.
              </span>
            </div>
          ) : (
            <div className="mt-5 flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
              <AgentAvatar id="atlas" size="sm" />
              <span>
                <span className="font-semibold">Atlas paused this segment:</span> {campaign.pause_reason}
              </span>
            </div>
          )
        ) : null}

        {campaign.status === "draft" ? (
          <>
            {campaign.auto_created && !campaign.mailbox_ids?.length ? (
              <div className={cn(card, "mt-6 flex flex-wrap items-center justify-between gap-3 px-5 py-4")}>
                <div className="flex items-start gap-3">
                  <AgentAvatar id="scout" size="sm" />
                  <div>
                    <p className="text-sm font-semibold text-gray-950 dark:text-foreground">
                      Finds {sampleLabel(campaign.sample_size).toLowerCase()} before a mailbox
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {(s.sourced ?? 0).toLocaleString()} found so far. Connect a mailbox and Scout keeps going every day.
                    </p>
                  </div>
                </div>
                {canChange ? (
                  <Button size="sm" variant="outline" className="gap-1.5" onClick={() => { setSampleDraft(campaign.sample_size ?? 10); setSampleOpen(true); }}>
                    Find more people
                  </Button>
                ) : null}
              </div>
            ) : null}
            <DraftSetup workspaceId={ws} campaign={campaign} canEdit={canChange} canDelete={canDelete}
              onUpdated={(u) => mutate(u, false)} onEditSequence={() => seq.current?.edit()}
              onPreview={() => seq.current?.preview()} />
            <div className="mt-8">
              <CampaignSequence ref={seq} workspaceId={ws} campaign={campaign} canEdit={canChange} />
            </div>
          </>
        ) : (
          <>
        {/* Funnel */}
        <div className={cn(card, "mt-6 flex flex-wrap items-stretch gap-y-3 px-2 py-3")}>
          {funnel.map((f, i) => (
            <div key={f.label} className="flex min-w-[110px] flex-1 items-center">
              <div className="flex-1 px-3 py-1">
                <p className={cn(label, "flex items-center gap-1.5")}>
                  <AgentAvatar id={f.agent} size="xs" />
                  {f.label}
                </p>
                <p
                  className={cn(
                    "mt-1 text-2xl font-semibold tabular-nums tracking-tight",
                    f.accent && f.value ? "text-primary" : "text-gray-950 dark:text-foreground",
                  )}
                >
                  {f.value.toLocaleString()}
                </p>
                <p className="h-4 text-[11px] leading-4 text-muted-foreground">{f.hint ?? ""}</p>
              </div>
              {i < funnel.length - 1 ? <ArrowRight className="h-3.5 w-3.5 shrink-0 text-gray-300" /> : null}
            </div>
          ))}
        </div>

        <TabBar
          tab={tab}
          onTab={setTab}
          counts={{
            sequence: plan ? plan.steps.length : undefined,
            prospects: Object.values(stageCounts).reduce((t: number, v) => t + (v ?? 0), 0).toLocaleString(),
          }}
        />

        {/* Settings + forecast */}
        {tab === "overview" ? (
        <div className="mt-6 grid gap-5 lg:grid-cols-3">
          <div className="lg:col-span-2">
            <Section
              title="How Atlas runs this segment"
              hint="Budget, limits and who it targets."
              agent="atlas"
              action={
                editingBudget || !canChange ? null : (
                  <Button
                    size="sm"
                    variant="ghost"
                    className="gap-1.5 text-muted-foreground"
                    onClick={() => {
                      setBudgetDraft({ ...EMPTY_BUDGET, ...(campaign.budget ?? {}) });
                      setEditingBudget(true);
                    }}
                  >
                    <Settings2 className="h-3.5 w-3.5" /> Edit budget
                  </Button>
                )
              }
            >
              <div className={cn(card, "flex-1 p-5")}>
                {editingBudget ? (
                  <>
                    <BudgetFields value={budgetDraft} onChange={setBudgetDraft} />
                    <div className="mt-4 flex justify-end gap-2">
                      <Button variant="outline" size="sm" onClick={() => setEditingBudget(false)}>
                        Cancel
                      </Button>
                      <Button size="sm" disabled={savingBudget} onClick={() => void saveBudget()}>
                        {savingBudget ? "Saving…" : "Save"}
                      </Button>
                    </div>
                  </>
                ) : (
                  <dl className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4">
                    <div>
                      <dt className={label}>Mode</dt>
                      <dd className="mt-1 text-sm font-medium text-gray-900 dark:text-foreground">
                        {MODE_LABEL[campaign.mode] ?? campaign.mode}
                      </dd>
                    </div>
                    <div>
                      <dt className={label}>Targeting</dt>
                      <dd className="mt-1 text-sm font-medium">
                        <Link className="text-gray-900 hover:text-primary dark:text-foreground" href={workspacePath(ws, "/settings/icp")}>
                          {campaign.icp_name}
                        </Link>
                      </dd>
                    </div>
                    <div>
                      <dt className={label}>Mailboxes</dt>
                      <dd className="mt-1 text-sm font-medium tabular-nums text-gray-900 dark:text-foreground">
                        {campaign.mailbox_ids?.length ?? 0}
                      </dd>
                    </div>
                    <div>
                      <dt className={label}>Emails</dt>
                      <dd className="mt-1 text-sm font-medium">
                        <button
                          type="button"
                          onClick={() => setTab("sequence")}
                          className="inline-flex items-center gap-1.5 text-primary hover:underline"
                        >
                          {campaign.mode === "manual" ? <PenLine className="h-3.5 w-3.5" /> : <AgentAvatar id="quill" size="xs" />}
                          {plan?.steps.length
                            ? `${plan.steps.filter((x) => x.channel === "email").length} emails · view sequence`
                            : campaign.mode === "manual"
                              ? "You write them · build sequence"
                              : "Quill writes them · view sequence"}
                        </button>
                      </dd>
                    </div>
                    <div className="col-span-2">
                      <dt className={label}>Budget</dt>
                      <dd className="mt-1 text-sm font-medium text-gray-900 dark:text-foreground">
                        {describeBudget(campaign.budget)}
                      </dd>
                    </div>
                    <div>
                      <dt className={label}>Website</dt>
                      <dd className="mt-1 truncate text-sm font-medium text-gray-900 dark:text-foreground">
                        {websiteHost(campaign.source_website) || "None"}
                      </dd>
                    </div>
                    <div>
                      <dt className={label}>Created</dt>
                      <dd
                        className="mt-1 text-sm font-medium text-gray-900 dark:text-foreground"
                        title={new Date(campaign.created_at).toLocaleString()}
                      >
                        {new Date(campaign.created_at).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" })}
                      </dd>
                    </div>
                  </dl>
                )}
              </div>
            </Section>
          </div>

          <Section title="Forecast" hint="From your balance and sending capacity.">
            <div className={cn(card, "flex-1 p-5")}>
              {estimate ? (
                <dl className="space-y-3 text-sm">
                  {[
                    ["Cost per prospect", `${formatCredits(estimate.cost_per_lead)} credits`],
                    ["Credits available", formatCredits(estimate.credits_available)],
                    ["Prospects you can reach", `~${estimate.estimated_leads.toLocaleString()}`],
                    ["Daily sending capacity", `${estimate.daily_capacity.toLocaleString()}/day`],
                  ].map(([k, v]) => (
                    <div key={k} className="flex items-center justify-between gap-3">
                      <dt className="text-muted-foreground">{k}</dt>
                      <dd className="font-semibold tabular-nums text-gray-900 dark:text-foreground">{v}</dd>
                    </div>
                  ))}
                  <div className="flex items-center justify-between gap-3 border-t border-gray-100 pt-3 dark:border-border">
                    <dt className="text-muted-foreground">Credits spent</dt>
                    <dd className="font-semibold tabular-nums text-gray-900 dark:text-foreground">
                      {formatCredits(s.credits_spent)}
                    </dd>
                  </div>
                </dl>
              ) : (
                <p className="text-xs text-muted-foreground">Forecast unavailable.</p>
              )}
            </div>
          </Section>
        </div>
        ) : null}

        {tab === "overview" && plan?.steps.length ? (
          <div className="mt-8">
            <Section
              title="Sequence"
              agent={campaign.mode === "manual" ? undefined : "quill"}
              hint="What each person gets, in order. A reply stops the rest."
              action={
                <Button size="sm" variant="ghost" className="gap-1 text-muted-foreground" onClick={() => setTab("sequence")}>
                  Open sequence <ArrowRight className="h-3.5 w-3.5" />
                </Button>
              }
            >
              <ol className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
                {withDays(plan.steps).map((st, i, all) => {
                  const order = all.slice(0, i + 1).filter((x) => x.channel === "email").length;
                  const m = st.channel === "email" ? seqStats?.steps?.find((x) => x.step_order === order) : undefined;
                  return (
                    <li key={i}>
                      <button
                        type="button"
                        onClick={() => setTab("sequence")}
                        className={cn(card, "block h-full w-full p-4 text-left transition-colors hover:border-gray-300 dark:hover:border-white/20")}
                      >
                        <p className="flex items-center justify-between text-[11px] text-muted-foreground">
                          <span className="font-semibold uppercase tracking-[0.06em]">Step {i + 1}</span>
                          <span className="font-mono">{st.day === 0 ? "Day 0" : `Day ${st.day}`}</span>
                        </p>
                        <p className="mt-1.5 line-clamp-2 text-[13px] font-medium text-gray-950 dark:text-foreground">
                          {st.channel === "email"
                            ? renderSample(st.subject || "") || "No subject yet"
                            : st.action === "view_profile" ? "Visits their LinkedIn profile" : "LinkedIn step"}
                        </p>
                        {st.channel === "email" ? (
                          <p className="mt-2 flex gap-3 text-[11px] tabular-nums text-muted-foreground">
                            <span><b className="font-semibold text-gray-900 dark:text-foreground">{m?.sent ?? 0}</b> sent</span>
                            <span><b className="font-semibold text-gray-900 dark:text-foreground">{pct(m?.opened ?? 0, m?.sent ?? 0)}%</b> opened</span>
                            <span><b className="font-semibold text-gray-900 dark:text-foreground">{m?.replied ?? 0}</b> replied</span>
                          </p>
                        ) : (
                          <p className="mt-2 text-[11px] text-muted-foreground">Runs on LinkedIn</p>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ol>
            </Section>
          </div>
        ) : null}

        {tab === "sequence" ? (
          <div className="mt-6">
            <CampaignSequence
              ref={seq}
              workspaceId={ws}
              campaign={campaign}
              canEdit={canChange}
              actions={
                <>
                  {canChange && plan?.steps.length ? (
                    <button type="button" onClick={() => seq.current?.edit()}
                      className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-800 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground">
                      <PenLine className="h-3.5 w-3.5" /> Edit sequence
                    </button>
                  ) : null}
                  <Link href={workspacePath(ws, `/sequences/${campaign.id}`)}
                    className="inline-flex h-8 items-center gap-1.5 rounded-full px-2.5 text-xs font-medium text-muted-foreground hover:text-gray-900 dark:hover:text-foreground">
                    Full analytics <ExternalLink className="h-3 w-3" />
                  </Link>
                </>
              }
            />
          </div>
        ) : null}

        {/* Prospects */}
        {tab === "prospects" ? (
        <div className="mt-6">
          <Section
            title="Prospects"
            agent="scout"
            hint="Found by Scout, written to by Quill, sent by Relay, answered by Echo"
          >
            <div className="mb-3 flex flex-wrap items-center gap-3">
              <div className="inline-flex flex-wrap rounded-xl border border-gray-200/80 bg-white p-1 shadow-sm dark:border-border dark:bg-card">
                {PHASES.map((ph) => {
                  const n = ph.stages.length
                    ? ph.stages.reduce((t, st) => t + (stageCounts[st] ?? 0), 0)
                    : Object.values(stageCounts).reduce((t, v) => t + (v ?? 0), 0);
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

              <div className="relative ml-auto w-full sm:w-60">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                <input
                  type="search"
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setPage(1);
                  }}
                  placeholder="Search name, company or title…"
                  className="h-9 w-full rounded-xl border border-gray-200/80 bg-white pl-8 pr-3 text-xs shadow-sm outline-none transition-shadow placeholder:text-gray-400 focus:border-primary/40 focus:ring-4 focus:ring-primary/10 dark:border-border dark:bg-card"
                />
              </div>
            </div>

            {phase !== "all" || stage !== "all" || debounced ? (
              <div className="-mt-1 mb-3 flex items-center gap-2 text-xs text-muted-foreground">
                Showing {totalLeads.toLocaleString()} prospect{totalLeads === 1 ? "" : "s"}
                <button
                  type="button"
                  onClick={() => {
                    setPhase("all");
                    setStage("all");
                    setQuery("");
                    setPage(1);
                  }}
                  className="inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-medium text-primary hover:bg-primary/10"
                >
                  <X className="h-3 w-3" /> Clear filters
                </button>
              </div>
            ) : null}

            <div className={cn(card, "overflow-hidden shadow-sm")}>
              {leadsLoading && !leads ? (
                <div className="py-10">
                  <SectionLoader />
                </div>
              ) : !leads?.results?.length ? (
                <p className="px-5 py-12 text-center text-sm text-muted-foreground">
                  {phase !== "all" || stage !== "all" || debounced
                      ? "No prospects match these filters."
                      : "No prospects yet."}
                </p>
              ) : (
                <>
                  <div className="overflow-x-auto">
                    <table className="w-full min-w-[820px] text-sm">
                      <thead>
                        <tr className="border-b border-gray-100 text-left dark:border-border">
                          <th className={cn(label, "px-5 py-3")}>Prospect</th>
                          <th className={cn(label, "px-3 py-3")}>Company</th>
                          <th className={cn(label, "px-3 py-3")}>Email</th>
                          <th className={cn(label, "px-3 py-3")}>Stage</th>
                          <th className={cn(label, "px-3 py-3 text-right")}>Credits</th>
                          <th className={cn(label, "px-5 py-3 text-right")}>Updated</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-gray-100 dark:divide-border">
                        {leads.results.map((l) => {
                          const owner = STAGE_AGENT[l.stage] ?? "atlas";
                          return (
                            <tr key={l.id} className="align-top transition-colors hover:bg-gray-50/70 dark:hover:bg-muted/30">
                              <td className="px-5 py-4">
                                {l.lead_id ? (
                                  <Link
                                    className="font-semibold text-gray-950 hover:text-primary dark:text-foreground"
                                    href={`${workspacePath(ws, `/leads/${l.lead_id}`)}?returnTo=${encodeURIComponent(router.asPath)}`}
                                  >
                                    {l.name || "—"}
                                  </Link>
                                ) : (
                                  <span className="font-semibold text-gray-950 dark:text-foreground">{l.name || "—"}</span>
                                )}
                                {l.title ? <p className="text-xs text-muted-foreground">{l.title}</p> : null}
                                {l.personalization?.opener ? (
                                  <p className="mt-1.5 flex max-w-md items-start gap-1.5 text-xs text-gray-600 dark:text-muted-foreground">
                                    <AgentAvatar id="quill" size="xs" className="mt-px" />
                                    <span className="italic">“{l.personalization.opener}”</span>
                                  </p>
                                ) : null}
                              </td>
                              <td className="px-3 py-4 text-gray-700 dark:text-foreground">{l.company || "—"}</td>
                              <td className="px-3 py-4 text-xs text-muted-foreground">{l.email || "—"}</td>
                              <td className="px-3 py-4">
                                <span className="inline-flex items-center gap-1.5 text-xs font-medium text-gray-700 dark:text-foreground">
                                  <span className={cn("h-1.5 w-1.5 rounded-full", STAGE_DOT[l.stage] ?? "bg-gray-300")} />
                                  {STAGE_LABEL[l.stage] ?? l.stage}
                                </span>
                                <p className={cn("mt-0.5 text-[11px]", AGENTS[owner].text)}>{AGENTS[owner].name}</p>
                                {l.error ? (
                                  <p
                                    className={cn(
                                      "mt-1 max-w-[16rem] text-[11px]",
                                      ["skipped", "unsubscribed", "excluded"].includes(l.stage) ? "text-muted-foreground" : "text-red-600",
                                    )}
                                  >
                                    {l.error}
                                  </p>
                                ) : null}
                              </td>
                              <td className="px-3 py-4 text-right tabular-nums text-muted-foreground">
                                {formatCredits(l.credits_spent)}
                              </td>
                              <td
                                className="px-5 py-4 text-right text-xs text-muted-foreground"
                                title={l.updated_at ? new Date(l.updated_at).toLocaleString() : undefined}
                              >
                                {timeAgo(l.updated_at)}
                              </td>
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                  {hasNext || hasPrev ? (
                    <div className="flex items-center justify-between gap-2 border-t border-gray-100 px-5 py-3 text-xs text-muted-foreground dark:border-border">
                      <span>Page {page}</span>
                      <div className="flex items-center gap-1">
                        <button
                          type="button"
                          disabled={!hasPrev}
                          onClick={() => setPage((p) => p - 1)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-gray-100 disabled:opacity-40 dark:hover:bg-muted"
                          aria-label="Previous page"
                        >
                          <ChevronLeft className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          disabled={!hasNext}
                          onClick={() => setPage((p) => p + 1)}
                          className="flex h-8 w-8 items-center justify-center rounded-lg transition-colors hover:bg-gray-100 disabled:opacity-40 dark:hover:bg-muted"
                          aria-label="Next page"
                        >
                          <ChevronRight className="h-4 w-4" />
                        </button>
                      </div>
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </Section>
        </div>
        ) : null}
          </>
        )}
      </div>

      <Dialog open={sampleOpen} onOpenChange={(o) => (o ? null : setSampleOpen(false))}>
        <DialogContent className="w-[96vw] max-w-lg gap-0 overflow-hidden rounded-[20px] p-0">
          <div className="border-b border-gray-100 px-5 py-4 dark:border-border">
            <DialogTitle className="text-[15px] font-semibold">How many people to find</DialogTitle>
            <DialogDescription className="mt-1 text-[12px]">
              This segment finds {sampleLabel(campaign.sample_size).toLowerCase()} and waits for a mailbox ({(s.sourced ?? 0).toLocaleString()} found so far).
            </DialogDescription>
          </div>
          <div className="px-5 py-4">
            <SampleSizePicker
              value={sampleDraft}
              onChange={setSampleDraft}
              costPerLead={estimate ? Number(estimate.cost_per_lead) : undefined}
            />
          </div>
          <div className="flex justify-end gap-2 border-t border-gray-100 bg-gray-50/60 px-5 py-3 dark:border-border dark:bg-background/40">
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setSampleOpen(false)}>Cancel</Button>
            <Button
              size="sm"
              disabled={busy || sampleDraft === (campaign.sample_size ?? 10)}
              onClick={() =>
                void runAction(() => outbound.updateCampaign(ws, campaign.id, { sample_size: sampleDraft }), "Scout is finding them").then(() => setSampleOpen(false))
              }
            >
              Find them
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

SegmentDetailPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default SegmentDetailPage;
