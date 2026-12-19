// @ts-nocheck
import { readSafeReturnTo } from "@/lib/record-detail-ui";
import { useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  CalendarClock,
  Radio,
  Inbox,
  ChartNoAxesColumn,
  ChevronRight,
  Coins,
  MessageSquareReply,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Target,
  UserStar,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/brand-logo";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupAction,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { resolveListReturnUrl } from "@/lib/listReturnUrl";
import { tryLeaveRecordDetailToPath } from "@/lib/record-detail-ui";
import { formatBadgeCount } from "@/lib/useInboxUnread";
import { listResults, outbound } from "@/lib/outbound";
import { useForYouCount } from "@/lib/useForYou";
import { useAccess } from "@/lib/permissions";
import { AGENTS, AgentAvatar, AgentStack, agentStates } from "@/components/outbound/agents";

/**
 * Stable key for sidebar active state: /home, /leads, /autopilot, …
 * Paths are always /w/{workspaceId}/…
 */
function appRelativePath(absPath, workspaceId) {
  const raw = absPath == null ? "" : String(absPath);
  const p = raw.split("?")[0] || "";
  if (!workspaceId) return null;

  const wsPrefix = `/w/${workspaceId}`;
  if (p === wsPrefix) return "/home";
  if (!p.startsWith(`${wsPrefix}/`)) return null;
  const tail = p.slice(wsPrefix.length + 1);
  if (!tail) return "/home";
  return `/${tail}`;
}

function formatCreditCount(raw) {
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n)) return "0";
  return Math.max(0, Math.round(n)).toLocaleString();
}

const CAMPAIGN_BUILDER_ROUTES = [
  "/w/[workspaceId]/email-campaigns/sequences/[id]",
  "/w/[workspaceId]/email-campaigns/broadcasts/[id]",
  "/w/[workspaceId]/whatsapp-campaigns/[id]",
  "/w/[workspaceId]/linkedin-campaigns/sequences/create",
  "/w/[workspaceId]/linkedin-campaigns/sequences/[id]",
  "/w/[workspaceId]/campaigns/combined/create",
  "/w/[workspaceId]/campaigns/combined/[id]",
];

const TONE = {
  live: { dot: "bg-emerald-500", ping: true, text: "text-emerald-700 dark:text-emerald-400" },
  busy: { dot: "bg-sky-500", ping: true, text: "text-sky-700 dark:text-sky-400" },
  warn: { dot: "bg-amber-500", ping: false, text: "text-amber-700 dark:text-amber-400" },
  error: { dot: "bg-red-500", ping: false, text: "text-red-600 dark:text-red-400" },
  idle: { dot: "bg-gray-300 dark:bg-gray-600", ping: false, text: "text-muted-foreground" },
};

/** One-line agent state for the sidebar card, from the overview's latest job. */
function agentStatus(overview) {
  // Still loading: say nothing rather than flash "Not started".
  if (overview === undefined) return { tone: "idle", label: "", hint: "\u00a0" };
  const job = overview?.job;
  if (!job) return { tone: "idle", label: "Not started", hint: "Set up in one step" };
  if (overview?.team_paused || (job.status === "waiting" && job.blocker === "paused")) {
    return { tone: "warn", label: "Paused", hint: "Resume on the Live page" };
  }
  if (job.status === "running" && job.stalled) return { tone: "warn", label: "Stuck", hint: "Open to start over" };
  if (job.status === "running") return { tone: "busy", label: "Working", hint: "Building your pipeline" };
  if (job.status === "failed") return { tone: "error", label: "Needs attention", hint: "Open to retry" };
  if (job.status === "waiting" || overview?.blocker) {
    const blocker = overview?.blocker || job.blocker;
    if (blocker === "mailbox") return { tone: "warn", label: "Paused", hint: "Connect a mailbox" };
    if (blocker === "credits") return { tone: "warn", label: "Paused", hint: "Out of credits" };
    return { tone: "warn", label: "Waiting", hint: "Action needed" };
  }
  const hot = overview?.counts?.hot_leads || 0;
  return {
    tone: "live",
    label: "Live",
    hint: hot ? `${hot} hot lead${hot === 1 ? "" : "s"} so far` : "Autopilot is on",
  };
}

