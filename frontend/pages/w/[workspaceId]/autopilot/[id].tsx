/**
 * One segment: the team's work on the left (chat), and on the right what the
 * segment is (Campaign), who it reaches (Leads), its emails (Sequence) and
 * how it is doing (Progress).
 */
import { useEffect, useRef, useState, type ReactElement, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  BarChart3,
  ExternalLink,
  Globe,
  ListOrdered,
  Loader2,
  Megaphone,
  PanelLeftOpen,
  PanelRightClose,
  Pause,
  PenLine,
  Play,
  Users,
} from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import { DraftSetup } from "@/components/outbound/draft-setup";
import { CampaignSequence, sequencePlanKey, useSequenceAnalytics, type CampaignSequenceHandle } from "@/components/outbound/sequence-view";
import { SampleSizePicker, sampleLabel } from "@/components/outbound/sample-size";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "@/components/ui/dialog";
import { PerformanceBadge } from "@/components/outbound/agent";
import { AgentAvatar } from "@/components/outbound/agents";
import { SegmentChat } from "@/components/outbound/segment/chat-panel";
import { CampaignTab } from "@/components/outbound/segment/campaign-tab";
import { LeadsTab } from "@/components/outbound/segment/leads-tab";
import { ProgressTab } from "@/components/outbound/segment/progress-tab";
import { card } from "@/components/outbound/segment/shared";
import { useHeader } from "@/lib/HeaderContext";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { useAccess } from "@/lib/permissions";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import { websiteHost } from "@/lib/segmentGroups";
import { CAMPAIGN_STATUS_LABEL, errorMessage, outbound, type Campaign, type CampaignStatus } from "@/lib/outbound";

type Tab = "campaign" | "leads" | "sequence" | "progress";
const TABS: Tab[] = ["campaign", "leads", "sequence", "progress"];
/** Links from before the redesign. */
const OLD_TABS: Record<string, Tab> = { overview: "campaign", prospects: "leads" };

const STATUS_PILL: Record<CampaignStatus, string> = {
  active: "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300",
  paused: "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300",
  draft: "bg-gray-100 text-gray-600 dark:bg-muted dark:text-muted-foreground",
  completed: "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300",
  stopped: "bg-gray-100 text-gray-600 dark:bg-muted dark:text-muted-foreground",
};

/** Where the segment is in its life, for the header. */
function stageOf(c: Campaign): string {
  const s = c.stats ?? ({} as Campaign["stats"]);
  if (c.status === "draft") return "Setup";
  if (c.status === "completed" || c.status === "stopped") return "Done";
  if ((s.replied ?? 0) > 0) return "Replies";
  if ((s.sent ?? 0) > 0) return "Outreach";
  if ((s.enrolled ?? 0) > 0 || (s.waiting ?? 0) > 0) return "Writing";
  return "Finding people";
}

