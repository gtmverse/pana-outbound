import { useEffect, useState, type MouseEvent } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import type { IconType } from "react-icons";
import {
  HiOutlineCalendarDays,
  HiOutlineChartBarSquare,
  HiOutlineBanknotes,
  HiOutlineUsers,
  HiOutlineRectangleStack,
} from "react-icons/hi2";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import {
  MODULE_REPORT_PERMISSION,
  usePermissions,
  type PermissionModule,
} from "@/lib/permissions";

export type ModuleReportTab = {
  id: string;
  label: string;
  icon: IconType;
  segment?: "reports";
};

export type ModuleReportTabConfig = {
  tabs: ModuleReportTab[];
  ariaLabel: string;
  suppressTitle?: boolean;
  pathname: string;
};

export function parseModuleReportSegment(
  query: Record<string, string | string[] | undefined>,
): "list" | "reports" {
  const raw = query.segment;
  const value = typeof raw === "string" ? raw : Array.isArray(raw) ? raw[0] : "";
  return value === "reports" ? "reports" : "list";
}

export function parseModuleReportSegmentFromRouter(router: {
  query: Record<string, string | string[] | undefined>;
  asPath: string;
}): "list" | "reports" {
  const qs = router.asPath.split("?")[1] ?? "";
  if (!qs) return "list";
  return new URLSearchParams(qs).get("segment") === "reports"
    ? "reports"
    : "list";
}

/** Read tab from URL on every render; bump revision after navigations. */
export function useModuleReportTab(): "list" | "reports" {
  const router = useRouter();
  const [revision, setRevision] = useState(0);

  useEffect(() => {
    const bump = () => setRevision((n) => n + 1);
    router.events.on("routeChangeComplete", bump);
    router.events.on("routeChangeError", bump);
    if (typeof window !== "undefined") {
      window.addEventListener("popstate", bump);
    }
    return () => {
      router.events.off("routeChangeComplete", bump);
      router.events.off("routeChangeError", bump);
      if (typeof window !== "undefined") {
        window.removeEventListener("popstate", bump);
      }
    };
  }, [router.events]);

  void revision;
  return parseModuleReportSegmentFromRouter(router);
}

export function isModuleReportTabActive(
  tab: ModuleReportTab,
  segment: "list" | "reports",
): boolean {
  const onReports = segment === "reports";
  if (tab.segment === "reports") return onReports;
  return !onReports;
}

const MODULE_REPORT_TAB_CONFIGS: ModuleReportTabConfig[] = [
  {
    ariaLabel: "Demo bookings",
    suppressTitle: true,
    pathname: "/events/[workspaceId]/demo-bookings",
    tabs: [
      { id: "list", label: "Bookings", icon: HiOutlineCalendarDays },
      {
        id: "reports",
        label: "Reports",
        icon: HiOutlineChartBarSquare,
        segment: "reports",
      },
    ],
  },
  {
    ariaLabel: "Contacts",
    suppressTitle: true,
    pathname: "/events/[workspaceId]/leads",
    tabs: [
      { id: "list", label: "Contacts", icon: HiOutlineUsers },
      {
        id: "reports",
        label: "Reports",
        icon: HiOutlineChartBarSquare,
        segment: "reports",
      },
    ],
  },
  {
    ariaLabel: "Expenses",
    suppressTitle: true,
    pathname: "/events/[workspaceId]/expenses",
    tabs: [
      { id: "list", label: "Expenses", icon: HiOutlineBanknotes },
      {
        id: "reports",
        label: "Reports",
        icon: HiOutlineChartBarSquare,
        segment: "reports",
      },
    ],
  },
  {
    ariaLabel: "Budgets",
    suppressTitle: true,
    pathname: "/events/[workspaceId]/expenses/budgets",
    tabs: [
      { id: "list", label: "Budgets", icon: HiOutlineRectangleStack },
      {
        id: "reports",
        label: "Reports",
        icon: HiOutlineChartBarSquare,
        segment: "reports",
      },
    ],
  },
];

export function getModuleReportPermissionModule(
  pathname: string,
): PermissionModule | null {
  return MODULE_REPORT_PERMISSION[pathname] ?? null;
}

function filterReportTabs(
  tabs: ModuleReportTab[],
  canViewReports: boolean,
): ModuleReportTab[] {
  if (canViewReports) return tabs;
  return tabs.filter((tab) => tab.segment !== "reports");
}

export function getModuleReportTabConfig(
  pathname: string,
): ModuleReportTabConfig | null {
  return MODULE_REPORT_TAB_CONFIGS.find((c) => c.pathname === pathname) ?? null;
}

function moduleBasePath(config: ModuleReportTabConfig): string {
  const idx = config.pathname.indexOf("[workspaceId]");
  return config.pathname.slice(idx + "[workspaceId]".length) || "/";
}

function readWorkspaceId(
  query: Record<string, string | string[] | undefined>,
): string | null {
  const raw = query.workspaceId;
  if (typeof raw === "string" && raw) return raw;
  if (Array.isArray(raw) && raw[0]) return raw[0];
  return null;
}