function StatusDot({ tone, className = "" }) {
  const t = TONE[tone] || TONE.idle;
  return (
    <span className={cn("relative inline-flex h-2 w-2 shrink-0", className)}>
      {t.ping ? (
        <span className={cn("absolute inline-flex h-full w-full animate-ping rounded-full opacity-60", t.dot)} />
      ) : null}
      <span className={cn("relative inline-flex h-2 w-2 rounded-full", t.dot)} />
    </span>
  );
}

function CountBadge({ value, tone = "primary" }) {
  if (!value) return null;
  return (
    <span
      className={cn(
        "ml-auto flex h-[18px] min-w-[18px] items-center justify-center rounded-full px-1.5 text-[10px] font-semibold tabular-nums",
        tone === "primary"
          ? "bg-primary text-primary-foreground"
          : "bg-gray-200 text-gray-700 dark:bg-muted dark:text-muted-foreground",
      )}
    >
      {value}
    </span>
  );
}

const itemClass = (active) =>
  cn(
    "h-8 gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors",
    active
      ? "!bg-white !text-gray-950 shadow-sm ring-1 ring-black/[0.06] dark:!bg-sidebar-accent dark:!text-white dark:ring-white/10"
      : "text-gray-600 hover:bg-black/[0.04] hover:text-gray-950 dark:text-gray-300 dark:hover:bg-sidebar-accent dark:hover:text-white",
  );

