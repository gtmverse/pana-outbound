import { useMemo, type ReactElement } from "react";
import Link from "next/link";
import useSWR from "swr";
import { ArrowRight, Bot, Globe, Inbox, Mail, Plus, Target } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import {
  CampaignStatusBadge,
  Panel,
  StatTile,
} from "@/components/outbound/outbound-ui";
import apiClient from "@/lib/apiClient";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import {
  formatCredits,
  listResults,
  outbound,
  type Campaign,
  type Icp,
} from "@/lib/outbound";

function SetupItem({
  done,
  title,
  description,
  href,
  cta,
  icon: Icon,
}: {
  done: boolean;
  title: string;
  description: string;
  href: string;
  cta: string;
  icon: typeof Globe;
}) {
  return (
    <li className="flex items-start justify-between gap-3 py-3">
      <div className="flex items-start gap-3">
        <span
          className={cn(
            "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
            done ? "bg-emerald-50 text-emerald-600" : "bg-gray-100 text-gray-500",
          )}
        >
          <Icon className="h-3.5 w-3.5" />
        </span>
        <div>
          <p className={cn("text-sm font-medium", done ? "text-gray-500 line-through" : "text-gray-900 dark:text-foreground")}>
            {title}
          </p>
          <p className="text-xs text-gray-500">{description}</p>
        </div>
      </div>
      {done ? null : (
        <Button asChild size="sm" variant="outline">
          <Link href={href}>{cta}</Link>
        </Button>
      )}
    </li>
  );
}

