// @ts-nocheck
import { useEffect } from "react";
import { useRouter } from "next/router";
import { workspacePath } from "@/lib/workspacePath";

/** Legacy route — redirects to /demo-bookings?segment=reports */
export default function DemoBookingsOverviewRedirect() {
  const router = useRouter();
  const rawRouteWs = router.query.workspaceId;
  const workspaceId =
    typeof rawRouteWs === "string"
      ? rawRouteWs
      : Array.isArray(rawRouteWs)
        ? rawRouteWs[0]
        : undefined;

  useEffect(() => {
    if (!workspaceId || !router.isReady) return;
    const qs = new URLSearchParams(
      router.query as Record<string, string>,
    );
    qs.set("segment", "reports");
    const base = workspacePath(workspaceId, "/demo-bookings");
    void router.replace(`${base}?${qs.toString()}`);
  }, [workspaceId, router.isReady, router.query, router]);

  return null;
}