export default function LayoutSidebar() {
  const router = useRouter();
  const { open, setOpen, isMobile, toggleSidebar } = useSidebar();
  /** Icon rail (desktop only): mobile sheet always uses the expanded header. */
  const collapsed = Boolean(!isMobile && !open);

  // Campaign builders need the width: collapse on entering one, and re-open on leaving
  // only if we were the ones who collapsed it (a user's own choice is left alone).
  const inCampaignBuilder = CAMPAIGN_BUILDER_ROUTES.includes(router.pathname);
  const autoCollapsedRef = useRef(false);
  useEffect(() => {
    if (isMobile) return;
    if (inCampaignBuilder && open && !autoCollapsedRef.current) {
      autoCollapsedRef.current = true;
      setOpen(false);
    } else if (!inCampaignBuilder && autoCollapsedRef.current) {
      autoCollapsedRef.current = false;
      setOpen(true);
    }
    // Only route changes drive this; a manual toggle inside a builder must stick.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [inCampaignBuilder, isMobile]);

  const { data: userData, error } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userData?.active_workspace?.id;
  const planPending = !userData && !error;

  // A prospect opened from another list carries ?returnTo=<list url>;
  // highlight the section the user came from.
  const leadReturnTo = router.pathname.startsWith("/w/[workspaceId]/leads/")
    ? readSafeReturnTo(router.query)
    : null;
  const rawRel = appRelativePath(leadReturnTo || router.asPath, workspaceId);
  const rel = rawRel ? rawRel.replace(/\/+$/, "") : rawRel;

  const under = (prefix) => rel === prefix || Boolean(rel?.startsWith(`${prefix}/`));

  const isActive = (path) => {
    if (rel == null || workspaceId == null || path == null) return false;
    const t = (appRelativePath(String(path), workspaceId) || "").replace(/\/+$/, "");
    if (!t) return false;
    switch (t) {
      case "/home":
        return under("/home") || rel === "/dashboard";
      case "/replies":
        // The full email inbox is reached from Replies, so it lights Replies.
        return under("/replies") || under("/email-campaigns/inbox") || under("/email-campaigns/replies");
      case "/autopilot":
        // Segments own their campaigns and the sequences behind them.
        return (
          under("/autopilot") ||
          (!under("/email-campaigns/inbox") &&
            !under("/email-campaigns/replies") &&
            (under("/email-campaigns") || under("/linkedin-campaigns") || under("/whatsapp-campaigns") || under("/campaigns")))
        );
      case "/leads":
        return under("/leads") || under("/accounts");
      case "/demo-bookings":
        return under("/demo-bookings") || under("/meetings");
      case "/settings":
        return under("/settings") && !under("/settings/plans");
      default:
        return under(t);
    }
  };

  const handleNavClick = (event, href) => {
    if (!workspaceId || href == null) return;
    const suffix = appRelativePath(String(href), workspaceId);
    if (suffix == null) return;
    if (tryLeaveRecordDetailToPath(router, workspaceId, suffix)) {
      event.preventDefault();
      return;
    }
    // Recover when URL shows the list route but the detail page is still mounted.
    if (suffix === "/demo-bookings" && router.pathname === "/w/[workspaceId]/demo-bookings" && router.query.id) {
      event.preventDefault();
      window.location.assign(String(href));
    }
  };

  // Same key as the Agent page, so both share one request.
  const { data: overview } = useSWR(
    workspaceId ? ["outbound-overview", workspaceId] : null,
    () => outbound.getOverview(workspaceId),
    { shouldRetryOnError: false, refreshInterval: 30000 },
  );
  const { data: repliesToApprove } = useSWR(
    workspaceId ? ["sidebar-replies-to-approve", workspaceId] : null,
    () => outbound.listReplies(workspaceId, { action: "draft_ready" }),
    { shouldRetryOnError: false, refreshInterval: 30000 },
  );
  const approveCount = repliesToApprove?.length || 0;
  const { count: forYouCount } = useForYouCount(workspaceId);

  // Recently touched segments, shown under "Segments" (same key as the Segments page).
  const { data: campaignsData } = useSWR(
    workspaceId ? ["outbound-campaigns", workspaceId] : null,
    () => outbound.listCampaigns(workspaceId),
    { shouldRetryOnError: false, refreshInterval: 60000 },
  );
  const allCampaigns = listResults(campaignsData).filter((c) => c.status !== "stopped");
  const campaignCount = allCampaigns.length;
  const recentSegments = [...allCampaigns]
    .sort((a, b) => new Date(b.updated_at).getTime() - new Date(a.updated_at).getTime())
    .slice(0, 5);

  const { data: creditBalance } = useSWR(
    workspaceId ? ["workspace-credits", workspaceId] : null,
    () => apiClient.getWorkspaceCreditBalance(workspaceId),
  );
  const creditCount = formatCreditCount(creditBalance?.balance);

  const w = (p) => (workspaceId ? workspacePath(workspaceId, p) : "/");
  const access = useAccess();
  const prospectsPath = workspaceId ? resolveListReturnUrl(workspaceId, "/leads") : w("/leads");

  const workspaceLogo =
    (userData?.active_workspace?.logo_url && String(userData.active_workspace.logo_url).trim()) || null;
  const workspaceName = userData?.active_workspace?.name || "";

  const baseStatus = agentStatus(overview);
  // Same key as the Live page and home cards, so they share one request.
  const { data: live } = useSWR(
    workspaceId ? ["outbound-agents-live", workspaceId] : null,
    () => outbound.getAgentsLive(workspaceId),
    { refreshInterval: 5000, shouldRetryOnError: false },
  );
  const workingCount = live
    ? live.summary.working
    : agentStates(overview, { drafts: approveCount }).filter((a) => a.status === "working").length;
  // A blocked agent (e.g. Scout on an Apollo billing hold) outranks "Live".
  const blockedAgent = live?.agents?.find((a) => a.status === "blocked");
  const status =
    blockedAgent && baseStatus.tone === "live"
      ? { tone: "warn", label: "Blocked", hint: `${AGENTS[blockedAgent.id]?.name ?? "An agent"} is blocked` }
      : baseStatus;
  const teamLine = workingCount > 0 ? `${workingCount} of 5 working` : live ? "between runs" : "";
  const statusTone = TONE[status.tone] || TONE.idle;
  const agentPath = w("/home");
  const agentActive = isActive(agentPath);

  const groups = [
    {
      id: "results",
      label: "Results",
      items: [
        {
          id: "live",
          label: "Live",
          icon: Radio,
          path: w("/live"),
          live: workingCount > 0,
        },
        {
          id: "for-you",
          label: "For you",
          icon: Inbox,
          path: w("/for-you"),
          badge: forYouCount ? formatBadgeCount(forYouCount) : null,
          badgeTitle: `${forYouCount} thing${forYouCount === 1 ? "" : "s"} the team needs from you`,
        },
        {
          id: "replies",
          label: "Replies",
          icon: MessageSquareReply,
          path: w("/replies"),
          badge: approveCount ? formatBadgeCount(approveCount) : null,
          badgeTitle: `${approveCount} draft${approveCount === 1 ? "" : "s"} waiting for your approval`,
        },
        { id: "meetings", label: "Meetings", icon: CalendarClock, path: w("/demo-bookings") },
        { id: "leads", label: "Prospects", icon: UserStar, path: prospectsPath },
        { id: "insights", label: "Insights", icon: ChartNoAxesColumn, path: w("/insights") },
      ],
    },
    {
      id: "targeting",
      label: "Targeting",
      action: access.can("segments", "create")
        ? { label: "New segment", icon: Plus, path: w("/autopilot/setup") }
        : null,
      items: [
        { id: "segments", label: "Segments", icon: Target, path: w("/autopilot") },
      ],
    },
  ];
  const settingsPath = w("/settings");

  return (
    <Sidebar collapsible="icon" className="border-r border-black/[0.06] bg-[#f7f7f8] dark:border-sidebar-border dark:bg-sidebar">
      {/* Header: workspace + collapse toggle */}
      <SidebarHeader className="h-14 shrink-0 flex-row items-center gap-2 p-0 px-3 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
        {collapsed ? (
          <button
            type="button"
            onClick={toggleSidebar}
            title="Expand sidebar (⌘B)"
            className="group/logo relative flex h-8 w-8 items-center justify-center rounded-lg hover:bg-black/[0.05] dark:hover:bg-sidebar-accent"
          >
            <span className="flex group-hover/logo:hidden">
              {workspaceLogo ? (
                <img src={workspaceLogo} alt="" className="h-7 w-7 rounded-md object-cover" />
              ) : (
                <BrandLogo iconOnly />
              )}
            </span>
            <PanelLeftOpen className="hidden h-4 w-4 text-gray-600 group-hover/logo:block dark:text-gray-300" />
          </button>
        ) : (
          <>
            <div className="flex min-w-0 flex-1 items-center gap-2">
              {workspaceLogo ? (
                <>
                  <img src={workspaceLogo} alt="" className="h-7 w-7 shrink-0 rounded-md object-cover" />
                  <span className="truncate text-sm font-semibold text-gray-950 dark:text-foreground">
                    {workspaceName}
                  </span>
                </>
              ) : (
                <BrandLogo size="sm" />
              )}
            </div>
            {!isMobile ? (
              <button
                type="button"
                onClick={toggleSidebar}
                title="Collapse sidebar (⌘B)"
                className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-500 transition-colors hover:bg-black/[0.05] hover:text-gray-900 dark:text-gray-400 dark:hover:bg-sidebar-accent dark:hover:text-white"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            ) : null}
          </>
        )}
      </SidebarHeader>

      <SidebarContent className="gap-0 px-1 pb-2">
        {planPending ? (
          <div className="flex flex-col gap-1.5 px-2 pt-2" aria-hidden>
            <div className="mb-2 h-14 animate-pulse rounded-xl bg-black/[0.05]" />
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-7 animate-pulse rounded-lg bg-black/[0.04]" />
            ))}
          </div>
        ) : (
          <>
            {/* Agent: the product's home, with live status */}
            <SidebarGroup className="pb-1 pt-1">
              <SidebarMenu>
                <SidebarMenuItem>
                  {collapsed ? (
                    <SidebarMenuButton
                      asChild
                      isActive={agentActive}
                      tooltip={`Your team · ${teamLine}`}
                      className={itemClass(agentActive)}
                    >
                      <Link href={agentPath} onClick={(e) => handleNavClick(e, agentPath)}>
                        <span className="relative inline-flex">
                          <AgentAvatar id="atlas" size="xs" />
                          <StatusDot tone={status.tone} className="absolute -right-1 -top-1 ring-2 ring-[#f7f7f8] rounded-full dark:ring-sidebar" />
                        </span>
                        <span>Your team</span>
                      </Link>
                    </SidebarMenuButton>
                  ) : (
                    <Link
                      href={agentPath}
                      onClick={(e) => handleNavClick(e, agentPath)}
                      className={cn(
                        "group/agent flex items-center gap-3 rounded-xl border px-3 py-2.5 transition-all",
                        agentActive
                          ? "border-primary/25 bg-white shadow-sm dark:bg-sidebar-accent"
                          : "border-black/[0.06] bg-white/60 hover:border-black/10 hover:bg-white hover:shadow-sm dark:border-white/10 dark:bg-white/[0.03] dark:hover:bg-sidebar-accent",
                      )}
                    >
                      <span className="min-w-0 flex-1 leading-tight">
                        <span className="flex items-center justify-between gap-2">
                          <AgentStack />
                          <span className="flex items-center gap-1">
                            <StatusDot tone={status.tone} />
                            <span className={cn("text-[11px] font-medium", statusTone.text)}>{status.label}</span>
                          </span>
                        </span>
                        <span className="mt-1.5 block text-[13px] font-semibold text-gray-950 dark:text-foreground">
                          Your team
                          {teamLine ? <span className="font-normal text-muted-foreground"> · {teamLine}</span> : null}
                        </span>
                        <span className="block truncate text-[11px] text-muted-foreground">{status.hint}</span>
                      </span>
                      <ChevronRight className="h-3.5 w-3.5 shrink-0 text-gray-400 transition-transform group-hover/agent:translate-x-0.5" />
                    </Link>
                  )}
                </SidebarMenuItem>
              </SidebarMenu>
            </SidebarGroup>

            {groups.map((group) => (
              <SidebarGroup key={group.id} className="py-1.5">
                <SidebarGroupLabel className="h-6 px-2.5 text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400 dark:text-muted-foreground">
                  {group.label}
                </SidebarGroupLabel>
                {group.action && workspaceId ? (
                  <SidebarGroupAction asChild title={group.action.label} className="top-2 rounded-md text-gray-500 hover:bg-black/[0.05] hover:text-gray-900 dark:hover:bg-sidebar-accent">
                    <Link href={group.action.path} onClick={(e) => handleNavClick(e, group.action.path)}>
                      <group.action.icon className="h-3.5 w-3.5" />
                      <span className="sr-only">{group.action.label}</span>
                    </Link>
                  </SidebarGroupAction>
                ) : null}
                <SidebarGroupContent>
                  <SidebarMenu className="gap-0.5">
                    {group.items.map((item) => {
                      const active = isActive(item.path);
                      return (
                        <SidebarMenuItem key={item.id}>
                          <SidebarMenuButton
                            asChild
                            isActive={active}
                            tooltip={item.badge ? `${item.label} · ${item.badge}` : item.label}
                            className={itemClass(active)}
                          >
                            <Link href={item.path} onClick={(e) => handleNavClick(e, item.path)}>
                              <span className="relative inline-flex shrink-0">
                                <item.icon className={cn("h-4 w-4", active ? "text-primary" : "text-gray-500 dark:text-gray-400")} />
                                {collapsed && (item.badge || item.warn) ? (
                                  <span
                                    className={cn(
                                      "absolute -right-1 -top-1 h-2 w-2 rounded-full ring-2 ring-[#f7f7f8] dark:ring-sidebar",
                                      item.badge ? "bg-primary" : "bg-amber-500",
                                    )}
                                  />
                                ) : null}
                              </span>
                              <span>{item.label}</span>
                              {!collapsed && item.badge ? (
                                <span title={item.badgeTitle} className="ml-auto">
                                  <CountBadge value={item.badge} tone={item.badgeTone || "primary"} />
                                </span>
                              ) : null}
                              {!collapsed && item.live ? (
                                <span className="ml-auto flex items-center gap-1 text-[10px] font-medium text-emerald-600 dark:text-emerald-400">
                                  <span className="relative flex h-1.5 w-1.5">
                                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-70" />
                                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                                  </span>
                                  {workingCount}
                                </span>
                              ) : null}
                              {!collapsed && !item.badge && item.warn ? (
                                <span title="No mailbox connected" className="ml-auto h-1.5 w-1.5 rounded-full bg-amber-500" />
                              ) : null}
                            </Link>
                          </SidebarMenuButton>
                        </SidebarMenuItem>
                      );
                    })}
                  </SidebarMenu>
                  {group.id === "targeting" && !collapsed && recentSegments.length ? (
                    <ul className="ml-[19px] mt-1 space-y-0.5 border-l border-black/[0.07] pl-2.5 dark:border-white/10">
                      {recentSegments.map((c) => {
                        const href = w(`/autopilot/${c.id}`);
                        const on = rel === `/autopilot/${c.id}`;
                        return (
                          <li key={c.id}>
                            <Link
                              href={href}
                              onClick={(e) => handleNavClick(e, href)}
                              title={c.name}
                              className={cn(
                                "flex items-center gap-2 rounded-md px-2 py-1 text-[12px] transition-colors",
                                on
                                  ? "bg-white font-medium text-gray-950 shadow-sm ring-1 ring-black/[0.06] dark:bg-sidebar-accent dark:text-white"
                                  : "text-gray-500 hover:bg-black/[0.04] hover:text-gray-900 dark:text-gray-400 dark:hover:bg-sidebar-accent dark:hover:text-white",
                              )}
                            >
                              <span
                                className={cn(
                                  "h-1.5 w-1.5 shrink-0 rounded-full",
                                  c.status === "active" ? "bg-emerald-500" : c.status === "paused" ? "bg-amber-500" : "bg-gray-300",
                                )}
                              />
                              <span className="truncate">{c.name}</span>
                            </Link>
                          </li>
                        );
                      })}
                      {campaignCount > recentSegments.length ? (
                        <li>
                          <Link
                            href={w("/autopilot")}
                            onClick={(e) => handleNavClick(e, w("/autopilot"))}
                            className="block px-2 py-1 text-[11px] font-medium text-gray-400 hover:text-gray-700 dark:hover:text-gray-200"
                          >
                            View all {campaignCount}
                          </Link>
                        </li>
                      ) : null}
                    </ul>
                  ) : null}
                </SidebarGroupContent>
              </SidebarGroup>
            ))}
          </>
        )}
      </SidebarContent>

      <SidebarFooter className="gap-1.5 p-2">
        {planPending || !workspaceId ? null : (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                isActive={isActive(settingsPath)}
                tooltip="Settings"
                className={itemClass(isActive(settingsPath))}
              >
                <Link href={settingsPath} onClick={(e) => handleNavClick(e, settingsPath)}>
                  <Settings className={cn("h-4 w-4", isActive(settingsPath) ? "text-primary" : "text-gray-500 dark:text-gray-400")} />
                  <span>Settings</span>
                  {!collapsed && overview && overview.mailboxes_connected === 0 ? (
                    <span title="No mailbox connected" className="ml-auto h-1.5 w-1.5 rounded-full bg-amber-500" />
                  ) : null}
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        )}
        {planPending || !workspaceId ? null : collapsed ? (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                tooltip={`${creditCount} credits`}
                isActive={isActive(w("/settings/plans"))}
                className={itemClass(isActive(w("/settings/plans")))}
              >
                <Link href={w("/settings/plans")} onClick={(e) => handleNavClick(e, w("/settings/plans"))}>
                  <Coins className="h-4 w-4 text-primary" />
                  <span>{creditCount} credits</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        ) : (
          <Link
            href={w("/settings/plans")}
            onClick={(e) => handleNavClick(e, w("/settings/plans"))}
            className={cn(
              "group/credits flex items-center gap-2.5 rounded-xl border border-black/[0.06] bg-white/70 px-3 py-2 transition-all hover:bg-white hover:shadow-sm dark:border-white/10 dark:bg-white/[0.03] dark:hover:bg-sidebar-accent",
              isActive(w("/settings/plans")) && "border-primary/25 bg-white shadow-sm",
            )}
          >
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-primary/10 text-primary">
              <Coins className="h-3.5 w-3.5" />
            </span>
            <span className="min-w-0 flex-1 leading-tight">
              <span className="block text-[13px] font-semibold tabular-nums text-gray-950 dark:text-foreground">
                {creditCount}
              </span>
              <span className="block text-[11px] text-muted-foreground">credits left</span>
            </span>
            <span className="rounded-md bg-primary px-2 py-1 text-[11px] font-semibold text-primary-foreground transition-colors group-hover/credits:bg-primary/90">
              Top up
            </span>
          </Link>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
