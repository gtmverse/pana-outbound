import { useEffect, useState, type ReactElement } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Pause, Play, Settings2 } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import {
  BudgetFields,
  CampaignStatusBadge,
  Panel,
  StageBadge,
  StatTile,
  describeBudget,
} from "@/components/outbound/outbound-ui";
import { useHeader } from "@/lib/HeaderContext";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import {
  EMPTY_BUDGET,
  STAGE_LABEL,
  errorMessage,
  formatCredits,
  outbound,
  type Campaign,
  type CampaignBudget,
  type CampaignLeadStage,
} from "@/lib/outbound";

const STAGE_FILTERS: ("all" | CampaignLeadStage)[] = [
  "all",
  "sourced",
  "enriched",
  "verified",
  "drafted",
  "enrolled",
  "replied",
  "bounced",
  "finished",
  "skipped",
  "failed",
];

function AutopilotCampaignDetailPage() {
  const router = useRouter();
  const workspaceId = useWorkspaceId();
  const campaignId = typeof router.query.id === "string" ? router.query.id : undefined;
  const { setTitle, setSubtitle, setActions, clearHeader } = useHeader();
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<"all" | CampaignLeadStage>("all");
  const [page, setPage] = useState(1);
  const [editingBudget, setEditingBudget] = useState(false);
  const [budgetDraft, setBudgetDraft] = useState<CampaignBudget>(EMPTY_BUDGET);
  const [savingBudget, setSavingBudget] = useState(false);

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
    ready ? ["outbound-campaign-leads", workspaceId, campaignId, stage, page] : null,
    () =>
      outbound.listCampaignLeads(workspaceId as string, campaignId as string, {
        stage,
        page,
      }),
    { keepPreviousData: true, refreshInterval: 30000 },
  );

  const runAction = async (fn: () => Promise<Campaign>, ok: string) => {
    setBusy(true);
    try {
      const updated = await fn();
      await mutate(updated, false);
      toast.success(ok);
    } catch (err) {
      toast.error(errorMessage(err, "Could not update the campaign"));
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!campaign || !workspaceId) return;
    setTitle(campaign.name);
    setSubtitle(<CampaignStatusBadge status={campaign.status} />);
    const done = campaign.status === "completed" || campaign.status === "stopped";
    setActions(
      done ? null : (
        <Button
          size="sm"
          variant={campaign.status === "active" ? "outline" : "default"}
          className="gap-1.5"
          disabled={busy}
          onClick={() => {
            if (campaign.status === "active") {
              void runAction(() => outbound.pauseCampaign(workspaceId, campaign.id), "Campaign paused");
            } else if (campaign.status === "draft") {
              void runAction(() => outbound.launchCampaign(workspaceId, campaign.id), "Campaign launched");
            } else {
              void runAction(() => outbound.resumeCampaign(workspaceId, campaign.id), "Campaign resumed");
            }
          }}
        >
          {campaign.status === "active" ? (
            <>
              <Pause className="h-4 w-4" /> Pause
            </>
          ) : (
            <>
              <Play className="h-4 w-4" /> {campaign.status === "draft" ? "Launch" : "Resume"}
            </>
          )}
        </Button>
      ),
    );
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [campaign, busy, workspaceId]);

  useEffect(() => () => clearHeader(), [clearHeader]);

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
        Couldn&apos;t load this campaign.{" "}
        <Link className="text-primary hover:underline" href={workspacePath(workspaceId, "/autopilot")}>
          Back to campaigns
        </Link>
      </div>
    );
  }

  const s = campaign.stats ?? ({} as Campaign["stats"]);
  const replyRate = s.sent ? Math.round(((s.replied ?? 0) / s.sent) * 1000) / 10 : null;
  const totalLeads = leads?.count ?? 0;
  const hasNext = Boolean(leads?.next);
  const hasPrev = page > 1;

  return (
    <div className="space-y-5 p-6">
      {campaign.mode === "review_first" && !campaign.review_approved && campaign.status === "active" ? (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-blue-200 bg-blue-50 px-4 py-3 text-sm text-blue-900">
          <span>
            Review first: the first {campaign.review_batch_size ?? 10} prospects wait as drafts until you approve.
            Check their openers in the Drafted stage below, then approve to start sending.
          </span>
          <Button
            size="sm"
            disabled={busy}
            onClick={() =>
              workspaceId && void runAction(() => outbound.approveCampaign(workspaceId, campaign.id), "Approved — sending has started")
            }
          >
            Approve and start sending
          </Button>
        </div>
      ) : null}

      {campaign.status === "paused" && campaign.pause_reason ? (
        <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
          Paused: {campaign.pause_reason}
        </div>
      ) : null}

      <div className="grid grid-cols-2 gap-3 md:grid-cols-4 xl:grid-cols-8">
        <StatTile label="Sourced" value={s.sourced ?? 0} />
        <StatTile label="Enriched" value={s.enriched ?? 0} />
        <StatTile label="Enrolled" value={s.enrolled ?? 0} />
        <StatTile label="Sent" value={s.sent ?? 0} />
        <StatTile label="Replied" value={s.replied ?? 0} hint={replyRate != null ? `${replyRate}% reply rate` : undefined} />
        <StatTile label="Positive" value={s.positive ?? 0} />
        <StatTile label="Meetings" value={s.meetings ?? 0} />
        <StatTile label="Credits spent" value={formatCredits(s.credits_spent)} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel
          title="Budget & limits"
          description={describeBudget(campaign.budget)}
          actions={
            editingBudget ? null : (
              <Button
                size="sm"
                variant="outline"
                className="gap-1.5"
                onClick={() => {
                  setBudgetDraft({ ...EMPTY_BUDGET, ...(campaign.budget ?? {}) });
                  setEditingBudget(true);
                }}
              >
                <Settings2 className="h-3.5 w-3.5" /> Edit
              </Button>
            )
          }
          className="lg:col-span-2"
        >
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
            <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-4">
              <div>
                <dt className="text-xs text-gray-500">Mode</dt>
                <dd className="font-medium">{campaign.mode === "autopilot" ? "Full autopilot" : "Review first"}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">ICP</dt>
                <dd className="font-medium">
                  <Link className="hover:underline" href={workspacePath(workspaceId, "/settings/icp")}>
                    {campaign.icp_name}
                  </Link>
                </dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Mailboxes</dt>
                <dd className="font-medium">{campaign.mailbox_ids?.length ?? 0}</dd>
              </div>
              <div>
                <dt className="text-xs text-gray-500">Email sequence</dt>
                <dd className="font-medium">
                  {campaign.email_sequence ? (
                    <Link
                      className="text-primary hover:underline"
                      href={workspacePath(workspaceId, `/email-campaigns/sequences/${campaign.email_sequence}`)}
                    >
                      Open
                    </Link>
                  ) : (
                    "Not generated yet"
                  )}
                </dd>
              </div>
            </dl>
          )}
        </Panel>

        <Panel title="Forecast" description="Based on your balance and sending capacity.">
          {estimate ? (
            <dl className="space-y-2 text-sm">
              <div className="flex justify-between">
                <dt className="text-gray-500">Cost per prospect</dt>
                <dd className="font-medium tabular-nums">{formatCredits(estimate.cost_per_lead)} credits</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-gray-500">Credits available</dt>
                <dd className="font-medium tabular-nums">{formatCredits(estimate.credits_available)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-gray-500">Prospects you can reach</dt>
                <dd className="font-medium tabular-nums">~{estimate.estimated_leads.toLocaleString()}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-gray-500">Daily sending capacity</dt>
                <dd className="font-medium tabular-nums">{estimate.daily_capacity.toLocaleString()}/day</dd>
              </div>
            </dl>
          ) : (
            <p className="text-xs text-gray-500">Forecast unavailable.</p>
          )}
        </Panel>
      </div>

      <Panel title="Prospect pipeline" description={`${totalLeads.toLocaleString()} prospects${stage === "all" ? "" : ` · ${STAGE_LABEL[stage]}`}`}>
        <div className="mb-3 flex flex-wrap gap-1.5">
          {STAGE_FILTERS.map((st) => (
            <button
              key={st}
              type="button"
              onClick={() => {
                setStage(st);
                setPage(1);
              }}
              className={cn(
                "rounded-full border px-2.5 py-1 text-xs font-medium",
                stage === st
                  ? "border-primary bg-primary/10 text-primary"
                  : "border-gray-200 text-gray-600 hover:bg-gray-50 dark:border-border",
              )}
            >
              {st === "all" ? "All" : STAGE_LABEL[st]}
            </button>
          ))}
        </div>
        {leadsLoading && !leads ? (
          <SectionLoader />
        ) : !leads?.results?.length ? (
          <p className="py-8 text-center text-sm text-gray-500">
            {campaign.status === "draft"
              ? "Launch the campaign to start sourcing prospects."
              : "No prospects in this stage yet."}
          </p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead>Name</TableHead>
                    <TableHead>Company</TableHead>
                    <TableHead>Email</TableHead>
                    <TableHead>Stage</TableHead>
                    <TableHead className="text-right">Credits</TableHead>
                    <TableHead>Updated</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {leads.results.map((l) => (
                    <TableRow key={l.id}>
                      <TableCell>
                        {l.lead_id ? (
                          <Link
                            className="font-medium hover:underline"
                            href={`${workspacePath(workspaceId, `/leads/${l.lead_id}`)}?returnTo=${encodeURIComponent(router.asPath)}`}
                          >
                            {l.name || "—"}
                          </Link>
                        ) : (
                          <span className="font-medium">{l.name || "—"}</span>
                        )}
                        {l.title ? <p className="text-xs text-gray-500">{l.title}</p> : null}
                        {l.personalization?.opener ? (
                          <p className="mt-1 max-w-md text-xs italic text-gray-600">“{l.personalization.opener}”</p>
                        ) : null}
                      </TableCell>
                      <TableCell>{l.company || "—"}</TableCell>
                      <TableCell className="text-xs">{l.email || "—"}</TableCell>
                      <TableCell>
                        <StageBadge stage={l.stage} />
                        {l.error ? <p className="mt-1 max-w-[16rem] text-[11px] text-red-600">{l.error}</p> : null}
                      </TableCell>
                      <TableCell className="text-right tabular-nums">{formatCredits(l.credits_spent)}</TableCell>
                      <TableCell className="text-xs text-gray-500">
                        {l.updated_at ? new Date(l.updated_at).toLocaleString() : "—"}
                      </TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
            </div>
            {hasNext || hasPrev ? (
              <div className="mt-3 flex items-center justify-end gap-2 text-xs text-gray-500">
                <span>Page {page}</span>
                <Button size="sm" variant="outline" disabled={!hasPrev} onClick={() => setPage((p) => p - 1)}>
                  Previous
                </Button>
                <Button size="sm" variant="outline" disabled={!hasNext} onClick={() => setPage((p) => p + 1)}>
                  Next
                </Button>
              </div>
            ) : null}
          </>
        )}
      </Panel>
    </div>
  );
}

AutopilotCampaignDetailPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default AutopilotCampaignDetailPage;
