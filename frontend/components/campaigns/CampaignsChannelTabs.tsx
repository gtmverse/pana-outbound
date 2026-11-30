import { useRouter } from "next/router";
import { Linkedin, Mail, Layers } from "lucide-react";
import { SettingsPillTabs } from "@/components/settings/settings-entity-ui";
import { workspacePath } from "@/lib/workspacePath";

const CHANNEL_TABS = [
  { id: "email", label: "Email", icon: Mail },
  { id: "linkedin", label: "LinkedIn", icon: Linkedin },
] as const;

export type CampaignsChannel = (typeof CHANNEL_TABS)[number]["id"];

type CampaignsChannelTabsProps = {
  workspaceId: string;
  activeChannel: CampaignsChannel;
};

/** Top-level Email vs LinkedIn vs Combined switcher for the GTM campaigns hub. */
export function CampaignsChannelTabs({
  workspaceId,
  activeChannel,
}: CampaignsChannelTabsProps) {
  const router = useRouter();

  return (
    <SettingsPillTabs
      tabs={[...CHANNEL_TABS]}
      activeId={activeChannel}
      onChange={(id) => {
        if (id === activeChannel) return;
        const targetTab =
          id === "email"
            ? "sequences"
            : id === "combined"
            ? "combined"
            : "linkedin";
        router.push(
          workspacePath(workspaceId, `/email-campaigns?tab=${targetTab}`),
        );
      }}
    />
  );
}
