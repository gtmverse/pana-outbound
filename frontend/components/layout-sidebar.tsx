// @ts-nocheck
import { readSafeReturnTo } from "@/lib/record-detail-ui";
import { useRef, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  CalendarClock,
  FolderKanban,
  Radio,
  Inbox,
  ChartNoAxesColumn,
  ChevronDown,
  Coins,
  House,
  ListOrdered,
  MessageSquareReply,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings,
  Sparkles,
  Target,
  UserStar,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { BrandLogo } from "@/components/brand-logo";
import { SidebarSegmentGroups } from "@/components/sidebar-segment-groups";
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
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
import toast from "react-hot-toast";
import { errorMessage, listResults, outbound } from "@/lib/outbound";
import { useForYouCount } from "@/lib/useForYou";
import { useAccess } from "@/lib/permissions";
import { AGENTS, agentStates } from "@/components/outbound/agents";
import { UserAvatar } from "@/components/ui/user-avatar";
import { currentSettingsSection } from "@/lib/settingsModal";
import { setSegmentsRunning } from "@/lib/segmentRun";
import { siteOf } from "@/lib/homeProject";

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
  if (job.status === "running") return { tone: "busy", label: "Working", hint: "Building your pipeline" };
  if (job.status === "failed") return { tone: "error", label: "Needs attention", hint: "Open to retry" };
  if (job.status === "waiting" || overview?.blocker) {
    const blocker = overview?.blocker || job.blocker;
    if (blocker === "mailbox") return { tone: "warn", label: "Paused", hint: "Connect a mailbox" };
    if (blocker === "credits") return { tone: "warn", label: "Paused", hint: "Out of credits" };
    if (blocker === "review") return { tone: "warn", label: "Waiting", hint: "Approve your segments" };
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
        "ml-auto flex h-[22px] min-w-[22px] items-center justify-center rounded-full px-1.5 text-[11px] font-semibold tabular-nums",
        tone === "primary"
          ? "bg-[#111] text-white dark:bg-white dark:text-[#111]"
          : "bg-gray-200 text-gray-700 dark:bg-muted dark:text-muted-foreground",
      )}
    >
      {value}
    </span>
  );
}

const itemClass = (active) =>
  cn(
    "h-10 gap-3 rounded-full px-3.5 text-[14px] transition-all",
    // Icon rail: a centred 40px square, label hidden.
    "group-data-[collapsible=icon]:mx-auto group-data-[collapsible=icon]:!size-10 group-data-[collapsible=icon]:!p-0 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:rounded-xl",
    active
      ? "!bg-white font-semibold !text-gray-950 shadow-[0_1px_2px_rgba(16,24,16,0.05),0_8px_20px_-10px_rgba(16,24,16,0.18)] dark:!bg-sidebar-accent dark:!text-white"
      : "font-normal text-gray-500 hover:bg-white/70 hover:text-gray-950 dark:text-gray-400 dark:hover:bg-sidebar-accent dark:hover:text-white",
  );

const iconClass = (active) =>
  cn("h-[18px] w-[18px] shrink-0", active ? "text-gray-950 dark:text-white" : "text-gray-400 dark:text-gray-500");

