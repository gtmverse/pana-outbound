"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { applyWorkspaceAccentToDocument } from "@/lib/workspaceTheme";
import { isPublicPath } from "@/lib/publicPaths";

/**
 * Applies `active_workspace.accent_color` to document CSS variables (`--primary`, etc.)
 * for any route — including Settings, which does not use MainLayout.
 */
export function WorkspaceAccentProvider({ children }: { children: ReactNode }) {
  const router = useRouter();
  const { status, data: session } = useSession();
  const onPublicRoute = isPublicPath(router.pathname);
  const shouldLoadProfile =
    status === "authenticated" &&
    !session?.error &&
    !onPublicRoute;

  const { data: userData } = useSWR(
    shouldLoadProfile ? "user-profile" : null,
    () => apiClient.getMe(),
  );
  const accent = userData?.active_workspace?.accent_color ?? undefined;

  useEffect(() => {
    applyWorkspaceAccentToDocument(accent);
  }, [accent]);

  return <>{children}</>;
}
