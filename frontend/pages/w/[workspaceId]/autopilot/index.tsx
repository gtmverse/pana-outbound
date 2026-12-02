import { useEffect, useMemo, useState, type ReactElement } from "react";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Bot, Pause, Play, Plus } from "lucide-react";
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
import { CampaignStatusBadge, describeBudget } from "@/components/outbound/outbound-ui";
import { useHeader } from "@/lib/HeaderContext";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import {
  errorMessage,
  formatCredits,
  listResults,
  outbound,
  type Campaign,
} from "@/lib/outbound";

function AutopilotCampaignsPage() {
  const workspaceId = useWorkspaceId();
  const { setActions, clearHeader } = useHeader();
  const [busyId, setBusyId] = useState<string | null>(null);

  const { data, error, isLoading, mutate } = useSWR(
    workspaceId ? ["outbound-campaigns", workspaceId] : null,
    () => outbound.listCampaigns(workspaceId as string),
    { refreshInterval: 30000 },
  );
  const campaigns = useMemo(() => listResults<Campaign>(data), [data]);

  useEffect(() => {
    if (!workspaceId) return;
    setActions(
      <Button asChild size="sm" className="gap-1.5">
        <Link href={workspacePath(workspaceId, "/autopilot/setup")}>
          <Plus className="h-4 w-4" /> New campaign
        </Link>
      </Button>,
    );
    return () => clearHeader();
  }, [workspaceId, setActions, clearHeader]);

  const toggle = async (c: Campaign) => {
    if (!workspaceId) return;
    setBusyId(c.id);
    try {
      if (c.status === "active") await outbound.pauseCampaign(workspaceId, c.id);
      else if (c.status === "draft") await outbound.launchCampaign(workspaceId, c.id);
      else await outbound.resumeCampaign(workspaceId, c.id);
      await mutate();
    } catch (err) {
      toast.error(errorMessage(err, "Could not update the campaign"));
    } finally {
      setBusyId(null);
    }
  };

  if (!workspaceId || isLoading) return <SectionLoader />;

  if (error) {
    return (
      <div className="p-6 text-sm text-gray-500">
        Couldn&apos;t load campaigns. Refresh and try again.
      </div>
    );
  }

  if (!campaigns.length) {
    return (
      <div className="flex flex-col items-center justify-center px-6 py-24 text-center">
        <div className="flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary">
          <Bot className="h-6 w-6" />
        </div>
        <h2 className="mt-4 text-base font-semibold text-gray-900 dark:text-foreground">
          No autopilot campaigns yet
        </h2>
        <p className="mt-1 max-w-md text-sm text-gray-500">
          Enter your website, pick who to target, connect a mailbox, and autopilot finds prospects,
          writes personalised emails and sends them within your budget.
        </p>
        <Button asChild className="mt-5 gap-1.5">
          <Link href={workspacePath(workspaceId, "/autopilot/setup")}>
            <Plus className="h-4 w-4" /> Set up your first campaign
          </Link>
        </Button>
      </div>
    );
  }

  return (
    <div className="p-6">
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white dark:border-border dark:bg-card">
        <Table>
          <TableHeader>
            <TableRow>
              <TableHead>Campaign</TableHead>
              <TableHead>Status</TableHead>
              <TableHead className="text-right">Sourced</TableHead>
              <TableHead className="text-right">Sent</TableHead>
              <TableHead className="text-right">Replied</TableHead>
              <TableHead className="text-right">Meetings</TableHead>
              <TableHead className="text-right">Credits</TableHead>
              <TableHead className="w-28" />
            </TableRow>
          </TableHeader>
          <TableBody>
            {campaigns.map((c) => (
              <TableRow key={c.id}>
                <TableCell>
                  <Link
                    href={workspacePath(workspaceId, `/autopilot/${c.id}`)}
                    className="font-medium text-gray-900 hover:underline dark:text-foreground"
                  >
                    {c.name}
                  </Link>
                  <p className="text-xs text-gray-500">
                    {c.icp_name} · {describeBudget(c.budget)}
                  </p>
                </TableCell>
                <TableCell>
                  <CampaignStatusBadge status={c.status} />
                  {c.status === "paused" && c.pause_reason ? (
                    <p className="mt-1 max-w-[14rem] text-[11px] text-amber-700">{c.pause_reason}</p>
                  ) : null}
                </TableCell>
                <TableCell className="text-right tabular-nums">{c.stats?.sourced ?? 0}</TableCell>
                <TableCell className="text-right tabular-nums">{c.stats?.sent ?? 0}</TableCell>
                <TableCell className="text-right tabular-nums">{c.stats?.replied ?? 0}</TableCell>
                <TableCell className="text-right tabular-nums">{c.stats?.meetings ?? 0}</TableCell>
                <TableCell className="text-right tabular-nums">
                  {formatCredits(c.stats?.credits_spent)}
                </TableCell>
                <TableCell className="text-right">
                  {c.status === "completed" || c.status === "stopped" ? null : (
                    <Button
                      size="sm"
                      variant="outline"
                      className="gap-1"
                      disabled={busyId === c.id}
                      onClick={() => void toggle(c)}
                    >
                      {c.status === "active" ? (
                        <>
                          <Pause className="h-3.5 w-3.5" /> Pause
                        </>
                      ) : (
                        <>
                          <Play className="h-3.5 w-3.5" /> {c.status === "draft" ? "Launch" : "Resume"}
                        </>
                      )}
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      </div>
    </div>
  );
}

AutopilotCampaignsPage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default AutopilotCampaignsPage;
