// @ts-nocheck
import { useEffect } from "react";
import { useRouter } from "next/router";
import { InlineLoader } from "@/components/ui/loader";

/**
 * Legacy route: `/events/[workspaceId]/team` → Settings → Teams.
 */
export default function TeamLegacyRedirect() {
  const router = useRouter();
  const { workspaceId } = router.query;

  useEffect(() => {
    if (!router.isReady || !workspaceId) return;
    router.replace(`/events/${workspaceId}/settings/team`);
  }, [router, workspaceId]);

  return (
    <div className="flex min-h-[40vh] items-center justify-center text-muted-foreground">
      <InlineLoader />
      <span className="ml-2">Redirecting…</span>
    </div>
  );
}

TeamLegacyRedirect.getLayout = function getLayout(page) {
  return page;
};