const TARGETING_OPEN_KEY = "sidebar:targeting-open";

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
    // While the settings popup is open, it is what's active.
    const openSettingsSection = currentSettingsSection(router);
    if (openSettingsSection != null) {
      if (t === "/settings/plans") return openSettingsSection === "plans";
      if (t === "/settings") return openSettingsSection !== "plans";
      return false;
    }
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
  const { data: campaignsData, mutate: mutateCampaigns } = useSWR(
    workspaceId ? ["outbound-campaigns", workspaceId] : null,
    () => outbound.listCampaigns(workspaceId),
    { shouldRetryOnError: false, refreshInterval: 60000 },
  );
  /** Pause (run=false) or resume segments from the sidebar. */
  const runSegments = async (ids, run) => {
    // Running a project makes it the one "Your team" shows.
    const site = siteOf(allCampaigns.filter((c) => ids.includes(c.id)));
    const { ok, failed: errors } = await setSegmentsRunning(workspaceId, ids, run, site);
    const failed = errors.map((reason) => ({ reason }));
    if (ok) toast.success(`${run ? "Running" : "Paused"} ${ok === 1 ? "1 segment" : `${ok} segments`}`);
    if (failed.length) toast.error(errorMessage(failed[0].reason, `Couldn't ${run ? "run" : "pause"} ${failed.length} segment${failed.length === 1 ? "" : "s"}.`));
    await mutateCampaigns();
  };
  const allCampaigns = listResults(campaignsData).filter((c) => c.status !== "stopped");
  // The server reads each site's icon once and caches it; it rarely changes.
  const siteKey = [...new Set(allCampaigns.map((c) => c.source_website).filter(Boolean))].sort().join(",");
  const { data: siteIconData } = useSWR(
    workspaceId && siteKey ? ["outbound-site-icons", workspaceId, siteKey] : null,
    () => outbound.siteIcons(workspaceId as string),
    { revalidateOnFocus: false, dedupingInterval: 3600_000 },
  );
  // Segments that wait on you: manual ones with people to write for, review-first ones to approve.
  const sequencesWaiting = allCampaigns.filter(
    (c) =>
      c.status === "active" &&
      (c.stats?.waiting ?? 0) > 0 &&
      (c.mode === "manual" || (c.mode === "review_first" && !c.review_approved)),
  ).length;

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

  const mainItems = [
    {
      id: "team",
      label: "Your team",
      icon: House,
      path: agentPath,
      status: true,
    },
    {
      id: "live",
      label: "Live",
      icon: Radio,
      path: w("/live"),
      live: workingCount > 0,
    },
    {
      id: "project",
      label: "Project",
      icon: FolderKanban,
      path: w("/project"),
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
    {
      id: "sequences",
      label: "Sequences",
      icon: ListOrdered,
      path: w("/sequences"),
      badge: sequencesWaiting ? formatBadgeCount(sequencesWaiting) : null,
      badgeTitle: `${sequencesWaiting} segment${sequencesWaiting === 1 ? "" : "s"} waiting for you to approve or write emails`,
    },
    { id: "meetings", label: "Meetings", icon: CalendarClock, path: w("/demo-bookings") },
    { id: "leads", label: "Prospects", icon: UserStar, path: prospectsPath },
    { id: "insights", label: "Insights", icon: ChartNoAxesColumn, path: w("/insights") },
    {
      id: "settings",
      label: "Settings",
      icon: Settings,
      path: w("/settings"),
      warn: Boolean(overview && overview.mailboxes_connected === 0),
    },
  ];
  const segmentAction = access.can("segments", "create")
    ? { label: "New segment", icon: Plus, path: w("/autopilot/setup") }
    : null;
  const segmentsPath = w("/autopilot");
  const segmentsActive = isActive(segmentsPath);
  const plansPath = w("/settings/plans");

  const [targetingOpen, setTargetingOpen] = useState(true);
  useEffect(() => {
    try {
      if (localStorage.getItem(TARGETING_OPEN_KEY) === "0") setTargetingOpen(false);
    } catch {
      /* storage unavailable */
    }
  }, []);
  const toggleTargeting = () => {
    setTargetingOpen((v) => {
      try {
        localStorage.setItem(TARGETING_OPEN_KEY, v ? "0" : "1");
      } catch {
        /* storage unavailable */
      }
      return !v;
    });
  };

  const me = userData?.user;
  const displayName = String(
    [me?.first_name, me?.last_name].filter(Boolean).join(" ").trim() || me?.name || me?.email || "",
  );

  const renderItem = (item) => {
    const active = isActive(item.path);
    const tooltip = item.status
      ? `Your team · ${status.label || "…"}${teamLine ? ` · ${teamLine}` : ""}`
      : item.badge
        ? `${item.label} · ${item.badge}`
        : item.label;
    return (
      <SidebarMenuItem key={item.id}>
        <SidebarMenuButton asChild isActive={active} tooltip={tooltip} className={itemClass(active)}>
          <Link href={item.path} onClick={(e) => handleNavClick(e, item.path)}>
            <span className="relative inline-flex shrink-0">
              <item.icon className={iconClass(active)} strokeWidth={active ? 2.2 : 1.8} />
              {collapsed && item.status && status.label ? (
                <StatusDot tone={status.tone} className="absolute -right-1 -top-1 rounded-full ring-2 ring-[#f4f5f2] dark:ring-sidebar" />
              ) : null}
              {collapsed && !item.status && (item.badge || item.warn) ? (
                <span
                  className={cn(
                    "absolute -right-1 -top-1 h-2 w-2 rounded-full ring-2 ring-[#f4f5f2] dark:ring-sidebar",
                    item.badge ? "bg-[#111] dark:bg-white" : "bg-amber-500",
                  )}
                />
              ) : null}
            </span>
            {collapsed ? <span className="sr-only">{item.label}</span> : <span>{item.label}</span>}
            {!collapsed && item.status && status.label ? (
              <span className="ml-auto flex items-center gap-1.5" title={status.hint}>
                <StatusDot tone={status.tone} />
                <span className={cn("text-[11px] font-medium", statusTone.text)}>{status.label}</span>
              </span>
            ) : null}
            {!collapsed && item.badge ? (
              <span title={item.badgeTitle} className="ml-auto">
                <CountBadge value={item.badge} tone={item.badgeTone || "primary"} />
              </span>
            ) : null}
            {!collapsed && item.live ? (
              <span className="ml-auto flex items-center gap-1 text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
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
  };

  return (
    <Sidebar
      collapsible="icon"
      className="border-r border-black/[0.06] bg-[#f4f5f2] dark:border-sidebar-border dark:bg-sidebar [&_[data-sidebar=sidebar]]:bg-[#f4f5f2] [&_[data-sidebar=sidebar]]:[background-image:radial-gradient(120%_45%_at_0%_100%,rgba(200,240,74,0.16),transparent_70%)] dark:[&_[data-sidebar=sidebar]]:bg-sidebar dark:[&_[data-sidebar=sidebar]]:[background-image:none]"
    >
      {/* Header: logo + collapse toggle */}
      <SidebarHeader className="h-[72px] shrink-0 flex-row items-center gap-2 p-0 px-5 group-data-[collapsible=icon]:justify-center group-data-[collapsible=icon]:px-0">
        {collapsed ? (
          <button
            type="button"
            onClick={toggleSidebar}
            title="Expand sidebar (⌘B)"
            className="group/logo relative flex h-9 w-9 items-center justify-center rounded-xl hover:bg-white dark:hover:bg-sidebar-accent"
          >
            <span className="flex group-hover/logo:hidden">
              {workspaceLogo ? (
                <img src={workspaceLogo} alt="" className="h-7 w-7 rounded-lg object-cover" />
              ) : (
                <BrandLogo iconOnly />
              )}
            </span>
            <PanelLeftOpen className="hidden h-4 w-4 text-gray-600 group-hover/logo:block dark:text-gray-300" />
          </button>
        ) : (
          <>
            <div className="flex min-w-0 flex-1 items-center gap-2.5">
              {workspaceLogo ? (
                <>
                  <img src={workspaceLogo} alt="" className="h-8 w-8 shrink-0 rounded-lg object-cover" />
                  <span className="truncate text-[16px] font-semibold tracking-[-0.01em] text-gray-950 dark:text-foreground">
                    {workspaceName}
                  </span>
                </>
              ) : (
                <BrandLogo size="md" />
              )}
            </div>
            {!isMobile ? (
              <button
                type="button"
                onClick={toggleSidebar}
                title="Collapse sidebar (⌘B)"
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-gray-400 transition-colors hover:bg-white hover:text-gray-900 dark:hover:bg-sidebar-accent dark:hover:text-white"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            ) : null}
          </>
        )}
      </SidebarHeader>

      <SidebarContent className="gap-0 px-2 pb-2">
        {planPending ? (
          <div className="flex flex-col gap-2 px-2 pt-2" aria-hidden>
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="h-9 animate-pulse rounded-full bg-black/[0.04]" />
            ))}
          </div>
        ) : (
          <>
            <SidebarGroup className="pt-2 group-data-[collapsible=icon]:px-0">
              <SidebarMenu className="gap-1">{mainItems.map(renderItem)}</SidebarMenu>
            </SidebarGroup>

            <SidebarGroup className="pt-4 group-data-[collapsible=icon]:px-0 group-data-[collapsible=icon]:pt-3">
              {collapsed ? (
                <div className="mx-auto mb-3 h-px w-6 bg-black/[0.08] dark:bg-white/10" aria-hidden />
              ) : (
                <div className="flex h-9 items-center gap-1 pl-3.5 pr-1.5">
                  <button
                    type="button"
                    onClick={toggleTargeting}
                    aria-expanded={targetingOpen}
                    className="flex flex-1 items-center justify-between text-[14px] font-semibold text-gray-950 dark:text-foreground"
                  >
                    Targeting
                    <ChevronDown
                      className={cn("h-4 w-4 text-gray-500 transition-transform", targetingOpen ? "rotate-180" : "")}
                    />
                  </button>
                  {segmentAction && workspaceId ? (
                    <Link
                      href={segmentAction.path}
                      onClick={(e) => handleNavClick(e, segmentAction.path)}
                      title={segmentAction.label}
                      className="flex h-7 w-7 items-center justify-center rounded-full text-gray-500 transition-colors hover:bg-white hover:text-gray-900 dark:hover:bg-sidebar-accent dark:hover:text-white"
                    >
                      <segmentAction.icon className="h-3.5 w-3.5" />
                      <span className="sr-only">{segmentAction.label}</span>
                    </Link>
                  ) : null}
                </div>
              )}
              {collapsed || targetingOpen ? (
                <SidebarGroupContent>
                  <SidebarMenu className="gap-1">
                    {renderItem({ id: "segments", label: "Segments", icon: Target, path: segmentsPath })}
                  </SidebarMenu>
                  {!collapsed ? (
                    <SidebarSegmentGroups
                      segments={allCampaigns}
                      segmentHref={(id) => w(`/autopilot/${id}`)}
                      activeSegmentId={rel.startsWith("/autopilot/") ? rel.split("/")[2] || null : null}
                      allHref={segmentsPath}
                      icons={siteIconData?.icons}
                      newHref={segmentAction?.path}
                      newFromSiteHref={
                        segmentAction ? (host) => w(`/autopilot/site/${encodeURIComponent(host)}#new`) : undefined
                      }
                      siteHref={(host) => w(`/autopilot/site/${encodeURIComponent(host)}`)}
                      onNavigate={handleNavClick}
                      workHref={({ site, segment }) =>
                        w(`/project${site ? `?site=${encodeURIComponent(site)}` : segment ? `?segment=${segment}` : ""}`)
                      }
                      onRun={access.can("segments", "edit") ? runSegments : undefined}
                    />
                  ) : null}
                </SidebarGroupContent>
              ) : null}
            </SidebarGroup>
          </>
        )}
      </SidebarContent>

      <SidebarFooter className="p-3 group-data-[collapsible=icon]:p-2">
        {planPending || !workspaceId ? null : collapsed ? (
          <SidebarMenu>
            <SidebarMenuItem>
              <SidebarMenuButton
                asChild
                tooltip={`${creditCount} credits · Top up`}
                isActive={isActive(plansPath)}
                className={itemClass(isActive(plansPath))}
              >
                <Link href={plansPath} onClick={(e) => handleNavClick(e, plansPath)}>
                  <Coins className="h-[18px] w-[18px] text-gray-700 dark:text-gray-300" />
                  <span className="sr-only">{creditCount} credits</span>
                </Link>
              </SidebarMenuButton>
            </SidebarMenuItem>
          </SidebarMenu>
        ) : (
          <div className="rounded-[22px] bg-gradient-to-b from-[#e4e8e1] to-[#d5dbd1] p-3 shadow-[inset_0_1px_0_rgba(255,255,255,0.6)] dark:border dark:border-white/[0.08] dark:from-[#17281b] dark:to-[#0f1c13] dark:shadow-[inset_0_1px_0_rgba(255,255,255,0.05)]">
            <div className="flex items-center gap-3 px-1">
              <span className="relative shrink-0">
                <UserAvatar
                  name={displayName || "Account"}
                  toneSeed={`${displayName}|${me?.email ?? ""}`}
                  src={me?.avatar}
                  size="lg"
                  rounded="full"
                />
                <span className="absolute bottom-0 right-0 h-2.5 w-2.5 rounded-full bg-emerald-500 ring-2 ring-[#dfe4dc] dark:ring-[#17281b]" />
              </span>
              <span className="min-w-0 flex-1 leading-tight">
                <span className="block truncate text-[14px] font-semibold text-gray-950 dark:text-foreground">
                  {displayName || "Account"}
                </span>
                <span className="block truncate text-[12px] text-gray-600 dark:text-muted-foreground">
                  <span className="tabular-nums">{creditCount}</span> credits left
                </span>
              </span>
            </div>
            <Link
              href={plansPath}
              onClick={(e) => handleNavClick(e, plansPath)}
              className={cn(
                "group/credits mt-3 flex h-11 items-center gap-2 rounded-full border border-white/70 bg-white/45 p-1 pr-4 text-[14px] font-semibold text-gray-900 transition-all hover:bg-white/80 dark:border-white/10 dark:bg-white/[0.05] dark:text-white dark:hover:bg-white/[0.1]",
                isActive(plansPath) && "bg-white/90 dark:bg-white/[0.12]",
              )}
            >
              <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#0f1a12] text-[#c8f04a] shadow-[0_6px_14px_-6px_rgba(15,26,18,0.8)] dark:bg-[#c8f04a] dark:text-[#0f1a12] dark:shadow-[0_6px_16px_-6px_rgba(200,240,74,0.55)]">
                <Sparkles className="h-4 w-4" />
              </span>
              <span className="flex-1 text-center">Top up credits</span>
            </Link>
          </div>
        )}
      </SidebarFooter>
    </Sidebar>
  );
}
