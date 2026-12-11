// @ts-nocheck
import type { ReactElement } from "react";
import { useEffect } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { workspacePath } from "@/lib/workspacePath";

/** /w/{workspaceId} → /w/{workspaceId}/home */
export default function WorkspaceIndexRedirect() {
  const router = useRouter();

  useEffect(() => {
    if (!router.isReady) return;
    const raw = router.query.workspaceId;
    const id = Array.isArray(raw) ? raw[0] : raw;
    if (!id || typeof id !== "string") return;
    router.replace(workspacePath(id, "/home"));
  }, [router, router.isReady, router.query.workspaceId]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center text-sm text-muted-foreground">
      Loading…
    </div>
  );
}

WorkspaceIndexRedirect.getLayout = function getLayout(page: ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};
