import { BarChart3, GitBranch, Mail, Rocket, Users } from "lucide-react";

import { CampaignStepNav, type CampaignStep } from "@/components/campaigns/CampaignStepNav";

export type SequenceDetailTabId =
  | "mailboxes"
  | "audience"
  | "sequence"
  | "launch"
  | "analytics";

// Setup first (nothing sends without a mailbox), then the LinkedIn-style flow
const STEPS: (CampaignStep & { id: SequenceDetailTabId })[] = [
  { id: "mailboxes", label: "Mailboxes & schedule", icon: Mail },
  { id: "sequence", label: "Sequence", icon: GitBranch },
  { id: "audience", label: "Leads", icon: Users },
  { id: "launch", label: "Launch", icon: Rocket },
  { id: "analytics", label: "Performance", icon: BarChart3 },
];

interface SequenceDetailTabsProps {
  activeTab: SequenceDetailTabId;
  onChange: (tab: SequenceDetailTabId) => void;
}

export default function SequenceDetailTabs({
  activeTab,
  onChange,
}: SequenceDetailTabsProps) {
  return (
    <CampaignStepNav
      steps={STEPS}
      active={activeTab}
      onChange={(id) => onChange(id as SequenceDetailTabId)}
    />
  );
}

export function sequenceDetailTabLabel(tabId: SequenceDetailTabId): string {
  return STEPS.find((t) => t.id === tabId)?.label ?? "Mailboxes & schedule";
}
