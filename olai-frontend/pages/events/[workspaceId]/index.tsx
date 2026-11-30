// @ts-nocheck
import type { ReactElement } from "react";
import { useEffect } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import MainLayout from "@/components/main-layout";
import apiClient from "@/lib/apiClient";
import { getPlanSegmentFromMe, homeSuffixForPlanSegment } from "@/lib/authConfig";
import { workspacePath } from "@/lib/workspacePath";

/** /events/{workspaceId} → individual /home or team /dashboard */
export default function WorkspaceIndexRedirect() {
  const router = useRouter();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());

  useEffect(() => {
    if (!router.isReady) return;
    const raw = router.query.workspaceId;
    const id = Array.isArray(raw) ? raw[0] : raw;
    if (!id || typeof id !== "string" || !userData) return;
    const home = homeSuffixForPlanSegment(getPlanSegmentFromMe(userData));
    router.replace(workspacePath(id, home));
  }, [router, router.isReady, router.query.workspaceId, userData]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">
      Loading…
    </div>
  );
}

WorkspaceIndexRedirect.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};
