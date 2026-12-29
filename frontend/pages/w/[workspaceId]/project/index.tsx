/**
 * Project: the running outbound project as one workspace you can change.
 * Same steps as the setup (what you sell, segments, companies, people,
 * emails, sending), every step open: edit what you sell, pause or resume a
 * segment, change emails that haven't gone out yet, and the send settings.
 */
import type { ReactElement } from "react";
import Head from "next/head";
import Link from "next/link";
import useSWR from "swr";
import { Radio } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { AutopilotFlow } from "@/components/outbound/autopilot-flow";
import { ConnectMailboxCard } from "@/components/outbound/agent";
import { pageTitle } from "@/lib/brand";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { outbound, type AutostartJob } from "@/lib/outbound";

function ProjectPage() {
  const workspaceId = useWorkspaceId() as string | undefined;
  const { data: job, isLoading, mutate } = useSWR<AutostartJob | null>(
    workspaceId ? ["outbound-autostart", workspaceId] : null,
    () => outbound.getAutostart(workspaceId as string),
    { shouldRetryOnError: false },
  );

  if (!workspaceId || isLoading) return <SectionLoader />;

  return (
    <>
      <Head>
        <title>{pageTitle("Project")}</title>
      </Head>
      <div className="mx-auto flex w-full max-w-[1320px] flex-wrap items-end justify-between gap-3 px-4 pt-6 lg:px-6">
        <div>
          <h1 className="text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground">Your project</h1>
          <p className="text-[13px] text-muted-foreground">Everything your team runs, in one place. Open any step to change it; changes apply to what hasn't been sent yet.</p>
        </div>
        <Link href={workspacePath(workspaceId, "/live")} className="inline-flex h-8 items-center gap-1.5 rounded-full border border-gray-200 bg-white px-3 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-border dark:bg-card dark:text-foreground">
          <Radio className="h-3.5 w-3.5" /> Watch live
        </Link>
      </div>
      <AutopilotFlow
        workspaceId={workspaceId}
        job={job ?? null}
        mode="project"
        onChanged={() => mutate()}
        connect={<ConnectMailboxCard workspaceId={workspaceId} />}
      />
    </>
  );
}

ProjectPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default ProjectPage;
