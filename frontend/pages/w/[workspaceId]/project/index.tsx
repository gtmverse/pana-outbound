/**
 * Project: the running outbound work as one workspace you can change.
 * Same steps as the setup (what you sell, segments, companies, people,
 * emails, sending), every step open: edit what you sell, pause or run a
 * segment, change emails that haven't gone out yet, and the send settings.
 *
 * ?site=<host> shows one website's project (a sidebar folder), ?segment=<id>
 * one segment; with neither, the project that's working (else the newest).
 * The switcher on top moves between projects.
 */
import { useEffect, useMemo, useState, type ReactElement } from "react";
import Head from "next/head";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Loader2, Pause, Play, Radio } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import { AutopilotFlow, type FlowKey } from "@/components/outbound/autopilot-flow";
import { ProjectOverview } from "@/components/outbound/project-overview";
import { ConnectMailboxCard } from "@/components/outbound/agent";
import { pageTitle } from "@/lib/brand";
import { cn } from "@/lib/utils";
import { useAccess } from "@/lib/permissions";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { MANUAL_GROUP_KEY, groupSegmentsByWebsite, websiteHost } from "@/lib/segmentGroups";
import { errorMessage, listResults, outbound, type AutostartJob, type Campaign } from "@/lib/outbound";
import { groupRun, setSegmentsRunning } from "@/lib/segmentRun";

const one = (v: string | string[] | undefined) => (Array.isArray(v) ? v[0] : v) || null;

