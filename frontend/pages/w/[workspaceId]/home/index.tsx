/**
 * Agent home. Three states, chosen automatically:
 * 1. Nothing set up yet → "Enter your website" hero.
 * 2. Autostart job running / waiting on the user / failed → live pipeline.
 * 3. Agent running → dashboard (KPIs, segments, hot leads, activity).
 */
import { useEffect, useMemo, useState, type ReactElement } from "react";
import Head from "next/head";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { AgentProgress, AutostartHero } from "@/components/outbound/agent";
import { AgentConsole } from "@/components/outbound/agent-console";
import apiClient from "@/lib/apiClient";
import { pageTitle } from "@/lib/brand";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import {
  listResults,
  outbound,
  type AutostartJob,
  type Campaign,
  type Overview,
} from "@/lib/outbound";

/** Used when the overview endpoint is unavailable: derive what we can from campaigns. */
function overviewFromCampaigns(campaigns: Campaign[], credits: unknown, mailboxes: number): Overview {
  const sum = (k: keyof Campaign["stats"]) =>
    campaigns.reduce((acc, c) => acc + Number(c.stats?.[k] ?? 0), 0);
  const balance = (credits as { balance?: number | string } | null)?.balance ?? 0;
  return {
    profile: null,
    job: null,
    credits: { available: balance, spent_7d: 0, spent_total: sum("credits_spent") },
    counts: {
      prospects: sum("sourced"),
      emailed: sum("sent"),
      replies: sum("replied"),
      hot_leads: sum("positive"),
      meetings: sum("meetings"),
    },
    cost_per_hot_lead: sum("positive") ? sum("credits_spent") / sum("positive") : null,
    blocker: "",
    mailboxes_connected: mailboxes,
    segments: campaigns.map((c) => ({
      campaign_id: c.id,
      icp_id: c.icp,
      name: c.name,
      description: c.icp_name,
      fit_score: c.fit_score ?? null,
      status: c.status,
      pause_reason: c.pause_reason ?? "",
      performance: c.performance ?? "learning",
      prospects: c.stats?.sourced ?? 0,
      sent: c.stats?.sent ?? 0,
      replies: c.stats?.replied ?? 0,
      hot_leads: c.stats?.positive ?? 0,
      reply_rate: c.stats?.sent ? (c.stats.replied ?? 0) / c.stats.sent : null,
      credits_spent: c.stats?.credits_spent ?? 0,
    })),
    hot_leads: [],
    activity: [],
  };
}

function HomePage() {
  const workspaceId = useWorkspaceId() as string | undefined;
  const router = useRouter();
  const [editing, setEditing] = useState(false);

  const {
    data: job,
    isLoading: jobLoading,
    mutate: mutateJob,
  } = useSWR<AutostartJob | null>(
    workspaceId ? ["outbound-autostart", workspaceId] : null,
    () => outbound.getAutostart(workspaceId as string),
    {
      shouldRetryOnError: false,
      refreshInterval: (latest) => (latest?.status === "running" ? 2000 : latest?.status === "waiting" ? 10000 : 0),
    },
  );

  const {
    data: overview,
    isLoading: overviewLoading,
    mutate: mutateOverview,
  } = useSWR<Overview | null>(
    workspaceId ? ["outbound-overview", workspaceId] : null,
    () => outbound.getOverview(workspaceId as string),
    { shouldRetryOnError: false, refreshInterval: 30000 },
  );

  // Fallback data only when the overview endpoint isn't there.
  const needFallback = !overviewLoading && overview === null;
  const { data: campaignsData } = useSWR(
    workspaceId && needFallback ? ["outbound-campaigns", workspaceId] : null,
    () => outbound.listCampaigns(workspaceId as string),
    { shouldRetryOnError: false },
  );
  const { data: credits } = useSWR(
    workspaceId && needFallback ? ["workspace-credits", workspaceId] : null,
    () => apiClient.getWorkspaceCreditBalance(workspaceId),
    { shouldRetryOnError: false },
  );
  const { data: mailboxes } = useSWR(
    workspaceId && needFallback ? ["outbound-mailboxes", workspaceId] : null,
    () => outbound.listMailboxes(workspaceId as string),
    { shouldRetryOnError: false },
  );

  const effectiveOverview = useMemo<Overview | null>(() => {
    if (overview) return overview;
    const campaigns = listResults<Campaign>(campaignsData);
    if (!needFallback || campaigns.length === 0) return null;
    return overviewFromCampaigns(
      campaigns,
      credits,
      (mailboxes ?? []).filter((m) => m.status === "connected").length,
    );
  }, [overview, campaignsData, credits, mailboxes, needFallback]);

  // Back from mailbox OAuth: confirm and let the agent pick up.
  useEffect(() => {
    const flag = router.query.mailbox;
    if (!flag) return;
    if (flag === "connected") {
      toast.success("Mailbox connected. Your agent starts sending now.");
      mutateJob();
      mutateOverview();
    } else if (flag === "error") {
      toast.error("The mailbox wasn't connected. Try again.");
    }
    const { mailbox: _m, ...rest } = router.query;
    router.replace({ pathname: router.pathname, query: rest }, undefined, { shallow: true });
  }, [router, mutateJob, mutateOverview]);

  // When the job finishes, refresh the dashboard numbers.
  useEffect(() => {
    if (job && job.status !== "running") mutateOverview();
  }, [job?.status, mutateOverview]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!workspaceId || jobLoading || overviewLoading) {
    return <SectionLoader />;
  }

  const refresh = () => Promise.all([mutateJob(), mutateOverview()]);

  const hasSegments = (effectiveOverview?.segments?.length ?? 0) > 0;

  let content: ReactElement;
  if (editing) {
    content = (
      <AutostartHero
        workspaceId={workspaceId}
        initialWebsite={job?.website_url || effectiveOverview?.profile?.website_url || ""}
        initialDescription={job?.description || ""}
        restart
        onStarted={(started) => {
          setEditing(false);
          mutateJob(started, { revalidate: true });
        }}
      />
    );
  } else if (job && (job.status === "running" || job.status === "failed" || (job.status === "waiting" && (!hasSegments || job.blocker === "review")))) {
    content = (
      <AgentProgress workspaceId={workspaceId} job={job} onRetry={refresh} onEdit={() => setEditing(true)} />
    );
  } else if (job && job.status === "waiting" && job.blocker === "mailbox") {
    // Campaigns exist but nothing can send yet: keep the user on the setup screen.
    content = <AgentProgress workspaceId={workspaceId} job={job} onRetry={refresh} />;
  } else if (effectiveOverview && (hasSegments || job)) {
    content = (
      <AgentConsole
        workspaceId={workspaceId}
        overview={effectiveOverview}
        onChanged={refresh}
        onEdit={() => setEditing(true)}
      />
    );
  } else {
    content = (
      <AutostartHero
        workspaceId={workspaceId}
        initialWebsite={effectiveOverview?.profile?.website_url || ""}
        onStarted={(started) => {
          mutateJob(started, { revalidate: true });
        }}
      />
    );
  }

  return (
    <>
      <Head>
        <title>{pageTitle("Your team")}</title>
      </Head>
      {content}
    </>
  );
}

HomePage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default HomePage;
