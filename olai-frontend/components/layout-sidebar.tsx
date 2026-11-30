// @ts-nocheck
import { readSafeReturnTo } from "@/lib/record-detail-ui";
import { useState, useMemo } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import {
  LayoutDashboard,
  CalendarDays,
  CalendarClock,
  UserStar,
  Receipt,
  Monitor,
  Settings,
  Shield,
  CreditCard,
  ChevronDown,
  ChevronRight,
  Bell,
  BarChart3,
  BarChart2,
  Compass,
  LayoutList,
  Calendar,
  Megaphone,
  ReceiptText,
  Wallet,
  Users,
  IdCard,
  ListTodo,
  Coins,
  Mail,
  Palette,
  QrCode,
  Wallpaper,
  Mic,
} from "lucide-react";
import { NavUser } from "@/components/nav-user";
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
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { Sheet, SheetContent, SheetTrigger } from "@/components/ui/sheet";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { resolveListReturnUrl } from "@/lib/listReturnUrl";
import { tryLeaveRecordDetailToPath } from "@/lib/record-detail-ui";
import { usePermissions } from "@/lib/permissions";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import { useWorkspaceSeats } from "@/lib/useWorkspaceSeats";
import { isEmailCampaignsUiEnabled } from "@/lib/emailCampaignsFeature";
import { Button } from "@/components/ui/button";
import { useNotifications } from "@/lib/useNotifications";
import { NotificationPanel } from "@/components/notifications/NotificationPanel";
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

function formatCreditCount(raw) {
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n)) return "0";
  return Math.max(0, Math.round(n)).toLocaleString();
}

