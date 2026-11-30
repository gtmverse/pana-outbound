// @ts-nocheck
import {
  ReactNode,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import { Search, ArrowLeft, X } from "lucide-react";
import { cn } from "@/lib/utils";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { workspacePath, workspaceSuffixFromAsPath } from "@/lib/workspacePath";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import WorkspaceRouteGuard from "@/components/WorkspaceRouteGuard";
import { Input } from "@/components/ui/input";
import {
  isIndividualSettingsPath,
  SETTINGS_NAV_GROUPS,
  type SettingsNavItem,
} from "@/components/settings/settings-nav";
import { HeaderProvider } from "@/lib/HeaderContext";
import { ThemeToggle } from "@/components/theme-toggle";

interface SettingsLayoutProps {
  children: ReactNode;
  activeSection?: string;
  /** Override the main pane (default scrolls). Use overflow-hidden for nested sticky layouts. */
  contentClassName?: string;
}

const SIDEBAR_WIDTH = "w-[260px]";
const HEADER_H = "h-12";
const SIDEBAR_SCROLL_KEY = "settings_sidebar_scroll_top";
let memorySidebarScrollTop = 0;

const useIsomorphicLayoutEffect =
  typeof window !== "undefined" ? useLayoutEffect : useEffect;

function normPath(p: string) {
  if (!p) return "/";
  const t = p.trim().replace(/\/$/, "");
  return t || "/";
}

export default function SettingsLayout({
  children,
  activeSection,
  contentClassName,
}: SettingsLayoutProps) {
  const router = useRouter();
  const ws = useWorkspaceId();
  const [search, setSearch] = useState("");
  const navRef = useRef<HTMLElement>(null);

  const handleNavScroll = () => {
    if (navRef.current) {
      memorySidebarScrollTop = navRef.current.scrollTop;
    }
  };

  const saveScrollPos = () => {
    if (navRef.current) {
      memorySidebarScrollTop = navRef.current.scrollTop;
      try {
        sessionStorage.setItem(
          SIDEBAR_SCROLL_KEY,
          String(memorySidebarScrollTop),
        );
      } catch {
        // ignore
      }
    }
  };

  useIsomorphicLayoutEffect(() => {
    const el = navRef.current;
    if (!el) return;
    try {
      const stored = sessionStorage.getItem(SIDEBAR_SCROLL_KEY);
      const top = stored != null ? Number(stored) : memorySidebarScrollTop;
      if (!Number.isNaN(top) && top > 0) {
        el.scrollTop = top;
      }
    } catch {
      if (memorySidebarScrollTop > 0) {
        el.scrollTop = memorySidebarScrollTop;
      }
    }
  }, [router.asPath]);

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const hrefWs = ws ?? userData?.active_workspace?.id;
  const isAdmin = userData?.permissions?.is_workspace_admin || false;
  const isIndividualPlan = getPlanSegmentFromMe(userData) === "individual";
  const settingsSuffix = workspaceSuffixFromAsPath(router.asPath || "");
  const blockedForIndividual =
    isIndividualPlan &&
    settingsSuffix.startsWith("/settings") &&
    !isIndividualSettingsPath(settingsSuffix);

  useEffect(() => {
    if (!router.isReady || !blockedForIndividual || !hrefWs) return;
    router.replace(workspacePath(hrefWs, "/settings/profile"));
  }, [blockedForIndividual, hrefWs, router]);

  const { data: accessReqCountData } = useSWR(
    hrefWs && isAdmin ? ["access-req-count", hrefWs] : null,
    () => apiClient.getWorkspaceAccessRequestsCount(hrefWs),
  );
  const teamPendingAccessCount = Number(accessReqCountData?.count ?? 0);

  const navGroups = useMemo(() => {
    const q = search.trim().toLowerCase();
    const isTeamSettingsActive =
      activeSection === "/settings/team" ||
      settingsSuffix.startsWith("/settings/team");
    return SETTINGS_NAV_GROUPS.map((group) => ({
      ...group,
      sections: group.sections
        .map((section) => ({
          ...section,
          items: section.items
            .filter((item) => {
              if (item.id === "team" && isTeamSettingsActive) return true;
              return !item.teamOnly || !isIndividualPlan;
            })
            .filter((item) => !item.adminOnly || isAdmin)
            .filter((item) => !q || item.label.toLowerCase().includes(q))
            .map((item) =>
              item.id === "team" && teamPendingAccessCount > 0
                ? { ...item, badgeCount: teamPendingAccessCount }
                : item,
            ),
        }))
        .filter((section) => section.items.length > 0),
    })).filter((group) => group.sections.length > 0);
  }, [activeSection, isAdmin, isIndividualPlan, search, settingsSuffix, teamPendingAccessCount]);

  const isActive = (item: SettingsNavItem) => {
    if (!hrefWs) return false;
    const paths = [item.path, ...(item.relatedPaths ?? [])];
    if (router.isReady) {
      const base = normPath((router.asPath ?? "").split("?")[0]);
      return paths.some((itemPath) => {
        const full = normPath(workspacePath(hrefWs, itemPath));
        return base === full || base.startsWith(`${full}/`);
      });
    }
    if (activeSection) {
      return paths.some(
        (itemPath) => normPath(activeSection) === normPath(itemPath),
      );
    }
    return false;
  };

  const dashboardHref = workspacePath(hrefWs, "/dashboard");

  const NavItem = ({
    item,
  }: {
    item: SettingsNavItem & { badgeCount?: number };
  }) => {
    const Icon = item.icon;

    if (item.externalUrl) {
      return (
        <a
          href={item.externalUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="group flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium text-gray-700 transition-colors hover:bg-gray-200/70 hover:text-gray-950"
        >
          {Icon ? (
            <Icon
              className="h-4 w-4 shrink-0 text-gray-500 transition-colors group-hover:text-gray-700"
              aria-hidden
            />
          ) : null}
          <span className="truncate">{item.label}</span>
        </a>
      );
    }

    const active = isActive(item);

    return (
      <Link
        href={workspacePath(hrefWs, item.path)}
        scroll={false}
        onClick={saveScrollPos}
        aria-current={active ? "page" : undefined}
        className={cn(
          "group flex h-8 items-center gap-2.5 rounded-md px-2.5 text-[13px] font-medium transition-colors",
          active
            ? "bg-gray-900 text-white dark:bg-primary dark:text-primary-foreground shadow-2xs"
            : "text-gray-700 dark:text-gray-300 hover:bg-gray-200/70 dark:hover:bg-slate-800 hover:text-gray-950 dark:hover:text-white",
        )}
      >
        {Icon ? (
          <Icon
            className={cn(
              "h-4 w-4 shrink-0 transition-colors",
              active
                ? "text-white dark:text-primary-foreground"
                : "text-gray-500 dark:text-gray-400 group-hover:text-gray-700 dark:group-hover:text-gray-200",
            )}
            aria-hidden
          />
        ) : null}
        <span className="min-w-0 flex-1 truncate">{item.label}</span>
        {typeof item.badgeCount === "number" && item.badgeCount > 0 ? (
          <span
            className={cn(
              "inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full px-1 text-[10px] font-semibold leading-none",
              active
                ? "bg-white/20 text-white"
                : "bg-primary text-white",
            )}
          >
            {item.badgeCount > 99 ? "99+" : item.badgeCount}
          </span>
        ) : null}
      </Link>
    );
  };

  return (
    <WorkspaceRouteGuard>
      <HeaderProvider>
        <div className="flex h-screen flex-col bg-white dark:bg-background text-foreground transition-colors">
        <div className="flex min-h-0 flex-1">
          <aside
            className={cn(
              SIDEBAR_WIDTH,
              "flex shrink-0 flex-col border-r border-gray-200 dark:border-border bg-[#f0f0f2] dark:bg-card transition-colors",
            )}
          >
            <div
              className={cn(
                HEADER_H,
                "flex shrink-0 items-center justify-between gap-2 border-b border-gray-200 dark:border-border px-3",
              )}
            >
              <div className="flex items-center gap-2 min-w-0">
                <Link
                  href={dashboardHref}
                  className="rounded-md p-1.5 text-gray-600 dark:text-gray-400 transition-colors hover:bg-white dark:hover:bg-slate-800 hover:text-gray-900 dark:hover:text-white"
                  aria-label="Back to dashboard"
                >
                  <ArrowLeft className="h-4 w-4" />
                </Link>
                <h1 className="text-[15px] font-semibold tracking-tight text-gray-900 dark:text-gray-100">
                  Settings
                </h1>
              </div>
              <ThemeToggle align="start" />
            </div>

            <div className="shrink-0 px-3 pb-2 pt-3">
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-500" />
                <Input
                  type="search"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search settings…"
                  className="h-8 border-gray-300 dark:border-border bg-white dark:bg-card pl-8 pr-8 text-[13px] text-gray-900 dark:text-gray-100 shadow-none placeholder:text-gray-500 focus-visible:ring-gray-400"
                />
                {search ? (
                  <button
                    type="button"
                    onClick={() => setSearch("")}
                    className="absolute right-1.5 top-1/2 flex h-6 w-6 -translate-y-1/2 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-800"
                    aria-label="Clear search"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                ) : null}
              </div>
            </div>

            <nav
              ref={navRef}
              onScroll={handleNavScroll}
              className="custom-sidebar-scrollbar flex flex-1 flex-col gap-5 overflow-y-auto px-2 pb-4 pt-1"
            >
              {navGroups.flatMap((group) =>
                group.sections.map((section) => {
                  const heading =
                    group.sections.length === 1 ? group.label : section.label;

                  return (
                    <div key={`${group.id}-${section.id}`} className="flex flex-col gap-1">
                      <p className="px-2.5 pb-0.5 text-[11px] font-semibold uppercase tracking-[0.08em] text-gray-500">
                        {heading}
                      </p>
                      <div className="flex flex-col gap-0.5">
                        {section.items.map((item) => (
                          <NavItem key={item.id} item={item} />
                        ))}
                      </div>
                    </div>
                  );
                }),
              )}
              {navGroups.length === 0 ? (
                <p className="px-2.5 py-6 text-center text-[13px] text-gray-500">
                  No settings match “{search.trim()}”
                </p>
              ) : null}
            </nav>
          </aside>

          <div
            className={cn(
              "min-h-0 min-w-0 flex-1 bg-white dark:bg-background transition-colors",
              contentClassName ?? "overflow-y-auto",
            )}
          >
            {blockedForIndividual ? null : children}
          </div>
        </div>
      </div>
      </HeaderProvider>
    </WorkspaceRouteGuard>
  );
}
