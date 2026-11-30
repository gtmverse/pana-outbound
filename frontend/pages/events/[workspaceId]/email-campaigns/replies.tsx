// @ts-nocheck
import { useEffect } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import MainLayout from "@/components/main-layout";
import { InlineLoader } from "@/components/ui/loader";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";

/** Legacy /replies URL — redirects to /inbox. */
export default function CampaignRepliesRedirectPage() {
  const router = useRouter();
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId =
    (typeof router.query.workspaceId === "string"
      ? router.query.workspaceId
      : null) || userProfile?.active_workspace?.id;

  useEffect(() => {
    if (!workspaceId) return;
    router.replace(workspacePath(workspaceId, "/email-campaigns/inbox"));
  }, [workspaceId, router]);

  return (
    <MainLayout>
      <div className="flex flex-1 items-center justify-center">
        <InlineLoader />
      </div>
    </MainLayout>
  );
}

CampaignRepliesRedirectPage.getLayout = function getLayout(page) {
  return page;
};
