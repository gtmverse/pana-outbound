// @ts-nocheck
import { createContext, ReactNode, useContext, useEffect, useMemo } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import useSWR from "swr";
import { cn } from "@/lib/utils";
import apiClient from "@/lib/apiClient";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { SectionLoader } from "@/components/ui/loader";
import {
  SETTINGS_NAV_GROUPS,
  type SettingsNavItem,
} from "@/components/settings/settings-nav";
import {
  settingsModalUrl,
  settingsRouteToModalUrl,
  settingsSectionFromPath,
} from "@/lib/settingsModal";

/** True inside the settings popup (SettingsModal). */
export const SettingsModalContext = createContext(false);

interface SettingsLayoutProps {
  children?: ReactNode;
  /** Kept for existing pages; the popup works out the active section from the URL. */
  activeSection?: string;
  /** Override the content pane (default scrolls). Use overflow-hidden for nested sticky layouts. */
  contentClassName?: string;
}

/**
 * Every settings page renders inside this. In the popup it is just the
 * scrolling content pane; opened at its own URL it moves the user into the
 * popup over the last app page they were on.
 */
export default function SettingsLayout({ children, contentClassName }: SettingsLayoutProps) {
  const inModal = useContext(SettingsModalContext);
  const router = useRouter();
  const ws = useWorkspaceId();

  useEffect(() => {
    if (inModal || !router.isReady || !ws) return;
    const section = settingsSectionFromPath(router.asPath);
    void router.replace(settingsRouteToModalUrl(ws, section, router.query));
  }, [inModal, router, router.isReady, ws]);

  if (!inModal) {
    return (
      <div className="flex h-screen items-center justify-center bg-background">
        <SectionLoader />
      </div>
    );
  }

  return (
    <div className={cn("h-full min-h-0", contentClassName ?? "overflow-y-auto")}>{children}</div>
  );
}

function itemSections(item: SettingsNavItem): string[] {
  return [item.path, ...(item.relatedPaths ?? [])].map(settingsSectionFromPath);
}

export function isSettingsNavItemActive(item: SettingsNavItem, section: string): boolean {
  return itemSections(item).some((s) => section === s || section.startsWith(`${s}/`));
}

/** The settings menu shown down the left of the popup. */
export function SettingsNav({ section, className }: { section: string; className?: string }) {
  const router = useRouter();
  const ws = useWorkspaceId();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const hrefWs = ws ?? userData?.active_workspace?.id;
  const isAdmin = userData?.permissions?.is_workspace_admin || false;

  const { data: accessReqCountData } = useSWR(
    hrefWs && isAdmin ? ["access-req-count", hrefWs] : null,
    () => apiClient.getWorkspaceAccessRequestsCount(hrefWs),
  );
  const teamPendingAccessCount = Number(accessReqCountData?.count ?? 0);

  const navGroups = useMemo(
    () =>
      SETTINGS_NAV_GROUPS.map((group) => ({
        ...group,
        sections: group.sections
          .map((s) => ({
            ...s,
            items: s.items
              .filter((item) => !item.adminOnly || isAdmin)
              .map((item) =>
                item.id === "team" && teamPendingAccessCount > 0
                  ? { ...item, badgeCount: teamPendingAccessCount }
                  : item,
              ),
          }))
          .filter((s) => s.items.length > 0),
      })).filter((group) => group.sections.length > 0),
    [isAdmin, teamPendingAccessCount],
  );

  return (
    <nav aria-label="Settings" className={cn("flex flex-col gap-5", className)}>
      {navGroups.flatMap((group) =>
        group.sections.map((s) => (
          <div key={`${group.id}-${s.id}`} className="flex flex-col gap-1">
            <p className="px-2.5 pb-0.5 text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400 dark:text-muted-foreground">
              {group.sections.length === 1 ? group.label : s.label}
            </p>
            <div className="flex flex-col gap-0.5">
              {s.items.map((item) => (
                <SettingsNavLink
                  key={item.id}
                  item={item}
                  active={isSettingsNavItemActive(item, section)}
                  href={settingsModalUrl(router, settingsSectionFromPath(item.path))}
                />
              ))}
            </div>
          </div>
        )),
      )}
    </nav>
  );
}

function SettingsNavLink({
  item,
  active,
  href,
}: {
  item: SettingsNavItem & { badgeCount?: number };
  active: boolean;
  href: object;
}) {
  const Icon = item.icon;
  const base =
    "group flex h-8 items-center gap-2.5 rounded-lg px-2.5 text-[13px] font-medium transition-colors";

  if (item.externalUrl) {
    return (
      <a
        href={item.externalUrl}
        target="_blank"
        rel="noopener noreferrer"
        className={cn(base, "text-gray-600 hover:bg-black/[0.04] hover:text-gray-950 dark:text-gray-300 dark:hover:bg-sidebar-accent dark:hover:text-white")}
      >
        {Icon ? <Icon className="h-4 w-4 shrink-0 text-gray-500" aria-hidden /> : null}
        <span className="truncate">{item.label}</span>
      </a>
    );
  }

  return (
    <Link
      href={href}
      shallow
      scroll={false}
      aria-current={active ? "page" : undefined}
      className={cn(
        base,
        active
          ? "bg-white text-gray-950 shadow-sm ring-1 ring-black/[0.06] dark:bg-sidebar-accent dark:text-white dark:ring-white/10"
          : "text-gray-600 dark:text-gray-300 hover:bg-black/[0.04] dark:hover:bg-sidebar-accent hover:text-gray-950 dark:hover:text-white",
      )}
    >
      {Icon ? (
        <Icon
          className={cn(
            "h-4 w-4 shrink-0 transition-colors",
            active
              ? "text-primary"
              : "text-gray-500 dark:text-gray-400 group-hover:text-gray-700 dark:group-hover:text-gray-200",
          )}
          aria-hidden
        />
      ) : null}
      <span className="min-w-0 flex-1 truncate">{item.label}</span>
      {typeof item.badgeCount === "number" && item.badgeCount > 0 ? (
        <span className="inline-flex h-[18px] min-w-[18px] shrink-0 items-center justify-center rounded-full bg-primary px-1 text-[10px] font-semibold leading-none text-white">
          {item.badgeCount > 99 ? "99+" : item.badgeCount}
        </span>
      ) : null}
    </Link>
  );
}
