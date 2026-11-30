// @ts-nocheck
"use client";

import {
  BadgeCheck,
  Bell,
  Building2,
  Check,
  ChevronDown,
  ChevronsUpDown,
  LifeBuoy,
  LogOut,
  MessageCircle,
  Moon,
  Settings,
  Shield,
  Sparkles,
} from "lucide-react";

import { UserAvatar } from "@/components/ui/user-avatar";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import {
  SidebarMenu,
  SidebarMenuButton,
  SidebarMenuItem,
  useSidebar,
} from "@/components/ui/sidebar";
import { Sheet, SheetContent } from "@/components/ui/sheet";
import { NotificationPanel } from "@/components/notifications/NotificationPanel";
import { useNotifications } from "@/lib/useNotifications";
import { useSession, signOut } from "next-auth/react";
import { useRouter } from "next/router";
import { useMemo, useState } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import apiClient from "../lib/apiClient";
import { clearLastWorkspaceId, setLastWorkspaceId } from "@/lib/lastWorkspace";
import { cn } from "@/lib/utils";
import { ThemeToggle } from "@/components/theme-toggle";
import { Switch } from "@/components/ui/switch";
import {
  isFreshchatEnabled,
  openSupportChat,
  setChatLauncherMode,
  useChatLauncherMode,
} from "@/lib/chatLauncherPref";
import {
  queryStringFromAsPath,
  workspacePath,
  workspaceSuffixFromAsPath,
} from "@/lib/workspacePath";
import { CreateProvisionedWorkspaceDialog } from "@/components/platform/create-provisioned-workspace-dialog";

type NavUserProps = {
  user?: {
    first_name?: string;
    last_name?: string;
    name?: string;
    email?: string;
    avatar?: string;
  };
  variant?: "sidebar" | "topbar";
};

function workspaceIdFromQuery(
  query: Record<string, string | string[] | undefined> | undefined,
): string | null {
  const raw = query?.workspaceId;
  if (raw == null) return null;
  const id = Array.isArray(raw) ? raw[0] : raw;
  return id ? String(id) : null;
}

