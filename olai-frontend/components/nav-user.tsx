// @ts-nocheck
"use client";

import {
  BadgeCheck,
  Bell,
  Building2,
  Check,
  ChevronsUpDown,
  LogOut,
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
import { useSession, signOut } from "next-auth/react";
import { useRouter } from "next/router";
import { useMemo, useState } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import apiClient from "../lib/apiClient";
import { clearLastWorkspaceId, setLastWorkspaceId } from "@/lib/lastWorkspace";
import { cn } from "@/lib/utils";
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
};

function workspaceIdFromQuery(
  query: Record<string, string | string[] | undefined> | undefined,
): string | null {
  const raw = query?.workspaceId;
  if (raw == null) return null;
  const id = Array.isArray(raw) ? raw[0] : raw;
  return id ? String(id) : null;
}

export function NavUser({ user }: NavUserProps) {
  const { isMobile } = useSidebar();
  const router = useRouter();
  const [loading, setLoading] = useState(false);
  const [createWorkspaceOpen, setCreateWorkspaceOpen] = useState(false);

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

  const workspaceSwitchBase = useMemo(() => {
    const as = router.asPath || "";
    return {
      suffix: workspaceSuffixFromAsPath(as),
      query: queryStringFromAsPath(as),
    };
  }, [router.asPath]);

  const displayName = String(
    [user?.first_name, user?.last_name].filter(Boolean).join(" ").trim() ||
      user?.name ||
      user?.email ||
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

  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <SidebarMenuButton
              size="lg"
              className="data-[state=open]:bg-sidebar-accent data-[state=open]:text-sidebar-accent-foreground"
            >
              <UserAvatar
                name={displayName || user?.email}
                toneSeed={`${displayName ?? ""}|${user?.email ?? ""}`}
                src={user?.avatar}
                size="md"
                rounded="lg"
              />
              <div className="grid flex-1 text-left text-sm leading-tight">
                <span className="truncate font-semibold">{displayName}</span>
                <span className="truncate text-xs">{user?.email}</span>
              </div>
              <ChevronsUpDown className="ml-auto size-4" />
            </SidebarMenuButton>
          </DropdownMenuTrigger>
          <DropdownMenuContent
            className="w-[--radix-dropdown-menu-trigger-width] min-w-56 rounded-lg"
            side={isMobile ? "bottom" : "right"}
            align="end"
            sideOffset={4}
          >
            <DropdownMenuLabel className="p-0 font-normal">
              <div
                className="flex items-center gap-2 px-1 py-1.5 text-left text-sm cursor-pointer"
                onClick={() => handleNavigation("/settings/profile")}
              >
                <UserAvatar
                  name={displayName || user?.email}
                  toneSeed={`${displayName ?? ""}|${user?.email ?? ""}`}
                  src={user?.avatar}
                  size="md"
                  rounded="lg"
                />
                <div className="grid flex-1 text-left text-sm leading-tight">
                  <span className="truncate font-semibold">{displayName}</span>
                  <span className="truncate text-xs">{user?.email}</span>
                </div>
              </div>
            </DropdownMenuLabel>
            <DropdownMenuSeparator />
            {workspaceOptions.length > 0 && (
              <>
                <DropdownMenuLabel className="text-xs text-muted-foreground">
                  Workspaces
                </DropdownMenuLabel>
                <DropdownMenuGroup>
                  {workspaceOptions.map(
                    (ws: { id: string; name: string }) => {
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
                            className={cn(
                              "cursor-default opacity-100",
                              "bg-accent text-accent-foreground font-medium",
                            )}
                          >
                            <span className="flex-1 truncate">{ws.name}</span>
                            <Check className="ml-auto size-4 shrink-0 text-primary" />
                          </DropdownMenuItem>
                        );
                      }

                      return (
                        <DropdownMenuItem
                          key={ws.id}
                          className="flex w-full cursor-pointer items-center gap-2"
                          onClick={() => {
                            setLastWorkspaceId(String(ws.id));
                            window.location.assign(href);
                          }}
                        >
                          <span className="flex-1 truncate">{ws.name}</span>
                        </DropdownMenuItem>
                      );
                    },
                  )}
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
                      className="cursor-pointer"
                    >
                      <Building2 />
                      Create workspace
                    </DropdownMenuItem>
                  )}
                  <DropdownMenuItem
                    onClick={() => router.push("/platform/event-directory")}
                    className="cursor-pointer"
                  >
                    <Shield />
                    Platform admin
                  </DropdownMenuItem>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuGroup>
              <DropdownMenuItem
                onClick={() => handleNavigation("/settings/plans")}
                className="cursor-pointer"
              >
                <Sparkles />
                Plans & pricing
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuItem
                onClick={() => handleNavigation("/settings/general")}
                className="cursor-pointer"
              >
                <BadgeCheck />
                Account
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() => handleNavigation("/notifications")}
                className="cursor-pointer"
              >
                <Bell />
                Notifications
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuItem asChild>
              <Button
                type="button"
                variant="default"
                onClick={handleSignOut}
                disabled={loading}
                className="w-full justify-center bg-primary text-primary-foreground shadow-sm hover:bg-primary/90 focus-visible:ring-primary"
              >
                <LogOut />
                {loading ? "Logging out..." : "Log out"}
              </Button>
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>
        <CreateProvisionedWorkspaceDialog
          open={createWorkspaceOpen}
          onOpenChange={setCreateWorkspaceOpen}
        />
      </SidebarMenuItem>
    </SidebarMenu>
  );
}
