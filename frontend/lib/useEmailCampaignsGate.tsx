import { useEffect } from "react";
import { useRouter } from "next/router";
import { isEmailCampaignsUiEnabled } from "@/lib/emailCampaignsFeature";
import { workspacePath } from "@/lib/workspacePath";
import { PageLoader } from "@/components/ui/loader";

/**
 * Redirects to Integrations when email campaigns UI is disabled.
 * Returns true when the page should render (feature enabled).
 */
export function useEmailCampaignsGate(workspaceId?: string | null): boolean {
  const router = useRouter();
  const enabled = isEmailCampaignsUiEnabled();

  useEffect(() => {
    if (enabled || !router.isReady) return;
    const target = workspaceId
      ? workspacePath(workspaceId, "/settings/integrations")
      : "/";
    router.replace(target);
  }, [enabled, router, router.isReady, workspaceId]);

  return enabled;
}

export function EmailCampaignsDisabledRedirect({
  workspaceId,
}: {
  workspaceId?: string | null;
}) {
  useEmailCampaignsGate(workspaceId);
  return (
    <div className="min-h-[40vh] flex items-center justify-center">
      <PageLoader />
    </div>
  );
}
