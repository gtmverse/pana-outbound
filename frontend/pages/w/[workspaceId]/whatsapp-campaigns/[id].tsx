import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Play,
  Pause,
  ArrowRight,
  Settings2,
  Workflow,
  Users,
  BarChart3,
  MessageCircle,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  Zap,
  Sparkles,
  MapPin,
  Clock,
  Rocket,
} from "lucide-react";
import { FaWhatsapp } from "react-icons/fa6";
import type { LucideIcon } from "lucide-react";
import { CampaignStepNav } from "@/components/campaigns/CampaignStepNav";
import { CampaignLaunchView, whatsappLaunchSource } from "@/components/campaigns/CampaignLaunchView";

import MainLayout from "@/components/main-layout";
import { InlineLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { useWorkspaceAdminSettingsAccess } from "@/lib/permissions";
import { useHeader } from "@/lib/HeaderContext";
import { WhatsAppStatusBadge } from "@/components/whatsapp-campaigns/WhatsAppStatusBadge";
import { WhatsAppSequenceEntryPanel } from "@/components/whatsapp-campaigns/WhatsAppSequenceEntryPanel";
import { WhatsAppSequenceBuilder } from "@/components/whatsapp-campaigns/WhatsAppSequenceBuilder";
import { WhatsAppAnalyticsPanel } from "@/components/whatsapp-campaigns/WhatsAppAnalyticsPanel";
import { useEmailCampaignsGate } from "@/lib/useEmailCampaignsGate";
import { cn } from "@/lib/utils";

import {
  BuilderTabId,
  nextTabAfter,
  tabOrderFor,
} from "@/lib/whatsappBuilderTabs";

type PageTabId = BuilderTabId | "launch";

const STEP_LABELS: Record<PageTabId, { label: string; icon: LucideIcon }> = {
  config: { label: "Campaign config", icon: Settings2 },
  sequence: { label: "Sequence", icon: Workflow },
  audience: { label: "Leads", icon: Users },
  launch: { label: "Launch", icon: Rocket },
  analytics: { label: "Performance", icon: BarChart3 },
};

/**
 * lemlist-style step bar. Keeps the order from tabOrderFor (
 * campaigns pick leads before the sequence), adds Launch before Performance,
 * and moves the config to the side.
 */
function WhatsAppDetailTabs({
  activeTab,
  onChange,
  lockedTabs,
  triggerType,
}: {
  activeTab: PageTabId;
  onChange: (tab: PageTabId) => void;
  /** Tabs that cannot be opened yet, mapped to the reason why. */
  lockedTabs?: Partial<Record<BuilderTabId, string>>;
  triggerType?: string;
}) {
  const flow = tabOrderFor(triggerType).filter((id) => id !== "config" && id !== "analytics");
  const step = (id: PageTabId) => ({ id, ...STEP_LABELS[id], lockedReason: lockedTabs?.[id as BuilderTabId] });
  return (
    <div className="sticky top-0 z-30 shrink-0">
      <CampaignStepNav
        steps={[...flow, "launch", "analytics"].map((id) => step(id as PageTabId))}
        extras={[step("config")]}
        active={activeTab}
        onChange={(id) => onChange(id as PageTabId)}
      />
    </div>
  );
}

function WhatsAppCampaignBuilderContent() {
  const router = useRouter();
  const { id: campaignId } = router.query;
  const { setTitle, setSubtitle, setActions, clearHeader } = useHeader();
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userProfile?.active_workspace?.id;
  const campaignsEnabled = useEmailCampaignsGate(workspaceId);
  const { canManage } = useWorkspaceAdminSettingsAccess(userProfile, workspaceId);

  const [builderTab, setBuilderTab] = useState<PageTabId>("config");
  const [statusBusy, setStatusBusy] = useState(false);

  const { data: campaign, mutate, isLoading } = useSWR(
    campaignsEnabled && workspaceId && campaignId
      ? `whatsapp-campaign-${workspaceId}-${campaignId}`
      : null,
    () => apiClient.getWhatsAppCampaign(workspaceId, campaignId),
  );

  const saveCampaign = useCallback(
    async (patch: any) => {
      try {
        const updated = await apiClient.updateWhatsAppCampaign(
          workspaceId,
          campaignId,
          patch,
        );
        mutate(
          (current: any) => ({
            ...(current || {}),
            ...updated,
          }),
          false,
        );
        return updated;
      } catch (err: any) {
        toast.error(err?.message || "Failed to save");
      }
    },
    [workspaceId, campaignId, mutate],
  );

  const toggleStatus = useCallback(async () => {
    if (!campaign) return;

    // Empty sequence guard
    if (campaign.status !== "active" && (!campaign.steps || campaign.steps.length === 0)) {
      toast.error("Please add at least one sequence step before activating.");
      return;
    }

    setStatusBusy(true);
    try {
      if (campaign.status === "active") {
        await apiClient.updateWhatsAppCampaign(workspaceId, campaignId, { status: "paused" });
        toast.success("Campaign paused.");
      } else {
        await apiClient.updateWhatsAppCampaign(workspaceId, campaignId, { status: "active" });
        toast.success("Campaign activated.");
      }
      mutate();
    } catch (err: any) {
      toast.error(err?.message || "Failed to update status");
    } finally {
      setStatusBusy(false);
    }
  }, [campaign, workspaceId, campaignId, mutate]);

  useEffect(() => {
    if (isLoading || !campaign) {
      setTitle("Loading...");
      setSubtitle(null);
      setActions(null);
      return;
    }

    setTitle(campaign.name || "WhatsApp Campaign");
    const tabLabel = STEP_LABELS[builderTab]?.label;
    setSubtitle(
      <div className="flex items-center gap-2.5">
        <span className="text-sm font-medium uppercase tracking-wider text-muted-foreground">
          {tabLabel}
        </span>
        <WhatsAppStatusBadge status={campaign.status} size="sm" />
      </div>,
    );

    if (canManage && campaign.status !== "archived") {
      const isActive = campaign.status === "active";
      const hasNoSteps = !campaign.steps || campaign.steps.length === 0;
      const unnamedStep = campaign.steps?.find((s: any) => !String(s.template_name || "").trim());
      const hasUnapprovedSteps = Boolean(unnamedStep);

      let disabledReason: string | undefined = undefined;
      if (!isActive) {
        if (hasNoSteps) disabledReason = "Please add at least one sequence step before activating";
        else if (hasUnapprovedSteps) disabledReason = "Every step needs an approved template name before activating";
      }

      setActions(
        <Button
          type="button"
          size="sm"
          variant={isActive ? "outline" : "default"}
          className={cn(
            "gap-1.5 rounded-xl px-4 text-xs font-semibold shadow-xs transition-all",
            isActive
              ? "border-amber-200 bg-amber-50 text-amber-700 hover:bg-amber-100 dark:bg-amber-950/40 dark:text-amber-400 dark:border-amber-900"
              : "border-transparent bg-emerald-500 text-white hover:bg-emerald-600 shadow-sm",
          )}
          onClick={toggleStatus}
          disabled={statusBusy || (!isActive && (hasNoSteps || hasUnapprovedSteps))}
          title={disabledReason}
        >
          {isActive ? (
            <>
              <Pause className="h-3.5 w-3.5" /> Pause Campaign
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" /> Launch Campaign
            </>
          )}
        </Button>,
      );
    } else {
      setActions(null);
    }
  }, [isLoading, campaign, builderTab, canManage, statusBusy, setTitle, setSubtitle, setActions, toggleStatus]);

  useEffect(() => {
    return () => clearHeader();
  }, [clearHeader]);

  if (!workspaceId || isLoading || !campaign) {
    return <InlineLoader />;
  }

  const hasSequence = Array.isArray(campaign.steps) && campaign.steps.length > 0;
  const lockedTabs =
    hasSequence
      ? undefined
      : { audience: "Build the sequence first — there is nothing to send yet" };

  const nextAfter = (tab: BuilderTabId) =>
    nextTabAfter(tab, campaign.trigger_type);
  const labelFor = (tab: BuilderTabId | null) =>
    tab ? `Continue to ${STEP_LABELS[tab]?.label ?? tab}` : "";

  return (
    <div className="flex h-full min-h-0 flex-col bg-white dark:bg-background">
      <WhatsAppDetailTabs
        activeTab={builderTab}
        onChange={setBuilderTab}
        lockedTabs={lockedTabs}
        triggerType={campaign.trigger_type}
      />

      <div className="flex min-h-0 min-w-0 flex-1 flex-col overflow-auto bg-white dark:bg-background">
        <div className="min-h-0 flex-1 p-4 sm:p-6 bg-white dark:bg-background">
          {builderTab === "config" ? (
            <div className="mx-auto max-w-4xl space-y-6">
              {/* Premium WhatsApp Banner */}
              {/* <div className="relative overflow-hidden rounded-2xl border border-emerald-500/20 bg-gradient-to-r from-emerald-500/10 via-emerald-500/5 to-transparent p-5 sm:p-6 shadow-xs">
                <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
                  <div className="flex items-start gap-3.5">
                    <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#25D366] text-white shadow-md shadow-[#25D366]/25">
                      <FaWhatsapp className="h-6 w-6 text-white" />
                    </div>
                    <div>
                      <div className="flex items-center gap-2">
                        <h2 className="text-base font-bold text-foreground">WhatsApp Campaign Automation</h2>
                        <span className="inline-flex items-center rounded-md bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                          Meta Official
                        </span>
                      </div>
                      <p className="text-xs text-muted-foreground mt-0.5 max-w-xl">
                        Send automated confirmations, RSVP invitations, timely event reminders, and post-event messages.
                      </p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2 shrink-0">
                    <WhatsAppStatusBadge status={campaign.status} size="md" />
                  </div>
                </div>
              </div> */}

              {/* Card 1: Campaign Details */}
              <div className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-2.5 pb-2 border-b border-border/60">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-orange-500/10 text-orange-600 dark:text-orange-400">
                    <Sparkles className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-sm font-bold text-foreground">Campaign Details</h2>
                    <p className="text-xs text-muted-foreground">
                      Name this WhatsApp campaign to organize your outreach workflow.
                    </p>
                  </div>
                </div>

                <div className="space-y-2 max-w-lg pt-1">
                  <Label htmlFor="campaign-name" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Campaign Name
                  </Label>
                  <Input
                    id="campaign-name"
                    value={campaign.name || ""}
                    disabled={!canManage}
                    placeholder="e.g. Q3 follow-up on WhatsApp"
                    className="h-10 rounded-xl"
                    onChange={(e) =>
                      mutate({ ...campaign, name: e.target.value }, false)
                    }
                    onBlur={() => saveCampaign({ name: campaign.name })}
                  />
                </div>
              </div>

              {/* Bottom Continue Action */}
              <div className="flex justify-end pt-2">
                <Button
                  type="button"
                  size="default"
                  className="rounded-xl bg-orange-500 hover:bg-orange-600 text-white px-6 font-semibold gap-2 shadow-sm transition-all"
                  onClick={() => {
                    const next = nextAfter("config");
                    if (next) setBuilderTab(next);
                  }}
                >
                  <span>{labelFor(nextAfter("config"))}</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ) : builderTab === "sequence" ? (
            <div className="space-y-6">
              <WhatsAppSequenceBuilder
                campaign={campaign}
                workspaceId={workspaceId}
                canManage={canManage}
                onOpenAudience={() => setBuilderTab("audience")}
              />
              <div className="flex justify-end pt-2">
                <Button
                  type="button"
                  size="default"
                  className="rounded-xl bg-orange-500 hover:bg-orange-600 text-white px-6 font-semibold gap-2 shadow-sm transition-all"
                  disabled={!hasSequence}
                  title={
                    hasSequence
                      ? undefined
                      : "Build the sequence first — there is nothing to send yet"
                  }
                  onClick={() => {
                    const next = nextAfter("sequence");
                    if (next) setBuilderTab(next);
                  }}
                >
                  <span>{labelFor(nextAfter("sequence"))}</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ) : builderTab === "audience" ? (
            <div className="mx-auto max-w-5xl space-y-6">
              <WhatsAppSequenceEntryPanel
                campaign={campaign}
                workspaceId={workspaceId}
                userId={userProfile?.id}
                canManage={canManage}
                onSaveCampaign={async (patch) => {
                  mutate({ ...campaign, ...patch }, false);
                  await saveCampaign(patch);
                }}
              />
              <div className="flex justify-end pt-2">
                <Button
                  type="button"
                  size="default"
                  className="rounded-xl bg-orange-500 hover:bg-orange-600 text-white px-6 font-semibold gap-2 shadow-sm transition-all"
                  onClick={() => {
                    const next = nextAfter("audience");
                    if (next) setBuilderTab(next);
                  }}
                >
                  <span>{labelFor(nextAfter("audience"))}</span>
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </div>
            </div>
          ) : builderTab === "launch" ? (
            <CampaignLaunchView
              steps={(campaign.steps || []).map((st) => ({
                step_order: st.step_order,
                action_type: "whatsapp",
                title: st.template_name || "Untitled template",
                message_text: st.template_name
                  ? `Template ${st.template_name} (${st.language_code || "en"})`
                  : "",
              }))}
              source={whatsappLaunchSource(workspaceId, campaignId)}
            />
          ) : builderTab === "analytics" ? (
            <div className="mx-auto max-w-5xl space-y-6">
              <WhatsAppAnalyticsPanel
                campaign={campaign}
                workspaceId={workspaceId}
              />
            </div>
          ) : null}
        </div>
      </div>
    </div>
  );
}

export default function WhatsAppCampaignBuilderPage() {
  return (
    <MainLayout>
      <WhatsAppCampaignBuilderContent />
    </MainLayout>
  );
}

WhatsAppCampaignBuilderPage.getLayout = function getLayout(page: any) {
  return page;
};
