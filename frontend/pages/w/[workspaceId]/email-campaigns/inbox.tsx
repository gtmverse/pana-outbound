// @ts-nocheck
import { useEffect } from "react";
import useSWR from "swr";
import MainLayout from "@/components/main-layout";
import { CampaignRepliesInbox } from "@/components/email-campaigns/CampaignRepliesInbox";
import { InlineLoader } from "@/components/ui/loader";
import { apiClient } from "@/lib/apiClient";
import { useHeader } from "@/lib/HeaderContext";

function CampaignInboxContent() {
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userProfile?.active_workspace?.id;
  const { setTitle, setSubtitle, clearHeader } = useHeader();

  // Not behind NEXT_PUBLIC_EMAIL_CAMPAIGNS_ENABLED: this is the outbound team's
  // full inbox (Replies -> "Open full inbox", reply notifications), not part of
  // the unfinished email campaigns module the flag hides.
  useEffect(() => {
    setTitle("Inbox");
    setSubtitle(null);
    return () => clearHeader();
  }, [setTitle, setSubtitle, clearHeader]);

  if (!workspaceId) {
    return (
      <div className="flex flex-1 items-center justify-center">
        <InlineLoader />
      </div>
    );
  }

  return <CampaignRepliesInbox workspaceId={workspaceId} />;
}

export default function CampaignInboxPage() {
  return (
    <MainLayout>
      <CampaignInboxContent />
    </MainLayout>
  );
}

CampaignInboxPage.getLayout = function getLayout(page) {
  return page;
};