function buildTabUrl(
  config: ModuleReportTabConfig,
  currentQuery: Record<string, string | string[] | undefined>,
  tab: ModuleReportTab,
): string {
  const workspaceId = readWorkspaceId(currentQuery);
  if (!workspaceId) return "#";
  const base = moduleBasePath(config);
  if (tab.segment === "reports") {
    return `${workspacePath(workspaceId, base)}?segment=reports`;
  }
  return workspacePath(workspaceId, base);
}

function ModuleReportTabLink({
  tab,
  href,
  active,
  className,
  showIcon = false,
}: {
  tab: ModuleReportTab;
  href: string;
  active: boolean;
  className?: string;
  showIcon?: boolean;
}) {
  const router = useRouter();
  const Icon = tab.icon;
  const handleClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (tab.segment === "reports") return;
    const workspaceId = readWorkspaceId(router.query);
    if (!workspaceId) return;
    const config = getModuleReportTabConfig(router.pathname);
    if (!config) return;
    const forceFullNavModules = new Set([
      "/events/[workspaceId]/demo-bookings",
      "/events/[workspaceId]/expenses/budgets",
    ]);
    if (!forceFullNavModules.has(config.pathname)) return;
    if (
      href.split("?")[0] !==
      workspacePath(workspaceId, moduleBasePath(config)).split("?")[0]
    ) {
      return;
    }
    event.preventDefault();
    window.location.assign(href);
  };
  return (
    <Link
      href={href}
      scroll={false}
      role="tab"
      aria-selected={active}
      onClick={handleClick}
      className={cn(
        "rounded-md px-3 py-1.5 text-sm font-medium transition-colors whitespace-nowrap",
        active
          ? "bg-gray-100 text-gray-900"
          : "text-gray-500 hover:bg-gray-50 hover:text-gray-800",
        showIcon && "flex items-center gap-2 py-2",
        className,
      )}
    >
      {showIcon ? <Icon className="h-4 w-4 shrink-0 text-gray-500" aria-hidden /> : null}
      {tab.label}
    </Link>
  );
}

export function ModuleReportSubNav({
  tabs,
  config,
  className,
  canViewReports = true,
}: {
  workspaceId: string;
  tabs: ModuleReportTab[];
  baseHref: string;
  config: ModuleReportTabConfig;
  className?: string;
  canViewReports?: boolean;
}) {
  const router = useRouter();
  const segment = useModuleReportTab();
  const visibleTabs = filterReportTabs(tabs, canViewReports);
  return (
    <div className={cn("mb-3 shrink-0 px-6 pb-2 pt-[7px]", className)}>
      <div className="flex min-h-10 items-end gap-2" role="tablist">
        {visibleTabs.map((tab, index) => (
          <div key={tab.id} className="flex items-end">
            {index === 1 ? (
              <div className="mx-2.5 mb-2 h-5 w-px shrink-0 bg-gray-200" aria-hidden />
            ) : null}
            <ModuleReportTabLink
              tab={tab}
              href={buildTabUrl(config, router.query, tab)}
              active={isModuleReportTabActive(tab, segment)}
              showIcon
              className={cn(
                !isModuleReportTabActive(tab, segment) && "text-gray-600 hover:text-gray-900",
                isModuleReportTabActive(tab, segment) && "bg-gray-100 text-gray-900",
              )}
            />
          </div>
        ))}
      </div>
    </div>
  );
}

export function ModuleReportHeaderTabs({
  config,
  canViewReports = true,
}: {
  config: ModuleReportTabConfig;
  ariaLabel?: string;
  canViewReports?: boolean;
}) {
  const router = useRouter();
  const segment = useModuleReportTab();
  const visibleTabs = filterReportTabs(config.tabs, canViewReports);
  return (
    <div className="flex shrink-0 items-center gap-0.5" role="tablist" aria-label={config.ariaLabel}>
      {visibleTabs.map((tab) => (
        <ModuleReportTabLink
          key={tab.id}
          tab={tab}
          href={buildTabUrl(config, router.query, tab)}
          active={isModuleReportTabActive(tab, segment)}
        />
      ))}
    </div>
  );
}

export function ModuleReportHeaderNav() {
  const router = useRouter();
  if (!router.isReady) return null;
  const config = getModuleReportTabConfig(router.pathname);
  if (!config) return null;
  return <ModuleReportHeaderTabs config={config} />;
}

export function useModuleReportAccess(pathname: string, workspaceId?: string) {
  const { canView, isLoading } = usePermissions(workspaceId);
  const reportModule = getModuleReportPermissionModule(pathname);
  return {
    canViewReports: !reportModule || canView(reportModule),
    reportModule,
    isLoading: Boolean(workspaceId) && isLoading,
  };
}

export const DEMO_BOOKINGS_REPORT_TABS = MODULE_REPORT_TAB_CONFIGS[0].tabs;
export const LEADS_REPORT_TABS = MODULE_REPORT_TAB_CONFIGS[1].tabs;
export const EXPENSES_REPORT_TABS = MODULE_REPORT_TAB_CONFIGS[2].tabs;
export const BUDGETS_REPORT_TABS = MODULE_REPORT_TAB_CONFIGS[3].tabs;

export { MODULE_REPORT_TAB_CONFIGS };