function HomePage() {
  const workspaceId = useWorkspaceId();
  const w = (p: string) => workspacePath(workspaceId, p);

  const { data: campaignsData, isLoading } = useSWR(
    workspaceId ? ["outbound-campaigns", workspaceId] : null,
    () => outbound.listCampaigns(workspaceId as string),
    { shouldRetryOnError: false },
  );
  const { data: profile } = useSWR(
    workspaceId ? ["outbound-company-profile", workspaceId] : null,
    () => outbound.getCompanyProfile(workspaceId as string),
    { shouldRetryOnError: false },
  );
  const { data: icpData } = useSWR(
    workspaceId ? ["outbound-icps", workspaceId] : null,
    () => outbound.listIcps(workspaceId as string),
    { shouldRetryOnError: false },
  );
  const { data: mailboxes } = useSWR(
    workspaceId ? ["outbound-mailboxes", workspaceId] : null,
    () => outbound.listMailboxes(workspaceId as string),
    { shouldRetryOnError: false },
  );
  const { data: credits } = useSWR(
    workspaceId ? ["workspace-credits", workspaceId] : null,
    () => apiClient.getWorkspaceCreditBalance(workspaceId),
    { shouldRetryOnError: false },
  );

  const campaigns = useMemo(() => listResults<Campaign>(campaignsData), [campaignsData]);
  const icps = listResults<Icp>(icpData);
  const totals = useMemo(
    () =>
      campaigns.reduce(
        (acc, c) => ({
          sourced: acc.sourced + (c.stats?.sourced ?? 0),
          sent: acc.sent + (c.stats?.sent ?? 0),
          replied: acc.replied + (c.stats?.replied ?? 0),
          meetings: acc.meetings + (c.stats?.meetings ?? 0),
        }),
        { sourced: 0, sent: 0, replied: 0, meetings: 0 },
      ),
    [campaigns],
  );
  const active = campaigns.filter((c) => c.status === "active").length;
  const hasMailbox = (mailboxes ?? []).some((m) => m.status === "connected");
  const setupDone = {
    profile: profile?.status === "ready",
    icp: icps.length > 0,
    mailbox: hasMailbox,
    campaign: campaigns.length > 0,
  };
  const allSetUp = Object.values(setupDone).every(Boolean);

  if (!workspaceId || isLoading) return <SectionLoader />;

  return (
    <div className="mx-auto max-w-6xl space-y-6 p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold text-gray-900 dark:text-foreground">Outbound overview</h1>
          <p className="text-sm text-gray-500">
            {active
              ? `${active} campaign${active === 1 ? "" : "s"} running on autopilot.`
              : "No campaigns are running right now."}
          </p>
        </div>
        <Button asChild className="gap-1.5">
          <Link href={w("/autopilot/setup")}>
            <Plus className="h-4 w-4" /> New campaign
          </Link>
        </Button>
      </div>

      <div className="grid grid-cols-2 gap-3 md:grid-cols-5">
        <StatTile label="Prospects sourced" value={totals.sourced.toLocaleString()} />
        <StatTile label="Emails sent" value={totals.sent.toLocaleString()} />
        <StatTile
          label="Replies"
          value={totals.replied.toLocaleString()}
          hint={totals.sent ? `${Math.round((totals.replied / totals.sent) * 1000) / 10}% reply rate` : undefined}
        />
        <StatTile label="Meetings" value={totals.meetings.toLocaleString()} />
        <StatTile label="Credits left" value={formatCredits(credits?.balance)} />
      </div>

      <div className="grid gap-5 lg:grid-cols-3">
        <Panel
          title="Campaigns"
          actions={
            <Link className="inline-flex items-center gap-1 text-xs font-medium text-primary hover:underline" href={w("/autopilot")}>
              All campaigns <ArrowRight className="h-3 w-3" />
            </Link>
          }
          className="lg:col-span-2"
        >
          {!campaigns.length ? (
            <div className="flex flex-col items-center py-10 text-center">
              <Bot className="h-8 w-8 text-primary" />
              <p className="mt-3 text-sm font-medium text-gray-900 dark:text-foreground">Start your first autopilot campaign</p>
              <p className="mt-1 max-w-sm text-xs text-gray-500">
                Tell us your website and we&apos;ll suggest who to target, find them and email them for you.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-gray-100 dark:divide-border">
              {campaigns.slice(0, 6).map((c) => (
                <li key={c.id} className="flex items-center justify-between gap-3 py-2.5">
                  <div className="min-w-0">
                    <Link href={w(`/autopilot/${c.id}`)} className="truncate text-sm font-medium hover:underline">
                      {c.name}
                    </Link>
                    <p className="text-xs text-gray-500">
                      {c.stats?.sent ?? 0} sent · {c.stats?.replied ?? 0} replied · {c.stats?.meetings ?? 0} meetings
                    </p>
                  </div>
                  <CampaignStatusBadge status={c.status} />
                </li>
              ))}
            </ul>
          )}
        </Panel>

        {allSetUp ? (
          <Panel title="Shortcuts">
            <ul className="space-y-2 text-sm">
              <li>
                <Link className="inline-flex items-center gap-2 hover:underline" href={w("/email-campaigns/inbox")}>
                  <Inbox className="h-4 w-4 text-gray-400" /> Reply to prospects
                </Link>
              </li>
              <li>
                <Link className="inline-flex items-center gap-2 hover:underline" href={w("/settings/icp")}>
                  <Target className="h-4 w-4 text-gray-400" /> Refine your ICPs
                </Link>
              </li>
              <li>
                <Link className="inline-flex items-center gap-2 hover:underline" href={w("/settings/integrations")}>
                  <Mail className="h-4 w-4 text-gray-400" /> Manage mailboxes
                </Link>
              </li>
            </ul>
          </Panel>
        ) : (
          <Panel title="Get set up" description="Four steps to your first campaign.">
            <ul className="divide-y divide-gray-100 dark:divide-border">
              <SetupItem
                done={setupDone.profile}
                icon={Globe}
                title="Analyse your website"
                description="So emails describe what you sell"
                href={w("/autopilot/setup")}
                cta="Start"
              />
              <SetupItem
                done={setupDone.icp}
                icon={Target}
                title="Define who to target"
                description="Suggested from your site or your own"
                href={w("/settings/icp")}
                cta="Add ICP"
              />
              <SetupItem
                done={setupDone.mailbox}
                icon={Mail}
                title="Connect a mailbox"
                description="Gmail, Outlook or SMTP"
                href={w("/settings/integrations")}
                cta="Connect"
              />
              <SetupItem
                done={setupDone.campaign}
                icon={Bot}
                title="Launch a campaign"
                description="Set a budget or run until credits run out"
                href={w("/autopilot/setup")}
                cta="Launch"
              />
            </ul>
          </Panel>
        )}
      </div>
    </div>
  );
}

HomePage.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};

export default HomePage;
