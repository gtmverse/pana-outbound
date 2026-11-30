// @ts-nocheck
import { readSafeReturnTo } from "@/lib/record-detail-ui";
import { useState, useRef, useEffect } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  LayoutDashboard,
  CalendarClock,
  UserStar,
  Receipt,
  CreditCard,
  ChevronDown,
  ChevronRight,
  BarChart3,
  Compass,
  ListTodo,
  Mail,
  Palette,
  Plus,
  QrCode,
  Wallpaper,
  PanelLeftClose,
  PanelLeftOpen,
  House,
  FolderOpen,
  ScanFace,
  Send,
  ChartNoAxesColumnIncreasing,
  Zap,
  Database,
} from "lucide-react";
import { cn } from "@/lib/utils";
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
  SidebarMenuSub,
  SidebarMenuSubButton,
  SidebarMenuSubItem,
  useSidebar,
} from "@/components/ui/sidebar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import useSWR from "swr";
import { useTheme } from "@/lib/useTheme";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { resolveListReturnUrl } from "@/lib/listReturnUrl";
import { tryLeaveRecordDetailToPath } from "@/lib/record-detail-ui";
import { usePermissions } from "@/lib/permissions";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import { isEmailCampaignsUiEnabled } from "@/lib/emailCampaignsFeature";
import { formatBadgeCount, useInboxUnread } from "@/lib/useInboxUnread";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { createEvent } from "@/lib/eventsService";
import toast from "react-hot-toast";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "@/components/ui/collapsible";

const EVENT_SUBHEAD_RE = /^(calendar|tasks|assets|meetups|create)(\/|$)/;
const EVENT_DETAIL_HEAD_RE =
  /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/i;

/**
 * Stable key for sidebar active state: /dashboard, /events, /events/calendar, /events/uuid, …
 * Paths are always /events/{workspaceId}/…
 */
function appRelativePath(absPath, workspaceId) {
  const raw = absPath == null ? "" : String(absPath);
  const p = raw.split("?")[0] || "";
  if (!workspaceId) return null;

  const evPrefix = `/events/${workspaceId}`;
  if (p === evPrefix) return "/dashboard";
  if (!p.startsWith(`${evPrefix}/`)) return null;
  const tail = p.slice(evPrefix.length + 1);
  if (!tail) return "/dashboard";
  if (tail === "events") return "/events";
  const head = tail.split("/")[0] || "";
  if (EVENT_SUBHEAD_RE.test(head) || EVENT_DETAIL_HEAD_RE.test(head)) {
    return `/events/${tail}`;
  }
  return tail.startsWith("/") ? tail : `/${tail}`;
}

function eventsListSegment(router) {
  if (router.pathname === "/events/[workspaceId]/events/reports") return "reports";
  const qs = router.asPath.split("?")[1] ?? "";
  if (!qs) return "active";
  const seg = new URLSearchParams(qs).get("segment");
  if (seg === "reports") return "reports";
  if (seg === "completed") return "completed";
  return "active";
}

function ComingSoonBadge() {
  return (
    <span className="ml-auto shrink-0 rounded-full bg-gray-100 px-2 py-0.5 text-[10px] font-medium text-gray-500 dark:bg-muted dark:text-muted-foreground">
      Coming soon
    </span>
  );
}

function formatCreditCount(raw) {
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n)) return "0";
  return Math.max(0, Math.round(n)).toLocaleString();
}

const CAMPAIGN_BUILDER_ROUTES = [
  "/events/[workspaceId]/email-campaigns/sequences/[id]",
  "/events/[workspaceId]/email-campaigns/broadcasts/[id]",
  "/events/[workspaceId]/whatsapp-campaigns/[id]",
  "/events/[workspaceId]/linkedin-campaigns/sequences/create",
  "/events/[workspaceId]/linkedin-campaigns/sequences/[id]",
  "/events/[workspaceId]/campaigns/combined/create",
  "/events/[workspaceId]/campaigns/combined/[id]",
];