export default function LayoutSidebar() {
  const router = useRouter();
  /** Seamless edge with main content on the calendar page (no vertical divider). */
  const hideMainDivider = router.pathname === "/events/[workspaceId]/calendar";
  const hideHeaderBorder =
    router.pathname === "/events/[workspaceId]/email-signature";
  const { open, isMobile } = useSidebar();
  /** Icon rail (desktop only): mobile sheet always uses the expanded header. */
  const sidebarCollapsed = Boolean(!isMobile && !open);
  const [notifOpen, setNotifOpen] = useState(false);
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
  const {
    notifications,
    unreadCount,
    unreadByCategory,
    markAsRead,
    markAllAsRead,
    archiveNotification,
    refresh: refreshNotifications,
  } = useNotifications(workspaceId, { loadLists: notifOpen });

  const [expandedMenus, setExpandedMenus] = useState({
    events: true,
    expenses: true,
    admin: true,
    "brand-kit": true,
  });

  const setMenuOpen = (menu, open) => {
    setExpandedMenus((prev) => ({ ...prev, [menu]: open }));
  };

  // A lead opened from an event's Leads tab carries ?returnTo=<event url>;
  // highlight the section the user came from (My Events), not Contacts.
  const leadReturnTo = router.pathname.startsWith("/events/[workspaceId]/leads/")
    ? readSafeReturnTo(router.query)
    : null;
  const navAsPath = leadReturnTo || router.asPath;
  const rel = appRelativePath(navAsPath, workspaceId);

  const targetRel = (fullPath) =>
    fullPath == null ? null : appRelativePath(String(fullPath), workspaceId);

  /** Sub-routes must not light up the wrong sibling (e.g. Budgets vs All Expenses). */
  const isSidebarChildActive = (child) => {
    const childPath = typeof child === "string" ? child : child?.path;
    const childSegment =
      typeof child === "object" && child != null ? child.segment : undefined;
    if (rel == null || workspaceId == null || childPath == null) return false;
    const t = targetRel(childPath);
    if (t == null) return false;
    if (t === "/expenses") {
      if (rel === "/expenses") return true;
      if (rel.startsWith("/expenses/budgets")) return false;
      return rel.startsWith("/expenses/");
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
      if (rel === "/events") {
        return eventsListSegment(router) !== "reports";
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
    if (t === "/inbox") {
      return rel === "/inbox" || rel.startsWith("/inbox/");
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

  const isWorkspaceAdmin = userData?.permissions?.is_workspace_admin === true;

  const { data: accessReqCountData } = useSWR(
    workspaceId && isWorkspaceAdmin ? ["access-req-count", workspaceId] : null,
    () => apiClient.getWorkspaceAccessRequestsCount(workspaceId),
  );
  const pendingAccessCount = Number(accessReqCountData?.count ?? 0);

  // Olai Team / Enterprise: admins manage the plan's seats from the sidebar.
  const { multiSeat } = useWorkspaceSeats(
    isIndividualPlan && isWorkspaceAdmin ? workspaceId : null,
  );

  const { data: creditBalance } = useSWR(
    isIndividualPlan && workspaceId ? ["workspace-credits", workspaceId] : null,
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

  const workspaceLogo =
    (userData?.active_workspace?.logo_url &&
      String(userData.active_workspace.logo_url).trim()) ||
    null;
  const brandWordmark = isIndividualPlan
    ? "/images/pana-olai-black.svg"
    : "/images/pana-space.svg";
  const brandIcon = isIndividualPlan
    ? "/images/pana-olai-collapse.svg"
    : "/images/pana-space-icon.svg";
  const headerLogoExpandedSrc = workspaceLogo || brandWordmark;
  const headerLogoCollapsedSrc = workspaceLogo || brandIcon;

  const expensesMenuItem = {
    id: "expenses",
    label: "Expenses",
    icon: Receipt,
    expandable: true,
    children: [
      {
        id: "expenses-all",
        label: "All Expenses",
        path: w("/expenses"),
        icon: ReceiptText,
      },
      {
        id: "expenses-budgets",
        label: "Budgets",
        path: w("/expenses/budgets"),
        icon: Wallet,
      },
    ],
  };

  const adminMenuItem = useMemo(
    () => ({
      id: "admin",
      label: "Admin",
      icon: Shield,
      expandable: true,
      children: [
        {
          id: "admin-team",
          label: "Team",
          path: w("/settings/team"),
          badgeCount: pendingAccessCount,
          icon: Users,
        },
        {
          id: "admin-bc",
          label: "Business Cards",
          path: w("/business-cards"),
          icon: IdCard,
        },
      ],
    }),
    [workspaceId, pendingAccessCount],
  );

  const eventsMenuItem = useMemo(
    () => ({
      id: "events",
      label: "Events",
      icon: CalendarDays,
      expandable: true,
      children: [
        {
          id: "events-all",
          label: "All Events",
          path: w("/events"),
          icon: LayoutList,
        },
        {
          id: "events-calendar",
          label: "Calendar",
          path: w("/calendar"),
          icon: Calendar,
        },
        ...(canView("event")
          ? [
              {
                id: "events-reports",
                label: "Reports",
                path: w("/events?segment=reports"),
                icon: BarChart2,
                segment: "reports",
              },
            ]
          : []),
      ],
    }),
    [workspaceId, canView],
  );

  const businessCardsMenuItem = {
    id: "business-cards",
    label: "Business Cards",
    icon: CreditCard,
    path: w("/business-cards"),
  };

  const dashboardMenuItem = {
    id: "dashboard",
    label: "Dashboard",
    icon: LayoutDashboard,
    path: w("/dashboard"),
  };

  const contactsMenuItem = {
    id: "leads",
    label: "Contacts",
    icon: UserStar,
    path: workspaceId
      ? resolveListReturnUrl(workspaceId, "/leads")
      : w("/leads"),
  };

  const insightsMenuItem = {
    id: "insights",
    label: "Insights",
    icon: BarChart3,
    path: w("/insights"),
  };

  const demoBookingsMenuItem = {
    id: "demo-bookings",
    label: "Demo Bookings",
    icon: Monitor,
    path: w("/demo-bookings"),
  };

  const settingsMenuItem = {
    id: "settings",
    label: "Settings",
    icon: Settings,
    path: w("/settings"),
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
    ...(process.env.NEXT_PUBLIC_AI_NOTETAKER === "1"
      ? [
          {
            id: "ai-notetaker",
            label: "AI Notetaker",
            icon: Mic,
            path: w("/ai-notetaker"),
          },
        ]
      : []),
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
    ...(multiSeat
      ? [
          {
            id: "team",
            label: "Team",
            icon: Users,
            path: w("/settings/team"),
            badgeCount: pendingAccessCount,
          },
        ]
      : []),
    settingsMenuItem,
  ];

  const menuItems = isIndividualPlan
    ? individualMenuItems
    : [
        dashboardMenuItem,
        {
          id: "events-discover",
          label: "Discover",
          icon: Compass,
          path: w("/discover"),
        },
        eventsMenuItem,
        contactsMenuItem,
        {
          id: "campaigns",
          label: "Campaigns",
          icon: Megaphone,
          path: w("/email-campaigns"),
        },
        expensesMenuItem,
        insightsMenuItem,
        demoBookingsMenuItem,
        ...(isWorkspaceAdmin ? [adminMenuItem] : [businessCardsMenuItem]),
        settingsMenuItem,
      ];

  return (
    <Sidebar
      collapsible="icon"
      className={cn(
        "bg-[#fafafa]",
        !hideMainDivider && "border-r border-[#e5e7eb]",
      )}
    >
      <SidebarHeader
        className={cn(
          "h-14 shrink-0 gap-0 p-0 px-2",
          !hideHeaderBorder && "border-b border-[#e5e7eb]",
        )}
      >
        <div
          className={cn(
            "flex h-full w-full items-center rounded-lg bg-[#f8fafb] px-2",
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
                  workspaceLogo
                    ? "h-8 w-8 object-cover object-center"
                    : "h-8 w-8 object-contain",
                )}
              />
            </div>
          ) : (
            <>
              <div className="flex w-full min-w-0 items-center justify-start pl-0.5 pr-1">
                <img
                  src={headerLogoExpandedSrc}
                  alt="Workspace logo"
                  className={cn(
                    "w-auto object-contain object-left",
                    isIndividualPlan && !workspaceLogo
                      ? "h-8 max-h-8 max-w-[10rem]"
                      : "h-9 max-h-9 max-w-[9rem] sm:max-w-[10rem]",
                  )}
                />
              </div>
              <Sheet
                open={notifOpen}
                onOpenChange={(open) => {
                  setNotifOpen(open);
                  if (open) refreshNotifications();
                }}
              >
                <SheetTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="relative h-8 w-8 shrink-0 text-gray-500 hover:text-gray-900"
                  >
                    <Bell className="w-4 h-4" />
                    {unreadCount > 0 && (
                      <span className="absolute -right-0.5 -top-0.5 flex h-[16px] min-w-[16px] items-center justify-center rounded-full bg-red-500 px-1 text-[9px] font-bold text-white shadow-sm">
                        {unreadCount > 99 ? "99+" : unreadCount}
                      </span>
                    )}
                  </Button>
                </SheetTrigger>
                <SheetContent
                  side="right"
                  className="w-[400px] p-0 sm:max-w-[400px]"
                >
                  <NotificationPanel
                    notifications={notifications}
                    unreadCount={unreadCount}
                    unreadByCategory={unreadByCategory}
                    onMarkAsRead={markAsRead}
                    onMarkAllAsRead={markAllAsRead}
                    onArchive={archiveNotification}
                    onClose={() => setNotifOpen(false)}
                    workspaceId={workspaceId}
                  />
                </SheetContent>
              </Sheet>
            </>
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
                    <Collapsible
                      open={expandedMenus[item.id]}
                      onOpenChange={(open) => setMenuOpen(item.id, open)}
                      className="group/collapsible"
                    >
                      <CollapsibleTrigger asChild>
                        <SidebarMenuButton
                          isActive={isParentActive(item.children)}
                          tooltip={item.label}
                        >
                          <item.icon className="w-4 h-4" />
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
                          {item.children?.map((child) => (
                            <SidebarMenuSubItem key={child.id ?? child.path}>
                              <SidebarMenuSubButton
                                asChild
                                isActive={isSidebarChildActive(child)}
                                className={cn(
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
                                </Link>
                              </SidebarMenuSubButton>
                            </SidebarMenuSubItem>
                          ))}
                        </SidebarMenuSub>
                      </CollapsibleContent>
                    </Collapsible>
                  ) : (
                    <SidebarMenuButton
                      asChild
                      isActive={isSidebarChildActive(item.path)}
                      tooltip={item.label}
                      className={cn(
                        "text-[#4a4a4a] hover:bg-gray-100",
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
                        <item.icon className="w-4 h-4" />
                        <span>{item.label}</span>
                      </Link>
                    </SidebarMenuButton>
                  )}
                </SidebarMenuItem>
              ))
              )}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      </SidebarContent>

      <SidebarFooter>
        {isIndividualPlan ? (
          <Link
            href={creditsHref}
            title={creditsLabel}
            onClick={(event) => handleSidebarNavClick(event, creditsHref)}
            className={cn(
              "flex items-center overflow-hidden rounded-xl border border-gray-200 text-gray-900 transition-colors hover:border-gray-300 hover:bg-gray-50",
              sidebarCollapsed
                ? "mx-auto h-9 w-9 justify-center border-transparent bg-transparent hover:bg-transparent"
                : "gap-2.5 px-2.5 py-2",
              creditsActive && !sidebarCollapsed && "border-primary/40",
            )}
            style={
              sidebarCollapsed
                ? undefined
                : {
                    background:
                      "linear-gradient(100deg, hsl(var(--primary) / 0.12) 0%, #ffffff 62%)",
                  }
            }
          >
            <span
              className={cn(
                "flex shrink-0 items-center justify-center rounded-full bg-primary text-primary-foreground",
                sidebarCollapsed ? "h-5 w-5" : "h-8 w-8",
              )}
            >
              <Coins className={sidebarCollapsed ? "h-3 w-3" : "h-4 w-4"} />
            </span>
            {sidebarCollapsed ? null : (
              <span className="min-w-0 leading-tight">
                <span className="block truncate text-[13px] font-semibold text-gray-950">
                  {creditsLabel}
                </span>
                <span className="block text-[11px] text-gray-500">
                  Get more credits
                </span>
              </span>
            )}
          </Link>
        ) : null}
        <NavUser user={userData?.user} />
      </SidebarFooter>
    </Sidebar>
  );
}