function ProjectPage() {
  const workspaceId = useWorkspaceId() as string | undefined;
  const router = useRouter();
  const site = one(router.query.site);
  const segmentId = one(router.query.segment);
  const access = useAccess();
  const [toggling, setToggling] = useState(false);
  const [tab, setTab] = useState<"overview" | "steps">(segmentId ? "steps" : "overview");
  const [step, setStep] = useState<FlowKey>("segments");

  // Same key as the sidebar and the workspace, so a pause shows everywhere.
  const { data: list, isLoading: listLoading, mutate: mutateCampaigns } = useSWR(
    workspaceId ? ["outbound-campaigns", workspaceId] : null,
    () => outbound.listCampaigns(workspaceId as string),
    { shouldRetryOnError: false, refreshInterval: 30000 },
  );
  const all = useMemo(() => listResults<Campaign>(list).filter((c) => c.status !== "stopped"), [list]);
  const groups = useMemo(() => groupSegmentsByWebsite(all), [all]);
  const segment = segmentId ? all.find((c) => c.id === segmentId) : undefined;
  // No "all": without a site or segment, open the project that's working, else the newest.
  const fallback = useMemo(() => (groups.find((g) => groupRun(g.segments).working.length) ?? groups[0])?.key ?? null, [groups]);
  const siteKey = site ?? (segment ? websiteHost(segment.source_website) || MANUAL_GROUP_KEY : null) ?? fallback;
  useEffect(() => {
    if (!workspaceId || site || segmentId || !fallback) return;
    void router.replace(workspacePath(workspaceId, `/project?site=${encodeURIComponent(fallback)}`), undefined, { shallow: true });
  }, [workspaceId, site, segmentId, fallback, router]);
  // The setup run for this website: it holds what Atlas learned about that company.
  const jobSite = siteKey && siteKey !== MANUAL_GROUP_KEY ? siteKey : null;
  const { data: job, isLoading, mutate } = useSWR<AutostartJob | null>(
    workspaceId ? ["outbound-autostart", workspaceId, jobSite ?? ""] : null,
    () => outbound.getAutostart(workspaceId as string, { site: jobSite }),
    { shouldRetryOnError: false },
  );

  if (!workspaceId || isLoading || listLoading) return <SectionLoader />;

  const group = siteKey ? groups.find((g) => g.key === siteKey) : undefined;
  const inScope = segment ? [segment] : group ? group.segments : [];
  const gr = groupRun(inScope);
  const title = segment ? segment.name : group ? group.label : "Your project";
  const status = gr.sending
    ? `${gr.sending} of ${inScope.length} sending`
    : gr.finding
      ? `Finding people · ${gr.finding} segment${gr.finding === 1 ? "" : "s"}`
      : gr.paused.length
        ? "Paused"
        : "Not started";

  const toggleAll = async () => {
    if (!gr.action) return;
    const run = gr.action === "run";
    setToggling(true);
    try {
      const { ok, failed } = await setSegmentsRunning(workspaceId, gr.ids, run, siteKey);
      if (ok) toast.success(`${run ? "Running" : "Paused"} ${segment ? segment.name : `${ok} segment${ok === 1 ? "" : "s"}`}`);
      if (failed.length) toast.error(errorMessage(failed[0], `Couldn't ${run ? "run" : "pause"} ${failed.length}.`));
      await mutateCampaigns();
    } finally {
      setToggling(false);
    }
  };
  const canToggle = access.can("segments", "edit") && !!gr.action;

  return (
    <>
      <Head>
        <title>{pageTitle(title === "All projects" ? "Project" : title)}</title>
      </Head>
      <div className="mx-auto w-full max-w-[1320px] px-4 pt-6 lg:px-6">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div className="min-w-0">
            <p className="flex items-center gap-2 text-[11px] font-medium uppercase tracking-[0.08em] text-gray-400">
              {segment ? "Segment" : "Project"}
              <span className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[10px] font-semibold normal-case tracking-normal",
                gr.sending ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300"
                  : gr.finding ? "bg-sky-50 text-sky-700 dark:bg-sky-950/40 dark:text-sky-300"
                    : "bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300")}>
                <span className={cn("h-1.5 w-1.5 rounded-full", gr.sending ? "animate-pulse bg-emerald-500" : gr.finding ? "animate-pulse bg-sky-500" : "bg-amber-500")} />
                {status}
              </span>
            </p>
            <h1 className="mt-1 truncate text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground">{title}</h1>
            <p className="text-[13px] text-muted-foreground">Open any step to change it. Changes apply to what hasn&apos;t been sent yet.</p>
          </div>
          <div className="flex items-center gap-2">
            {canToggle ? (
              <Button size="sm" variant={gr.action === "pause" ? "outline" : "default"} className={cn("gap-1.5", gr.action === "pause" && "bg-white dark:bg-card")} disabled={toggling} onClick={() => void toggleAll()}>
                {toggling ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : gr.action === "pause" ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                {gr.action === "pause" ? (segment ? "Pause" : "Pause project") : segment ? "Run" : "Run project"}
              </Button>
            ) : null}
            <Link href={workspacePath(workspaceId, "/live")} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground">
              <Radio className="h-3.5 w-3.5" /> Watch live
            </Link>
          </div>
        </div>

        {/* Overview (running now, done, analytics) | the steps to change */}
        <nav className="mt-5 flex gap-1 border-b border-gray-200 dark:border-border" aria-label="Project views">
          {([["overview", "Overview"], ["steps", "Steps"]] as const).map(([k, label]) => (
            <button key={k} type="button" onClick={() => setTab(k)}
              className={cn("-mb-px border-b-2 px-3 pb-2.5 text-[13px] font-medium transition",
                tab === k ? "border-gray-950 text-gray-950 dark:border-foreground dark:text-foreground" : "border-transparent text-gray-500 hover:text-gray-900 dark:hover:text-foreground")}>
              {label}
            </button>
          ))}
        </nav>
      </div>
      {tab === "overview" && siteKey ? (
        <div className="mx-auto w-full max-w-[1320px] px-4 py-6 lg:px-6">
          <ProjectOverview
            workspaceId={workspaceId}
            site={siteKey}
            companyName={job?.company?.company_name || undefined}
            onOpenStep={(k) => {
              setStep(k);
              setTab("steps");
            }}
          />
        </div>
      ) : (
      <AutopilotFlow
        key={`${siteKey ?? "all"}:${segmentId ?? ""}:${step}`}
        initialStep={step}
        workspaceId={workspaceId}
        job={job ?? null}
        mode="project"
        scope={{ site: segment ? null : siteKey, segment: segmentId }}
        onChanged={() => {
          void mutate();
          void mutateCampaigns();
        }}
        connect={<ConnectMailboxCard workspaceId={workspaceId} />}
      />
      )}
    </>
  );
}

ProjectPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default ProjectPage;