export function NavUser({ user, variant = "sidebar" }: NavUserProps) {
  const { isMobile } = useSidebar();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);
  const [notifOpen, setNotifOpen] = useState(false);
  const chatLauncherMode = useChatLauncherMode();
  const supportChatEnabled = isFreshchatEnabled();

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());

  const platformAccess = userData?.platform_access;
  const canProvisionWorkspaces =
    platformAccess?.has_access &&
    ["editor", "admin"].includes(platformAccess?.role);

  const activeWorkspaceId = userData?.active_workspace?.id;
  const memberships = userData?.memberships ?? [];

  const workspaceOptions = memberships
    .map((m: { workspace?: string; workspace_name?: string }) => ({
      id: m.workspace,
      name: m.workspace_name || "Workspace",
    }))
    .filter((w: { id?: string }) => Boolean(w.id));

  /** URL is source of truth for which workspace is selected; profile may lag after navigation. */
  const currentWorkspaceId = useMemo(() => {
    const fromUrl = workspaceIdFromQuery(router.query);
    if (router.isReady && fromUrl) return fromUrl;
    if (activeWorkspaceId) return String(activeWorkspaceId);
    return null;
  }, [router.isReady, router.query, activeWorkspaceId]);

  const {
    notifications,
    unreadCount,
    unreadByCategory,
    markAsRead,
    markAllAsRead,
    archiveNotification,
    refresh: refreshNotifications,
  } = useNotifications(currentWorkspaceId, { loadLists: notifOpen });

  const workspaceSwitchBase = useMemo(() => {
    const as = router.asPath || "";
    return {
      suffix: workspaceSuffixFromAsPath(as),
      query: queryStringFromAsPath(as),
    };
  }, [router.asPath]);

  const effectiveUser = user || userData?.user;
  const displayName = String(
    [effectiveUser?.first_name, effectiveUser?.last_name].filter(Boolean).join(" ").trim() ||
      effectiveUser?.name ||
      effectiveUser?.email ||
      "",
  );

  const handleNavigation = (path: string) => {
    const ws = currentWorkspaceId;
    if (!ws) return;
    router.push(workspacePath(ws, path));
  };

  const handleSignOut = async () => {
    setLoading(true);
    try {
      clearLastWorkspaceId();
      await apiClient.logout();
      await signOut({ redirect: false });
      // Drop cached profile so the next login cannot flash a previous user.
      await globalMutate("user-profile", undefined, { revalidate: false });
      router.push("/login");
    } catch (error) {
      console.error("Logout error:", error);
      await signOut({ redirect: false });
      await globalMutate("user-profile", undefined, { revalidate: false });
      router.push("/login");
    } finally {
      setLoading(false);
    }
  };

  const trigger =
    variant === "topbar" ? (
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="flex items-center gap-2 rounded-full border border-gray-200/90 dark:border-border bg-white dark:bg-card p-0.5 pr-3 text-left transition-all hover:bg-gray-50 dark:hover:bg-slate-800 hover:border-gray-300 dark:hover:border-slate-700 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary shadow-2xs group cursor-pointer"
          aria-label="User profile menu"
        >
          <div className="relative">
            <UserAvatar
              name={displayName || effectiveUser?.email}
              toneSeed={`${displayName ?? ""}|${effectiveUser?.email ?? ""}`}
              src={effectiveUser?.avatar}
              size="lg"
              rounded="full"
            />
            {unreadCount > 0 && (
              <span className="absolute top-0 right-0 flex h-2.5 w-2.5 rounded-full bg-red-500 ring-2 ring-white dark:ring-slate-900" />
            )}
          </div>
          <span className="hidden sm:inline-block max-w-[140px] truncate text-sm font-semibold text-gray-800 dark:text-gray-100 group-hover:text-gray-950 dark:group-hover:text-white transition-colors">
            {displayName || "Account"}
          </span>
          <ChevronDown className="h-3.5 w-3.5 text-gray-400 dark:text-gray-400 group-hover:text-gray-600 dark:group-hover:text-gray-200 transition-transform duration-200" />
        </button>
      </DropdownMenuTrigger>
    ) : (
      <SidebarMenuButton
        size="lg"
        className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
      >
        <UserAvatar
          name={displayName || effectiveUser?.email}
          toneSeed={`${displayName ?? ""}|${effectiveUser?.email ?? ""}`}
          src={effectiveUser?.avatar}
          size="md"
          rounded="lg"
        />
        <div className="grid flex-1 text-left text-sm leading-tight">
          <span className="truncate font-semibold">{displayName}</span>
          <span className="truncate text-xs">{effectiveUser?.email}</span>
        </div>
        <ChevronsUpDown className="ml-auto size-4" />
      </SidebarMenuButton>
    );

  const dropdownMenu = (
    <DropdownMenu>
      {trigger}
      <DropdownMenuContent
        className={cn(
          "min-w-60 rounded-xl shadow-lg border border-gray-200/90 p-1.5",
          variant === "topbar"
            ? "w-64"
            : "w-[--radix-dropdown-menu-trigger-width]",
        )}
        side={variant === "topbar" ? "bottom" : isMobile ? "bottom" : "right"}
        align="end"
        sideOffset={variant === "topbar" ? 8 : 4}
      >
        <DropdownMenuLabel className="p-1 font-normal">
          <div
            className="flex items-center gap-2.5 px-1.5 py-1 text-left cursor-pointer rounded-lg hover:bg-gray-100/70 transition-colors"
            onClick={() => handleNavigation("/settings/profile")}
          >
            <UserAvatar
              name={displayName || effectiveUser?.email}
              toneSeed={`${displayName ?? ""}|${effectiveUser?.email ?? ""}`}
              src={effectiveUser?.avatar}
              size="md"
              rounded="lg"
            />
            <div className="grid flex-1 text-left text-sm leading-tight">
              <span className="truncate font-semibold text-gray-900">{displayName}</span>
              <span className="truncate text-xs text-gray-500">{effectiveUser?.email}</span>
            </div>
          </div>
        </DropdownMenuLabel>

        <DropdownMenuSeparator />

        {/* Notifications item with badge */}
        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() => {
              setNotifOpen(true);
              refreshNotifications();
            }}
            className="flex items-center justify-between cursor-pointer py-2 px-2.5 rounded-lg text-sm text-gray-700 hover:bg-gray-100"
          >
            <div className="flex items-center gap-2.5">
              <Bell className="h-4 w-4 text-gray-500" />
              <span>Notifications</span>
            </div>
            {unreadCount > 0 ? (
              <span className="flex h-5 min-w-[20px] items-center justify-center rounded-full bg-red-500 px-1.5 text-[10px] font-bold text-white shadow-2xs">
                {unreadCount > 99 ? "99+" : unreadCount}
              </span>
            ) : (
              <span className="text-[11px] text-gray-400">All caught up</span>
            )}
          </DropdownMenuItem>
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        {workspaceOptions.length > 0 && (
          <>
            <DropdownMenuLabel className="px-2 py-1 text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
              Workspaces
            </DropdownMenuLabel>
            <DropdownMenuGroup>
              {workspaceOptions.map((ws: { id: string; name: string }) => {
                const isCurrent =
                  currentWorkspaceId != null &&
                  String(ws.id) === String(currentWorkspaceId);
                const href =
                  workspacePath(ws.id, workspaceSwitchBase.suffix) +
                  workspaceSwitchBase.query;

                if (isCurrent) {
                  return (
                    <DropdownMenuItem
                      key={ws.id}
                      disabled
                      aria-current="page"
                      className="cursor-default opacity-100 bg-accent text-accent-foreground font-medium py-1.5 px-2.5 rounded-lg"
                    >
                      <span className="flex-1 truncate text-xs">{ws.name}</span>
                      <Check className="ml-auto size-3.5 shrink-0 text-primary" />
                    </DropdownMenuItem>
                  );
                }

                return (
                  <DropdownMenuItem
                    key={ws.id}
                    className="flex w-full cursor-pointer items-center gap-2 py-1.5 px-2.5 rounded-lg text-xs"
                    onClick={() => {
                      setLastWorkspaceId(String(ws.id));
                      window.location.assign(href);
                    }}
                  >
                    <span className="flex-1 truncate">{ws.name}</span>
                  </DropdownMenuItem>
                );
              })}
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}

        {platformAccess?.has_access && (
          <>
            <DropdownMenuGroup>
              {canProvisionWorkspaces && (
                <DropdownMenuItem
                  onClick={() => setCreateWorkspaceOpen(true)}
                  className="cursor-pointer py-1.5 px-2.5 text-xs gap-2"
                >
                  <Building2 className="h-4 w-4 text-gray-500" />
                  Create workspace
                </DropdownMenuItem>
              )}
              <DropdownMenuItem
                onClick={() => router.push("/platform/event-directory")}
                className="cursor-pointer py-1.5 px-2.5 text-xs gap-2"
              >
                <Shield className="h-4 w-4 text-gray-500" />
                Platform admin
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
          </>
        )}

        <DropdownMenuGroup>
          <DropdownMenuItem
            onClick={() => handleNavigation("/settings")}
            className="cursor-pointer py-1.5 px-2.5 text-xs gap-2"
          >
            <Settings className="h-4 w-4 text-gray-500" />
            Settings
          </DropdownMenuItem>
          <DropdownMenuItem
            onClick={() => handleNavigation("/settings/plans")}
            className="cursor-pointer py-1.5 px-2.5 text-xs gap-2"
          >
            <Sparkles className="h-4 w-4 text-gray-500" />
            Plans &amp; pricing
          </DropdownMenuItem>
          {/* A plain row, not a menu item: toggling the theme keeps the menu open */}
          <div className="flex items-center justify-between gap-2 py-1 pl-2.5 pr-1.5 text-xs">
            <span className="flex items-center gap-2">
              <Moon className="h-4 w-4 text-gray-500" />
              Dark mode
            </span>
            <ThemeToggle />
          </div>
          {supportChatEnabled && (
            <>
              {/* Plain row like dark mode: flipping it keeps the menu open */}
              <div className="flex items-center justify-between gap-2 py-1.5 pl-2.5 pr-1.5 text-xs">
                <label htmlFor="support-chat-toggle" className="flex cursor-pointer items-center gap-2">
                  <MessageCircle className="h-4 w-4 text-gray-500" />
                  Show chat button
                </label>
                <Switch
                  id="support-chat-toggle"
                  checked={chatLauncherMode !== "hidden"}
                  onCheckedChange={(checked) => setChatLauncherMode(checked ? "expanded" : "hidden")}
                />
              </div>
              <DropdownMenuItem
                onClick={() => openSupportChat()}
                className="cursor-pointer py-1.5 px-2.5 text-xs gap-2"
              >
                <LifeBuoy className="h-4 w-4 text-gray-500" />
                Contact support
              </DropdownMenuItem>
            </>
          )}
        </DropdownMenuGroup>

        <DropdownMenuSeparator />

        <div className="p-1">
          <Button
            type="button"
            variant="default"
            onClick={handleSignOut}
            disabled={loading}
            className="w-full justify-center h-8 text-xs font-medium bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 focus-visible:ring-primary"
          >
            <LogOut className="h-3.5 w-3.5 mr-1.5" />
            {loading ? "Logging out..." : "Log out"}
          </Button>
        </div>
      </DropdownMenuContent>
    </DropdownMenu>
  );

  return (
    <>
      {variant === "topbar" ? (
        dropdownMenu
      ) : (
        <SidebarMenu>
          <SidebarMenuItem>{dropdownMenu}</SidebarMenuItem>
        </SidebarMenu>
      )}

      {/* Slide-out Notification Panel (opens when clicking Notifications in profile menu) */}
      <Sheet open={notifOpen} onOpenChange={setNotifOpen}>
        <SheetContent side="right" className="w-[400px] p-0 sm:max-w-[400px]">
          <NotificationPanel
            notifications={notifications}
            unreadCount={unreadCount}
            unreadByCategory={unreadByCategory}
            onMarkAsRead={markAsRead}
            onMarkAllAsRead={markAllAsRead}
            onArchive={archiveNotification}
            onClose={() => setNotifOpen(false)}
            workspaceId={currentWorkspaceId}
          />
        </SheetContent>
      </Sheet>

      <CreateProvisionedWorkspaceDialog
        open={createWorkspaceOpen}
        onOpenChange={setCreateWorkspaceOpen}
      />
    </>
  );
}
