"use client";

import { useEffect, type ReactNode } from "react";
import { useRouter } from "next/router";
import { useSession } from "next-auth/react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import {
  applyWorkspaceAccentToDocument,
  INDIVIDUAL_PLAN_PRIMARY_HEX,
  TEAM_PLAN_PRIMARY_HEX,
} from "@/lib/workspaceTheme";
import { isPublicPath } from "@/lib/publicPaths";

/**
 * Sets `--primary` for the signed-in workspace.
 * Individual plans use #E56339. Team plans use the workspace accent, or the team default.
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
  const accent =
    getPlanSegmentFromMe(userData) === "individual"
      ? INDIVIDUAL_PLAN_PRIMARY_HEX
      : userData?.active_workspace?.accent_color || TEAM_PLAN_PRIMARY_HEX;

  useEffect(() => {
    if (!shouldLoadProfile || !userData) {
      applyWorkspaceAccentToDocument(null);
      return;
    }
    applyWorkspaceAccentToDocument(accent);
  }, [accent, shouldLoadProfile, userData]);

  return <>{children}</>;
}
