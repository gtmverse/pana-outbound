import { useEffect } from "react";
import { useRouter } from "next/router";
import { workspacePath } from "@/lib/workspacePath";

/** Sends direct visits to hidden ICP-profile pages back to the ICP settings page. */
export function IcpProfilesDisabledRedirect() {
  const router = useRouter();
  const workspaceId = router.query.workspaceId;
  useEffect(() => {
    if (typeof workspaceId === "string") {
      router.replace(workspacePath(workspaceId, "/settings/icp"));
    }
  }, [router, workspaceId]);
  return null;
}
