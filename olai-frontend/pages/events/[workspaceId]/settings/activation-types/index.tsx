import { useEffect } from "react";
import { useRouter } from "next/router";
import { SectionLoader } from "@/components/ui/loader";
import { workspacePath } from "@/lib/workspacePath";

/** Legacy path — redirects to Activity types. */
export default function ActivationTypesRedirect() {
  const router = useRouter();
  const workspaceId = router.query.workspaceId as string | undefined;

  useEffect(() => {
    if (!workspaceId) return;
    void router.replace(workspacePath(workspaceId, "/settings/activity-types"));
  }, [workspaceId, router]);

  return <SectionLoader label="Redirecting…" />;
}
