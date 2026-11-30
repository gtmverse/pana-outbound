// @ts-nocheck
import { useEffect } from "react";
import useSWR from "swr";
import MainLayout from "@/components/main-layout";
import { CampaignRepliesInbox } from "@/components/email-campaigns/CampaignRepliesInbox";
import { InlineLoader } from "@/components/ui/loader";
import { apiClient } from "@/lib/apiClient";
import { useHeader } from "@/lib/HeaderContext";
import {
  EmailCampaignsDisabledRedirect,
  useEmailCampaignsGate,
} from "@/lib/useEmailCampaignsGate";

function CampaignInboxContent() {
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userProfile?.active_workspace?.id;
  const campaignsEnabled = useEmailCampaignsGate(workspaceId);
  const { setTitle, setSubtitle, clearHeader } = useHeader();

  useEffect(() => {
    if (!campaignsEnabled) return;
    setTitle("Inbox");
    setSubtitle(null);
    return () => clearHeader();
  }, [campaignsEnabled, setTitle, setSubtitle, clearHeader]);

  if (!campaignsEnabled) {
    return <EmailCampaignsDisabledRedirect workspaceId={workspaceId} />;
  }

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
