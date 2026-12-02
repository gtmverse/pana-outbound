// @ts-nocheck
import { useEffect } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import MainLayout from "@/components/main-layout";
import { InlineLoader } from "@/components/ui/loader";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";

/** Legacy one-time send builder — unshipped. Bookmarks land on the campaigns hub. */
function LegacyBroadcastRedirect() {
  const router = useRouter();
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userProfile?.active_workspace?.id;

  useEffect(() => {
    if (!workspaceId) return;
    router.replace(workspacePath(workspaceId, "/email-campaigns"));
  }, [workspaceId, router]);

  return <InlineLoader />;
}

export default function LegacyBroadcastPage() {
  return (
    <MainLayout>
      <LegacyBroadcastRedirect />
    </MainLayout>
  );
}

LegacyBroadcastPage.getLayout = function getLayout(page) {
  return page;
};