export default function LayoutSidebar() {
  const router = useRouter();
  /** Seamless edge with main content on the calendar page (no vertical divider). */
  const hideMainDivider = router.pathname === "/events/[workspaceId]/calendar";
  const { open, setOpen, isMobile, toggleSidebar } = useSidebar();
  /** Icon rail (desktop only): mobile sheet always uses the expanded header. */
  const sidebarCollapsed = Boolean(!isMobile && !open);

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
  const [createEventOpen, setCreateEventOpen] = useState(false);
  const [eventName, setEventName] = useState("");
  const [eventDescription, setEventDescription] = useState("");
  const [creatingEvent, setCreatingEvent] = useState(false);
  const {
    data: userData,
    error,
    isLoading,
  } = useSWR("user-profile", () => apiClient.getMe());

  const workspaceId = userData?.active_workspace?.id;
  const { canView } = usePermissions(workspaceId);
  const planSegment = getPlanSegmentFromMe(userData);
  const isIndividualPlan = planSegment === "individual";
  const planPending = !userData && !error;

  const [expandedMenus, setExpandedMenus] = useState({
    discover: true,
    manage: true,
    capture: true,
    engage: true,
    measure: true,
    "brand-kit": true,
  });

  const [openDropdownId, setOpenDropdownId] = useState<string | null>(null);
  const dropdownCloseTimerRef = useRef<NodeJS.Timeout | null>(null);
  const dropdownOpenTimerRef = useRef<NodeJS.Timeout | null>(null);

  // Expanding the sidebar (or leaving the page) closes any hover menu and its timers.
  useEffect(() => {
    if (!sidebarCollapsed) setOpenDropdownId(null);
    return () => {
      if (dropdownOpenTimerRef.current) clearTimeout(dropdownOpenTimerRef.current);
      if (dropdownCloseTimerRef.current) clearTimeout(dropdownCloseTimerRef.current);
    };
  }, [sidebarCollapsed]);

  const handleDropdownHoverEnter = (id: string) => {
    if (!sidebarCollapsed) return;
    if (dropdownCloseTimerRef.current) {
      clearTimeout(dropdownCloseTimerRef.current);
      dropdownCloseTimerRef.current = null;
    }
    if (dropdownOpenTimerRef.current) clearTimeout(dropdownOpenTimerRef.current);
    // Moving between groups while a menu is open switches straight away.
    dropdownOpenTimerRef.current = setTimeout(
      () => setOpenDropdownId(id),
      openDropdownId ? 0 : 120,
    );
  };

  const handleDropdownHoverLeave = () => {
    if (dropdownOpenTimerRef.current) {
      clearTimeout(dropdownOpenTimerRef.current);
      dropdownOpenTimerRef.current = null;
    }
    dropdownCloseTimerRef.current = setTimeout(() => {
      setOpenDropdownId(null);
    }, 180);
  };

  const handleDropdownContentEnter = () => {
    if (dropdownCloseTimerRef.current) {
      clearTimeout(dropdownCloseTimerRef.current);
      dropdownCloseTimerRef.current = null;
    }
  };

  const setMenuOpen = (menu, open) => {
    setExpandedMenus((prev) => ({ ...prev, [menu]: open }));
  };

  async function saveEvent() {
    const name = eventName.trim();
    if (!workspaceId || !name || creatingEvent) return;
    setCreatingEvent(true);
    try {
      await createEvent(workspaceId, {
        name,
        description: eventDescription.trim(),
      });
      toast.success("Event created");
      setEventName("");
      setEventDescription("");
      setCreateEventOpen(false);
    } catch (error) {
      toast.error(error?.message || "Could not create the event");
    } finally {
      setCreatingEvent(false);
    }
  }

  // A lead opened from an event's Leads tab carries ?returnTo=<event url>;
  // highlight the section the user came from (My Events), not Contacts.
  const leadReturnTo = router.pathname.startsWith("/events/[workspaceId]/leads/")
    ? readSafeReturnTo(router.query)
    : null;
  const navAsPath = leadReturnTo || router.asPath;
  const rawRel = appRelativePath(navAsPath, workspaceId);
  const rel = rawRel ? rawRel.replace(/\/+$/, "") : rawRel;

  const targetRel = (fullPath) => {
    if (fullPath == null) return null;
    const p = appRelativePath(String(fullPath), workspaceId);
    return p ? p.replace(/\/+$/, "") : p;
  };

  /** Sub-routes must not light up the wrong sibling (e.g. Budgets vs All Expenses). */
  const isSidebarChildActive = (child) => {
    const childPath = typeof child === "string" ? child : child?.path;
    const childSegment =
      typeof child === "object" && child != null ? child.segment : undefined;
    if (rel == null || workspaceId == null || childPath == null) return false;
    const t = targetRel(childPath);
    if (t === "/leads") {
      // Contacts and Leads share the list; Leads is the scanned-source view.
      const onScanned = router.query.source === "scanned";
      const onLeads = rel === "/leads" || rel.startsWith("/leads/");
      return onLeads && (child?.source === "scanned" ? onScanned : !onScanned);
    }
    if (t === "/expenses") {
      return rel === "/expenses" || rel.startsWith("/expenses/");
    }
    if (t === "/expenses/budgets") {
      return (
        rel === "/expenses/budgets" || rel.startsWith("/expenses/budgets/")
      );
    }
    if (t === "/events") {
      if (childSegment === "reports") {
        return (
          (rel === "/events" && eventsListSegment(router) === "reports") ||
          rel === "/events/reports"
        );
      }
      const excluded = [
        "/events/calendar",
        "/events/discover",
        "/events/tasks",
        "/events/assets",
        "/events/meetups",
        "/events/reports",
      ];
      if (rel === "/events" || rel === "/calendar" || rel.startsWith("/calendar/")) {
        return true;
      }
      if (!rel.startsWith("/events/")) return false;
      return !excluded.some(
        (prefix) => rel === prefix || rel.startsWith(`${prefix}/`),
      );
    }
    if (t === "/events/calendar") {
      return rel === "/events/calendar" || rel.startsWith("/events/calendar/");
    }
    if (t === "/discover") {
      return rel === "/discover" || rel.startsWith("/discover/");
    }
    if (t === "/dashboard") {
      return rel === "/dashboard" || rel.startsWith("/dashboard/");
    }
    if (t === "/home") {
      return rel === "/home" || rel.startsWith("/home/");
    }
    if (t === "/business-card") {
      return (
        rel === "/business-card" || rel.startsWith("/business-card/")
      );
    }
    if (t === "/expense") {
      return rel === "/expense" || rel.startsWith("/expense/");
    }
    if (t === "/insights") {
      return rel === "/insights" || rel.startsWith("/insights/");
    }
    if (t === "/insight") {
      return rel === "/insight" || rel.startsWith("/insight/");
    }
    if (t === "/meetings") {
      return rel === "/meetings" || rel.startsWith("/meetings/");
    }
    if (t === "/email-campaigns/inbox" || t === "/inbox") {
      return (
        rel === "/email-campaigns/inbox" ||
        rel?.startsWith("/email-campaigns/inbox/") ||
        rel === "/email-campaigns/replies" ||
        rel?.startsWith("/email-campaigns/replies/") ||
        rel === "/inbox" ||
        rel?.startsWith("/inbox/")
      );
    }
    if (t === "/email-campaigns") {
      // Must NOT be active if on Inbox or Replies
      if (
        rel === "/email-campaigns/inbox" ||
        rel?.startsWith("/email-campaigns/inbox/") ||
        rel === "/email-campaigns/replies" ||
        rel?.startsWith("/email-campaigns/replies/") ||
        rel === "/inbox" ||
        rel?.startsWith("/inbox/")
      ) {
        return false;
      }
      return (
        rel === "/email-campaigns" ||
        rel?.startsWith("/email-campaigns/") ||
        rel === "/linkedin-campaigns" ||
        rel?.startsWith("/linkedin-campaigns/") ||
        rel === "/whatsapp-campaigns" ||
        rel?.startsWith("/whatsapp-campaigns/") ||
        rel === "/campaigns" ||
        rel?.startsWith("/campaigns/")
      );
    }
    if (t === "/follow-ups") {
      return rel === "/follow-ups" || rel.startsWith("/follow-ups/");
    }
    return rel === t || rel.startsWith(`${t}/`);
  };

  const isParentActive = (children) =>
    children?.some((c) => isSidebarChildActive(c)) ?? false;

  const handleSidebarNavClick = (event, href) => {
    if (!workspaceId || href == null) return;
    const suffix = appRelativePath(String(href), workspaceId);
    if (suffix == null) return;
    if (tryLeaveRecordDetailToPath(router, workspaceId, suffix)) {
      event.preventDefault();
      return;
    }
    // Recover when URL shows the list route but the detail page is still mounted.
    const stuckOnDemoList =
      suffix === "/demo-bookings" &&
      router.pathname === "/events/[workspaceId]/demo-bookings" &&
      router.query.id;
    const stuckOnBudgetList =
      suffix === "/expenses/budgets" &&
      router.pathname === "/events/[workspaceId]/expenses/budgets" &&
      router.query.id;
    if (stuckOnDemoList || stuckOnBudgetList) {
      event.preventDefault();
      window.location.assign(String(href));
    }
  };


  const { count: inboxUnreadCount } = useInboxUnread(workspaceId);

  const { data: creditBalance } = useSWR(
    workspaceId ? ["workspace-credits", workspaceId] : null,
    () => apiClient.getWorkspaceCreditBalance(workspaceId),
  );
  const creditCount = formatCreditCount(creditBalance?.balance);
  const creditsLabel = `${creditCount} credits`;
  const creditsHref = workspaceId
    ? workspacePath(workspaceId, "/settings/plans")
    : "/";
  const creditsActive =
    rel === "/settings/plans" || Boolean(rel?.startsWith("/settings/plans/"));

  const w = (p) => (workspaceId ? workspacePath(workspaceId, p) : "/");

  const { resolvedTheme } = useTheme();
  const workspaceLogo =
    (userData?.active_workspace?.logo_url &&
      String(userData.active_workspace.logo_url).trim()) ||
    null;
  const brandWordmark =
    resolvedTheme === "dark"
      ? "/images/pana-space-white.svg"
      : "/images/pana-space.svg";
  const brandIcon = "/images/pana-space-icon.svg";
  const headerLogoExpandedSrc = workspaceLogo || brandWordmark;
  const headerLogoCollapsedSrc = workspaceLogo || brandIcon;

  const contactsListPath = (() => {
    if (!workspaceId) return w("/leads");
    const saved = resolveListReturnUrl(workspaceId, "/leads");
    return /[?&]source=scanned\b/.test(saved) ? w("/leads") : saved;
  })();

  const dashboardMenuItem = {
    id: "dashboard",
    label: "Dashboard",
    icon: House,
    path: w("/dashboard"),
  };

  const contactsMenuItem = {
    id: "leads",
    label: "Contacts",
    icon: UserStar,
    path: contactsListPath,
  };

  const discoverMenuItem = {
    id: "discover",
    label: "Discover",
    icon: Compass,
    expandable: true,
    children: [{ id: "discover-events", label: "Find Events", path: w("/discover") }],
  };

  const manageMenuItem = {
    id: "manage",
    label: "Manage",
    icon: FolderOpen,
    expandable: true,
    children: [
      { id: "manage-events", label: "My Events", path: w("/events") },
      { id: "manage-expenses", label: "Expenses", path: w("/expenses") },
      { id: "manage-contacts", label: "Contacts", path: contactsListPath },
    ],
  };

  const captureMenuItem = {
    id: "capture",
    label: "Capture",
    icon: ScanFace,
    expandable: true,
    children: [
      ...(process.env.NEXT_PUBLIC_AI_NOTETAKER === "1"
        ? [{ id: "capture-ai-notetaker", label: "AI Notetaker", path: w("/ai-notetaker") }]
        : []),
      // {
      //   id: "capture-leads",
      //   label: "Leads",
      //   path: `${w("/leads")}?source=scanned`,
      //   source: "scanned",
      // },
      { id: "capture-demo-bookings", label: "Demo Bookings", path: w("/demo-bookings") },
    ],
  };

  const engageMenuItem = {
    id: "engage",
    label: "Engage",
    icon: Send,
    expandable: true,
    children: [
      { id: "engage-campaigns", label: "Campaigns", path: w("/email-campaigns") },
      ...(isEmailCampaignsUiEnabled()
        ? [
            {
              id: "engage-inbox",
              label: "Inbox",
              path: w("/email-campaigns/inbox"),
              badgeCount: inboxUnreadCount
                ? formatBadgeCount(inboxUnreadCount)
                : null,
            },
          ]
        : []),
    ],
  };

  const measureMenuItem = {
    id: "measure",
    label: "Measure",
    icon: ChartNoAxesColumnIncreasing,
    expandable: true,
    children: [
      { id: "measure-insights", label: "Insights & ROI", path: w("/insights") },
      // { id: "measure-report-cards", label: "Report Cards", comingSoon: true },
    ],
  };

  const brandKitMenuItem = {
    id: "brand-kit",
    label: "Brand Kit",
    icon: Palette,
    expandable: true,
    children: [
      { id: "brand-business-card", label: "Business cards", path: w("/business-card") },
      { id: "brand-email-signature", label: "Email signatures", path: w("/email-signature") },
      { id: "brand-virtual-backgrounds", label: "Virtual backgrounds", path: w("/virtual-backgrounds") },
      { id: "brand-qr-code", label: "QR codes", path: w("/qr-code") },
    ],
  };

  const individualMenuItems = [
    {
      id: "home",
      label: "Dashboard",
      icon: LayoutDashboard,
      path: w("/home"),
    },
    {
      id: "brand-kit",
      label: "Brand kit",
      icon: Palette,
      expandable: true,
      children: [
        {
          id: "business-card",
          label: "Business card",
          icon: CreditCard,
          path: w("/business-card"),
        },
        {
          id: "email-signature",
          label: "Email signatures",
          icon: Mail,
          path: w("/email-signature"),
        },
        {
          id: "virtual-backgrounds",
          label: "Virtual background",
          icon: Wallpaper,
          path: w("/virtual-backgrounds"),
        },
        {
          id: "qr-code",
          label: "QR code",
          icon: QrCode,
          path: w("/qr-code"),
        },
      ],
    },
    contactsMenuItem,
    {
      id: "follow-ups",
      label: "Follow-ups",
      icon: ListTodo,
      path: w("/follow-ups"),
    },
    {
      id: "meetings",
      label: "Meetings",
      icon: CalendarClock,
      path: w("/demo-bookings"),
    },
    {
      id: "expense",
      label: "Expenses",
      icon: Receipt,
      path: w("/expenses"),
    },
    {
      id: "insight",
      label: "Insights",
      icon: BarChart3,
      path: w("/insight"),
    },
  ];

  const menuItems = isIndividualPlan
    ? individualMenuItems
    : [
        dashboardMenuItem,
        discoverMenuItem,
        manageMenuItem,
        captureMenuItem,
        engageMenuItem,
        measureMenuItem,
        brandKitMenuItem,
      ];

  return (
    <Sidebar
      collapsible="icon"
      className={cn(
        "bg-[#fafafa] dark:bg-sidebar transition-colors",
        !hideMainDivider && "border-r border-[#e5e7eb] dark:border-sidebar-border",
      )}
    >
      <SidebarHeader className="h-14 shrink-0 gap-0 border-b border-[#e5e7eb] dark:border-sidebar-border p-0 px-2">
        <div
          className={cn(
            "flex h-full w-full items-center rounded-lg bg-[#f8fafb] dark:bg-card/40 px-2 transition-colors",
            sidebarCollapsed
              ? "justify-center"
              : "justify-between gap-2",
          )}
        >
          {sidebarCollapsed ? (
            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden">
              <img
                src={headerLogoCollapsedSrc}
                alt=""
                width={32}
                height={32}
                className={cn(
                  "h-8 w-8",
                  workspaceLogo
                    ? "object-cover object-center"
                    : "object-contain p-0.5 dark:brightness-0 dark:invert",
                )}
              />
            </div>
          ) : (
            <div className="flex w-full min-w-0 items-center justify-start pl-0.5 pr-1">
              <img
                src={headerLogoExpandedSrc}
                alt="Workspace logo"
                className={cn(
                  "h-9 max-h-9 w-auto max-w-[11rem] object-contain object-left",
                  !workspaceLogo && resolvedTheme === "dark" && "brightness-100",
                )}
              />
            </div>
          )}
        </div>
      </SidebarHeader>

      <SidebarContent className="gap-2 pt-3">
        <SidebarGroup className="pt-0">
          <SidebarGroupContent>
            <SidebarMenu>
              {planPending ? (
                <div className="flex flex-col gap-1 px-2" aria-hidden>
                  {Array.from({ length: 8 }).map((_, index) => (
                    <div
                      key={index}
                      className="h-8 animate-pulse rounded-md bg-[#f3f4f6]"
                    />
                  ))}
                </div>
              ) : (
              menuItems.map((item) => (
                <SidebarMenuItem key={item.id}>
                  {item.expandable ? (
                    sidebarCollapsed ? (
                      <div
                        onMouseEnter={() => handleDropdownHoverEnter(item.id)}
                        onMouseLeave={handleDropdownHoverLeave}
                        className="w-full"
                      >
                        {/* Non-modal so hover in/out keeps working while open (a modal
                            menu disables pointer events on the rest of the page). */}
                        <DropdownMenu
                          modal={false}
                          open={openDropdownId === item.id}
                          onOpenChange={(open) => {
                            setOpenDropdownId(open ? item.id : null);
                          }}
                        >
                          <DropdownMenuTrigger
                            asChild
                            // Click opens (never toggles shut a menu that hover just opened).
                            onPointerDown={(event) => event.preventDefault()}
                            onClick={() => {
                              if (dropdownCloseTimerRef.current) {
                                clearTimeout(dropdownCloseTimerRef.current);
                                dropdownCloseTimerRef.current = null;
                              }
                              setOpenDropdownId(item.id);
                            }}
                          >
                            {/* No tooltip: the menu shows the group name, and toggling the
                                tooltip wrapper would remount the trigger and misplace the menu. */}
                            <SidebarMenuButton
                              isActive={isParentActive(item.children)}
                              aria-label={item.label}
                              className={cn(
                                "text-gray-700 dark:text-gray-200 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-sidebar-accent",
                                isParentActive(item.children) && "sidebar-active-orange",
                              )}
                            >
                              <span className="relative inline-flex shrink-0">
                              <item.icon className="w-4 h-4" />
                              {(sidebarCollapsed || !expandedMenus[item.id]) &&
                              item.children?.some((c) => c.badgeCount) ? (
                                <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-sidebar" />
                              ) : null}
                            </span>
                              <span>{item.label}</span>
                            </SidebarMenuButton>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent
                            side="right"
                            align="start"
                            sideOffset={8}
                            onMouseEnter={handleDropdownContentEnter}
                            onMouseLeave={handleDropdownHoverLeave}
                            onCloseAutoFocus={(event) => event.preventDefault()}
                            className="w-52 rounded-xl border border-gray-200/90 dark:border-border bg-white dark:bg-card p-1.5 shadow-xl z-50 animate-in fade-in-0 zoom-in-95"
                          >
                            <div className="px-2.5 py-1.5 text-[11px] font-bold uppercase tracking-wider text-gray-400 dark:text-muted-foreground">
                              {item.label}
                            </div>
                            {item.children?.map((child) => {
                              const childActive = isSidebarChildActive(child);
                              if (child.comingSoon) {
                                return (
                                  <div
                                    key={child.id}
                                    aria-disabled
                                    className="flex w-full cursor-default items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium text-gray-400 dark:text-muted-foreground"
                                  >
                                    <span className="flex-1 truncate">{child.label}</span>
                                    <ComingSoonBadge />
                                  </div>
                                );
                              }
                              return (
                                <DropdownMenuItem key={child.id ?? child.path} asChild>
                                  <Link
                                    href={child.path}
                                    onClick={(event) => {
                                      handleSidebarNavClick(event, child.path);
                                      setOpenDropdownId(null);
                                    }}
                                    className={cn(
                                      "flex w-full items-center gap-2.5 rounded-lg px-2.5 py-2 text-[13px] font-medium transition-colors cursor-pointer",
                                      childActive
                                        ? "bg-primary/10 text-primary font-semibold"
                                        : "text-gray-700 dark:text-gray-200 hover:bg-gray-100 dark:hover:bg-sidebar-accent hover:text-gray-900 dark:hover:text-white",
                                    )}
                                  >
                                    {child.icon ? (
                                      <child.icon
                                        className={cn(
                                          "w-4 h-4 shrink-0",
                                          childActive ? "text-primary" : "text-gray-500",
                                        )}
                                      />
                                    ) : null}
                                    <span className="flex-1 truncate">{child.label}</span>
                                    {child.badgeCount ? (
                                      <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white">
                                        {child.badgeCount}
                                      </span>
                                    ) : null}
                                  </Link>
                                </DropdownMenuItem>
                              );
                            })}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    ) : (
                      <Collapsible
                        open={expandedMenus[item.id]}
                        onOpenChange={(open) => setMenuOpen(item.id, open)}
                        className="group/collapsible"
                      >
                        <CollapsibleTrigger asChild>
                          <SidebarMenuButton
                            isActive={isParentActive(item.children)}
                            tooltip={item.label}
                            className="text-gray-700 dark:text-gray-200 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-sidebar-accent"
                          >
                            <span className="relative inline-flex shrink-0">
                              <item.icon className="w-4 h-4" />
                              {(sidebarCollapsed || !expandedMenus[item.id]) &&
                              item.children?.some((c) => c.badgeCount) ? (
                                <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-sidebar" />
                              ) : null}
                            </span>
                            <span>{item.label}</span>
                            {expandedMenus[item.id] ? (
                              <ChevronDown className="ml-auto w-4 h-4" />
                            ) : (
                              <ChevronRight className="ml-auto w-4 h-4" />
                            )}
                          </SidebarMenuButton>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <SidebarMenuSub>
                            {item.children?.map((child) =>
                              child.comingSoon ? (
                              <SidebarMenuSubItem key={child.id}>
                                <SidebarMenuSubButton
                                  aria-disabled
                                  className="cursor-default text-gray-400 hover:bg-transparent hover:text-gray-400 dark:text-muted-foreground dark:hover:bg-transparent"
                                >
                                  <span>{child.label}</span>
                                  <ComingSoonBadge />
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                              ) : (
                              <SidebarMenuSubItem key={child.id ?? child.path}>
                                <SidebarMenuSubButton
                                  asChild
                                  isActive={isSidebarChildActive(child)}
                                  className={cn(
                                    "text-gray-600 dark:text-gray-300 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-sidebar-accent",
                                    isSidebarChildActive(child) &&
                                      "sidebar-active-orange",
                                  )}
                                >
                                  <Link
                                    href={child.path}
                                    onClick={(event) =>
                                      handleSidebarNavClick(event, child.path)
                                    }
                                  >
                                    {child.icon ? (
                                      <child.icon className="w-4 h-4 shrink-0" />
                                    ) : null}
                                    <span>{child.label}</span>
                                    {child.badgeCount ? (
                                      <span className="ml-auto flex h-5 min-w-5 items-center justify-center rounded-full bg-red-500 px-1.5 text-[11px] font-bold text-white">
                                        {child.badgeCount}
                                      </span>
                                    ) : null}
                                  </Link>
                                </SidebarMenuSubButton>
                              </SidebarMenuSubItem>
                              ),
                            )}
                          </SidebarMenuSub>
                        </CollapsibleContent>
                      </Collapsible>
                    )
                  ) : (
                    <SidebarMenuButton
                      asChild
                      isActive={isSidebarChildActive(item.path)}
                      tooltip={item.label}
                      className={cn(
                        "text-gray-700 dark:text-gray-200 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-sidebar-accent",
                        isSidebarChildActive(item.path) &&
                          "sidebar-active-orange",
                      )}
                    >
                      <Link
                        href={item.path}
                        onClick={(event) =>
                          handleSidebarNavClick(event, item.path)
                        }
                      >
                        <span className="relative inline-flex shrink-0">
                              <item.icon className="w-4 h-4" />
                              {(sidebarCollapsed || !expandedMenus[item.id]) &&
                              item.children?.some((c) => c.badgeCount) ? (
                                <span className="absolute -right-1 -top-1 h-2 w-2 rounded-full bg-red-500 ring-2 ring-white dark:ring-sidebar" />
                              ) : null}
                            </span>
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  )}
                </SidebarMenuItem>
              ))
              )}
            </SidebarMenu>
            {planPending || !isIndividualPlan ? null : (
              <div className={cn("px-2 pt-3", sidebarCollapsed && "px-1.5")}>
                <Button
                  type="button"
                  title="Create event"
                  onClick={() => setCreateEventOpen(true)}
                  className={cn(
                    "h-9 w-full gap-2 rounded-lg bg-primary text-sm font-medium text-primary-foreground shadow-none hover:bg-primary/90",
                    sidebarCollapsed && "h-9 w-9 px-0",
                  )}
                >
                  <Plus className="h-4 w-4" />
                  {sidebarCollapsed ? null : "Create event"}
                </Button>
              </div>
            )}
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        {planPending ? null : sidebarCollapsed ? (
          <Link
            href={creditsHref}
            title={creditsLabel}
            onClick={(event) => handleSidebarNavClick(event, creditsHref)}
            className="mx-auto flex h-9 w-9 items-center justify-center rounded-lg text-primary hover:bg-primary/10"
          >
            <Database className="h-4 w-4" />
          </Link>
        ) : (
          <div
            className={cn(
              "flex items-center gap-2.5 rounded-xl bg-primary/[0.07] px-3 py-2.5 dark:bg-primary/15",
              creditsActive && "ring-1 ring-primary/30",
            )}
          >
            <Database className="h-5 w-5 shrink-0 text-primary" aria-hidden />
            <Link
              href={creditsHref}
              onClick={(event) => handleSidebarNavClick(event, creditsHref)}
              className="group min-w-0 flex-1 leading-tight"
            >
              <span className="block truncate text-[11px] text-gray-600 dark:text-muted-foreground">
                Credits Balance
              </span>
              <span className="flex items-center gap-1 text-base font-bold text-gray-950 dark:text-foreground">
                {creditCount}
                <ChevronRight className="h-3.5 w-3.5 text-gray-500 transition-transform group-hover:translate-x-0.5" />
              </span>
            </Link>
            <Button
              asChild
              size="sm"
              className="h-8 shrink-0 gap-1.5 rounded-lg px-3 text-xs font-semibold shadow-none"
            >
              <Link
                href={creditsHref}
                onClick={(event) => handleSidebarNavClick(event, creditsHref)}
              >
                <Zap className="h-3.5 w-3.5" />
                Upgrade
              </Link>
            </Button>
          </div>
        )}

        {/* Sidebar Collapse / Open Toggle Button */}
        <SidebarMenu>
          <SidebarMenuItem>
            <SidebarMenuButton
              onClick={toggleSidebar}
              tooltip={sidebarCollapsed ? "Expand sidebar (⌘B)" : "Collapse sidebar (⌘B)"}
              className={cn(
                "w-full h-9 rounded-lg text-gray-500 hover:text-gray-900 hover:bg-gray-100 dark:text-gray-400 dark:hover:text-gray-100 dark:hover:bg-sidebar-accent transition-colors",
                sidebarCollapsed ? "justify-center px-0" : "justify-between px-2.5",
              )}
            >
              <div className="flex items-center gap-2">
                {sidebarCollapsed ? (
                  <PanelLeftOpen className="h-4 w-4 text-gray-600 dark:text-gray-300 shrink-0" />
                ) : (
                  <>
                    <PanelLeftClose className="h-4 w-4 text-gray-600 dark:text-gray-300 shrink-0" />
                    <span className="text-xs font-medium text-gray-700 dark:text-gray-200">Collapse sidebar</span>
                  </>
                )}
              </div>
              {/* {!sidebarCollapsed && (
                <kbd className="pointer-events-none rounded border border-gray-200 bg-gray-50 px-1.5 py-0.5 text-[10px] font-medium text-gray-400">
                  ⌘B
                </kbd>
              )} */}
            </SidebarMenuButton>
          </SidebarMenuItem>
        </SidebarMenu>
      </SidebarFooter>
      <Dialog
        open={createEventOpen}
        onOpenChange={(open) => {
          setCreateEventOpen(open);
          if (!open) {
            setEventName("");
            setEventDescription("");
          }
        }}
      >
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Create event</DialogTitle>
          </DialogHeader>
          <form
            className="space-y-4"
            onSubmit={(event) => {
              event.preventDefault();
              void saveEvent();
            }}
          >
            <div className="space-y-1.5">
              <Label htmlFor="sidebar-event-name">Name</Label>
              <Input
                id="sidebar-event-name"
                value={eventName}
                onChange={(event) => setEventName(event.target.value)}
                placeholder="Event name"
                autoFocus
                required
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="sidebar-event-description">Description</Label>
              <Textarea
                id="sidebar-event-description"
                value={eventDescription}
                onChange={(event) => setEventDescription(event.target.value)}
                placeholder="What is this event about?"
                rows={4}
              />
            </div>
            <DialogFooter>
              <Button
                type="button"
                variant="outline"
                onClick={() => setCreateEventOpen(false)}
                disabled={creatingEvent}
              >
                Cancel
              </Button>
              <Button type="submit" disabled={creatingEvent || !eventName.trim()}>
                {creatingEvent ? "Saving…" : "Save"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>
    </Sidebar>
  );
}