function PanelTabs({ tab, onTab, items }: { tab: Tab; onTab: (t: Tab) => void; items: { key: Tab; label: string; icon: ReactNode; count?: ReactNode }[] }) {
  return (
    <div role="tablist" aria-label="Segment" className="flex min-w-0 gap-0.5 overflow-x-auto rounded-xl bg-gray-100/80 p-1 dark:bg-muted">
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
              "inline-flex shrink-0 items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors [&>svg]:h-3.5 [&>svg]:w-3.5",
              on
                ? "bg-white text-gray-950 shadow-sm dark:bg-card dark:text-foreground"
                : "text-gray-500 hover:text-gray-900 dark:hover:text-foreground",
            )}
          >
            {t.icon}
            {t.label}
            {t.count !== undefined ? <span className="text-xs tabular-nums text-gray-400">{t.count}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

function SegmentDetailPage() {
  const router = useRouter();
  const workspaceId = useWorkspaceId();
  const campaignId = typeof router.query.id === "string" ? router.query.id : undefined;
  const { clearHeader } = useHeader();
  const [busy, setBusy] = useState(false);
  const [chatOpen, setChatOpen] = useState(true);
  const [detailsOpen, setDetailsOpen] = useState(true);
  const seq = useRef<CampaignSequenceHandle>(null);
  const [sampleOpen, setSampleOpen] = useState(false);
  const [sampleDraft, setSampleDraft] = useState(10);
  const rawTab = typeof router.query.tab === "string" ? router.query.tab : "";
  const tab: Tab = TABS.includes(rawTab as Tab) ? (rawTab as Tab) : OLD_TABS[rawTab] ?? "campaign";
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
  const { data: insights } = useSWR(
    ready ? ["outbound-campaign-insights", workspaceId, campaignId] : null,
    () => outbound.getCampaignInsights(workspaceId as string, campaignId as string),
    { refreshInterval: 30000, shouldRetryOnError: false },
  );
  const { data: plan } = useSWR(
    ready ? sequencePlanKey(workspaceId as string, campaignId as string) : null,
    () => outbound.getCampaignSequence(workspaceId as string, campaignId as string),
  );
  const { data: seqStats } = useSequenceAnalytics(workspaceId, campaign?.email_sequence);

  useEffect(() => () => clearHeader(), [clearHeader]);

  // Opening the sequence editor from elsewhere: switch tab, then open it once mounted.
  const pending = useRef<"edit" | "preview" | null>(null);
  useEffect(() => {
    const action = pending.current;
    if (tab === "sequence" && action) {
      pending.current = null;
      setTimeout(() => seq.current?.[action](), 0);
    }
  }, [tab]);
  const openSequence = (action: "edit" | "preview") => {
    if (tab === "sequence") return seq.current?.[action]();
    pending.current = action;
    setTab("sequence");
  };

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
  const done = campaign.status === "completed" || campaign.status === "stopped";
  const isDraft = campaign.status === "draft";

  const toggle = () => {
    if (campaign.status === "active") {
      void runAction(() => outbound.pauseCampaign(ws, campaign.id), "Segment paused");
    } else {
      void runAction(() => outbound.resumeCampaign(ws, campaign.id), "Segment resumed");
    }
  };

  const notices: ReactNode[] = [];
  if (campaign.mode === "review_first" && !campaign.review_approved && campaign.status === "active") {
    notices.push(
      <div key="review" className="rounded-2xl border border-primary/20 bg-primary/5 px-3.5 py-3">
        <div className="flex items-start gap-2.5 text-[13px] text-gray-800 dark:text-foreground">
          <AgentAvatar id="quill" size="sm" />
          <span>
            <span className="font-semibold">Quill</span> drafted the first {campaign.review_batch_size ?? 10} emails and is
            waiting for you. Read them in Leads → Writing, then approve to start sending.
          </span>
        </div>
        {canChange ? (
          <div className="mt-2.5 flex justify-end gap-2">
            <Button size="sm" variant="ghost" onClick={() => setTab("leads")}>
              Review
            </Button>
            <Button
              size="sm"
              disabled={busy}
              onClick={() => void runAction(() => outbound.approveCampaign(ws, campaign.id), "Approved. Sending has started")}
            >
              Approve and start sending
            </Button>
          </div>
        ) : null}
      </div>,
    );
  }
  if (campaign.status === "paused" && campaign.pause_reason) {
    notices.push(
      /by (the )?(user|you)\b/i.test(campaign.pause_reason) ? (
        <div key="paused" className="flex items-center gap-2.5 rounded-2xl border border-gray-200/80 bg-gray-50 px-3.5 py-2.5 text-[13px] text-gray-700 dark:border-border dark:bg-muted/40 dark:text-foreground">
          <Pause className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
          <span>
            <span className="font-semibold text-gray-950 dark:text-foreground">You paused this segment.</span> Nothing new is
            found or sent until you resume it.
          </span>
        </div>
      ) : (
        <div key="paused" className="flex items-start gap-2.5 rounded-2xl border border-amber-200 bg-amber-50/70 px-3.5 py-2.5 text-[13px] text-amber-900 dark:border-amber-900/50 dark:bg-amber-950/20 dark:text-amber-200">
          <AgentAvatar id="atlas" size="sm" />
          <span>
            <span className="font-semibold">Atlas paused this segment:</span> {campaign.pause_reason}
          </span>
        </div>
      ),
    );
  }

  const peopleCount = insights?.people ?? s.sourced;
  const tabs = [
    { key: "campaign" as Tab, label: "Campaign", icon: <Megaphone /> },
    { key: "leads" as Tab, label: "Leads", icon: <Users />, count: peopleCount ? peopleCount.toLocaleString() : undefined },
    { key: "sequence" as Tab, label: "Sequence", icon: <ListOrdered />, count: plan?.steps.length || undefined },
    { key: "progress" as Tab, label: "Progress", icon: <BarChart3 /> },
  ];
  const emailSteps = plan ? plan.steps.filter((x) => x.channel === "email").length : undefined;

  const panelBtn =
    "hidden h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-500 hover:bg-gray-100 hover:text-gray-900 lg:flex dark:hover:bg-muted";

  return (
    <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:h-full lg:overflow-hidden">
      {/* Header */}
      <div className="shrink-0 px-4 pb-4 pt-5 sm:px-6">
        <Link
          href={workspacePath(ws, "/autopilot")}
          className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground transition-colors hover:text-gray-900 dark:hover:text-foreground"
        >
          <ArrowLeft className="h-3.5 w-3.5" /> Segments
        </Link>
        <div className="mt-1.5 flex flex-wrap items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-2.5">
            <h1 className="min-w-0 truncate text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground sm:text-2xl">
              {campaign.name}
            </h1>
            <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2.5 py-0.5 text-xs font-medium", STATUS_PILL[campaign.status])}>
              {campaign.status === "active" ? <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" /> : null}
              {campaign.status === "active" ? "Live" : CAMPAIGN_STATUS_LABEL[campaign.status] ?? campaign.status}
            </span>
            <span className="rounded-full bg-gray-100 px-2.5 py-0.5 text-xs font-medium text-gray-600 dark:bg-muted dark:text-muted-foreground">
              Stage: {stageOf(campaign)}
            </span>
            {campaign.status === "active" && campaign.performance ? (
              <PerformanceBadge performance={campaign.performance} status={campaign.status} />
            ) : null}
            {typeof campaign.fit_score === "number" ? (
              <span className="text-xs text-muted-foreground" title="How well this segment fits your offer">
                {campaign.fit_score}% fit
              </span>
            ) : null}
            {websiteHost(campaign.source_website) ? (
              <a
                href={`https://${websiteHost(campaign.source_website)}`}
                target="_blank"
                rel="noopener noreferrer"
                title="The website this segment was suggested from"
                className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-gray-900 hover:underline dark:hover:text-foreground"
              >
                <Globe className="h-3.5 w-3.5" aria-hidden />
                {websiteHost(campaign.source_website)}
              </a>
            ) : null}
          </div>
          {done || !canChange || isDraft ? null : (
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
              {campaign.status === "active" ? "Pause" : "Resume"}
            </Button>
          )}
        </div>
      </div>

      {/* Two panels */}
      <div className="flex flex-col gap-4 px-4 pb-4 sm:px-6 lg:min-h-0 lg:flex-1 lg:flex-row">
        {chatOpen ? (
          <div
            className={cn(
              card,
              "flex flex-col overflow-hidden shadow-sm lg:min-h-0",
              detailsOpen ? "lg:w-[38%] lg:min-w-[340px] lg:max-w-[520px] lg:shrink-0" : "lg:flex-1",
            )}
          >
            <SegmentChat
              workspaceId={ws}
              campaign={campaign}
              notices={notices.length ? notices : undefined}
              onChanged={() => void mutate()}
              onCollapse={detailsOpen ? () => setChatOpen(false) : undefined}
              onShowDetails={detailsOpen ? undefined : () => setDetailsOpen(true)}
            />
          </div>
        ) : null}

        {detailsOpen ? (
          <div className={cn(card, "flex min-w-0 flex-col shadow-sm lg:min-h-0 lg:flex-1")}>
            <div className="flex items-center gap-2 border-b border-gray-100 px-3 py-2.5 dark:border-border">
              {!chatOpen ? (
                <button type="button" onClick={() => setChatOpen(true)} className={panelBtn} title="Show chat" aria-label="Show chat">
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
              ) : null}
              <PanelTabs tab={tab} onTab={setTab} items={tabs} />
              <div className="ml-auto flex items-center gap-1">
                {tab === "sequence" ? (
                  <Link
                    href={workspacePath(ws, `/sequences/${campaign.id}`)}
                    className="hidden items-center gap-1 rounded-lg px-2 py-1 text-xs font-medium text-muted-foreground hover:text-gray-900 sm:inline-flex dark:hover:text-foreground"
                  >
                    Full analytics <ExternalLink className="h-3 w-3" />
                  </Link>
                ) : null}
                {chatOpen ? (
                  <button
                    type="button"
                    onClick={() => setDetailsOpen(false)}
                    className={panelBtn}
                    title="Hide this panel"
                    aria-label="Hide this panel"
                  >
                    <PanelRightClose className="h-4 w-4" />
                  </button>
                ) : null}
              </div>
            </div>

            <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5 sm:px-5">
              {tab === "campaign" ? (
                <>
                  {isDraft ? (
                    <div className="mb-8">
                      {campaign.auto_created && !campaign.mailbox_ids?.length ? (
                        <div className={cn(card, "mb-4 flex flex-wrap items-center justify-between gap-3 px-4 py-3")}>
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
                            <Button
                              size="sm"
                              variant="outline"
                              onClick={() => {
                                setSampleDraft(Math.min(campaign.sample_size || 20, 20));
                                setSampleOpen(true);
                              }}
                            >
                              Find more people
                            </Button>
                          ) : null}
                        </div>
                      ) : null}
                      <DraftSetup
                        workspaceId={ws}
                        campaign={campaign}
                        canEdit={canChange}
                        canDelete={canDelete}
                        onUpdated={(u) => mutate(u, false)}
                        onEditSequence={() => openSequence("edit")}
                        onPreview={() => openSequence("preview")}
                      />
                    </div>
                  ) : null}
                  <CampaignTab
                    workspaceId={ws}
                    campaign={campaign}
                    estimate={estimate}
                    seller={insights?.seller}
                    emailSteps={emailSteps}
                    canEdit={canChange}
                    onUpdated={(u) => mutate(u, false)}
                    onOpenSequence={() => setTab("sequence")}
                  />
                </>
              ) : null}

              {tab === "leads" ? <LeadsTab workspaceId={ws} campaign={campaign} insights={insights} /> : null}

              {tab === "sequence" ? (
                <CampaignSequence
                  ref={seq}
                  workspaceId={ws}
                  campaign={campaign}
                  canEdit={canChange}
                  actions={
                    canChange && plan?.steps.length ? (
                      <button
                        type="button"
                        onClick={() => seq.current?.edit()}
                        className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-800 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground"
                      >
                        <PenLine className="h-3.5 w-3.5" /> Edit sequence
                      </button>
                    ) : null
                  }
                />
              ) : null}

              {tab === "progress" ? <ProgressTab campaign={campaign} insights={insights} seqStats={seqStats} /> : null}
            </div>
          </div>
        ) : null}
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
            <Button variant="outline" size="sm" disabled={busy} onClick={() => setSampleOpen(false)}>
              Cancel
            </Button>
            <Button
              size="sm"
              disabled={busy || sampleDraft === (Math.min(campaign.sample_size || 20, 20))}
              onClick={() =>
                void runAction(() => outbound.updateCampaign(ws, campaign.id, { sample_size: sampleDraft }), "Scout is finding them").then(() =>
                  setSampleOpen(false),
                )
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
