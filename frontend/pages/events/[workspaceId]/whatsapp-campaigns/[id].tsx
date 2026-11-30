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
import { listEvents } from "@/lib/eventsService";
import { formIdFromEvent } from "@/lib/eventRegistrationForm";
import { workspacePath } from "@/lib/workspacePath";
import { useWorkspaceAdminSettingsAccess } from "@/lib/permissions";
import { useHeader } from "@/lib/HeaderContext";
import { WhatsAppStatusBadge } from "@/components/whatsapp-campaigns/WhatsAppStatusBadge";
import { WhatsAppSequenceEntryPanel } from "@/components/whatsapp-campaigns/WhatsAppSequenceEntryPanel";
import {
  UNAPPROVED_TEMPLATE_TYPES,
  WhatsAppSequenceBuilder,
  WHATSAPP_TEMPLATES,
} from "@/components/whatsapp-campaigns/WhatsAppSequenceBuilder";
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
 * lemlist-style step bar. Keeps the per-trigger order from tabOrderFor (RSVP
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

  const { data: eventsResponse } = useSWR(
    workspaceId ? `workspace-events-${workspaceId}` : null,
    () => listEvents(workspaceId, { limit: 1000 }),
  );
  const eventsList = eventsResponse?.results || [];

  // Same SWR key as the forms settings page so the two share one cache entry.
  const { data: formsResponse } = useSWR(
    workspaceId ? ["forms", workspaceId] : null,
    () => apiClient.getForms(workspaceId),
  );
  const formsList = Array.isArray(formsResponse)
    ? formsResponse
    : formsResponse?.results || [];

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
      const unapprovedStep = campaign.steps?.find((s: any) =>
        UNAPPROVED_TEMPLATE_TYPES.includes(s.template_type),
      );
      const hasUnapprovedSteps = Boolean(unapprovedStep);

      let disabledReason: string | undefined = undefined;
      if (!isActive) {
        if (hasNoSteps) disabledReason = "Please add at least one sequence step before activating";
        else if (hasUnapprovedSteps) disabledReason = `Campaign cannot be activated because the "${unapprovedStep.template_type}" template is pending Meta approval`;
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

  const selectedEvent = campaign.event
    ? eventsList.find((evt: any) => String(evt.id) === String(campaign.event))
    : undefined;

  const landingFormId = selectedEvent ? formIdFromEvent(selectedEvent) : null;
  const eventForms = formsList.filter(
    (f: any) =>
      f.status === "published" &&
      (String(f.id) === String(landingFormId) ||
        String(f.settings?.default_event_id || "") === String(campaign.event)),
  );

  const formsKnown = Boolean(selectedEvent && formsResponse);
  const selectedEventHasForm = !formsKnown || eventForms.length > 0;

  const formWithPhone = eventForms.find((f: any) =>
    Object.values(f.lead_mapping || {}).some(
      (target) => target === "phone" || target === "whatsapp_phone",
    ),
  );
  const eventFormTakesPhone = !formsKnown || Boolean(formWithPhone);
  const phonelessForm = eventFormTakesPhone ? null : eventForms[0];

  const hasSequence = Array.isArray(campaign.steps) && campaign.steps.length > 0;
  const isRsvp = campaign.trigger_type === "rsvp_accepted";
  const lockedTabs =
    hasSequence || isRsvp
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
                    placeholder="e.g. Annual Summit 2026 WhatsApp Reminders"
                    className="h-10 rounded-xl"
                    onChange={(e) =>
                      mutate({ ...campaign, name: e.target.value }, false)
                    }
                    onBlur={() => saveCampaign({ name: campaign.name })}
                  />
                </div>
              </div>

              {/* Card 2: Event Association */}
              <div className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-2.5 pb-2 border-b border-border/60">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400">
                    <Calendar className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">
                      Event Association <span className="text-red-500">*</span>
                    </h3>
                    <p className="text-xs text-muted-foreground">
                      Select the event whose registrants and RSVP contacts receive these messages.
                    </p>
                  </div>
                </div>

                <div className="space-y-3 max-w-lg pt-1">
                  <Label htmlFor="event-selector" className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">
                    Target Event
                  </Label>
                  <Select
                    value={campaign.event || ""}
                    onValueChange={(v) => saveCampaign({ event: v })}
                    disabled={!canManage}
                  >
                    <SelectTrigger id="event-selector" className="h-10 rounded-xl">
                      <SelectValue placeholder="Select an event..." />
                    </SelectTrigger>
                    <SelectContent>
                      {eventsList.map((evt: any) => (
                        <SelectItem key={evt.id} value={evt.id}>
                          {evt.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {!campaign.event && (
                    <p className="text-xs text-red-500 font-medium">
                      An event is required to activate this campaign.
                    </p>
                  )}
                </div>

                {/* Selected Event Details Chip */}
                {selectedEvent && (
                  <div className="flex flex-wrap items-center gap-4 rounded-xl bg-muted/40 border border-border/60 p-3 text-xs text-muted-foreground">
                    <div className="flex items-center gap-1.5 font-medium text-foreground">
                      <Calendar className="h-3.5 w-3.5 text-primary" />
                      <span>{selectedEvent.name}</span>
                    </div>
                    {selectedEvent.start_datetime && (
                      <div className="flex items-center gap-1.5">
                        <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                        <span>{new Date(selectedEvent.start_datetime).toLocaleDateString(undefined, { dateStyle: "medium" })}</span>
                      </div>
                    )}
                    {selectedEvent.location && (
                      <div className="flex items-center gap-1.5">
                        <MapPin className="h-3.5 w-3.5 text-muted-foreground" />
                        <span className="truncate max-w-[200px]">{selectedEvent.location}</span>
                      </div>
                    )}
                  </div>
                )}

                {/* Form status checks */}
                {!selectedEventHasForm && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 dark:bg-amber-950/30 dark:border-amber-900 p-4 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                        aria-hidden
                      />
                      <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                        This event has no published form associated with it. Create a
                        published form and set this event as its Default event to
                        run this WhatsApp campaign.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="border-amber-300 bg-white text-amber-900 hover:bg-amber-100 rounded-xl text-xs font-semibold"
                      asChild
                    >
                      <Link href={workspacePath(workspaceId, "/settings/forms")}>
                        Go to Form Builder
                      </Link>
                    </Button>
                  </div>
                )}

                {selectedEventHasForm && phonelessForm && (
                  <div className="rounded-xl border border-amber-200 bg-amber-50/80 dark:bg-amber-950/30 dark:border-amber-900 p-4 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <AlertTriangle
                        className="mt-0.5 h-4 w-4 shrink-0 text-amber-600 dark:text-amber-400"
                        aria-hidden
                      />
                      <p className="text-xs text-amber-900 dark:text-amber-200 leading-relaxed">
                        <strong>{phonelessForm.name}</strong> doesn&apos;t collect
                        a phone number, so nobody who registers can be messaged on
                        WhatsApp. Add a phone field and map it to{" "}
                        <strong>Phone</strong>.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="border-amber-300 bg-white text-amber-900 hover:bg-amber-100 rounded-xl text-xs font-semibold"
                      asChild
                    >
                      <Link
                        href={workspacePath(
                          workspaceId,
                          `/settings/forms/${phonelessForm.id}`,
                        )}
                      >
                        Add a phone field
                      </Link>
                    </Button>
                  </div>
                )}

                {selectedEvent && selectedEventHasForm && !phonelessForm && (
                  <div className="flex items-center gap-2 rounded-xl bg-emerald-50/70 border border-emerald-200 px-3.5 py-2.5 text-xs text-emerald-800 dark:bg-emerald-950/30 dark:text-emerald-300 dark:border-emerald-900">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                    <span>Registration form is connected and collecting valid phone numbers for WhatsApp.</span>
                  </div>
                )}
              </div>

              {/* Card 3: Join Rules / Triggers */}
              <div className="rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-2.5 pb-2 border-b border-border/60">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-500/10 text-purple-600 dark:text-purple-400">
                    <Zap className="h-4 w-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-bold text-foreground">Join Rules & Trigger Flow</h3>
                    <p className="text-xs text-muted-foreground">
                      Choose how participants enter this sequence.
                    </p>
                  </div>
                </div>

                <div className="grid gap-3 sm:grid-cols-2 pt-1">
                  <div
                    onClick={() => canManage && saveCampaign({ trigger_type: "form_submitted" })}
                    className={cn(
                      "cursor-pointer rounded-xl border p-4 transition-all hover:border-emerald-500/60",
                      (campaign.trigger_type || "form_submitted") === "form_submitted"
                        ? "border-emerald-500 bg-emerald-500/5 ring-2 ring-emerald-500/20"
                        : "border-border bg-card/50",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-foreground">Registration Form</span>
                      <span className="rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-700 dark:text-emerald-400">
                        Automatic
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                      Attendees who submit the registration form join the sequence immediately upon activation.
                    </p>
                  </div>

                  <div
                    onClick={() => canManage && saveCampaign({ trigger_type: "rsvp_accepted" })}
                    className={cn(
                      "cursor-pointer rounded-xl border p-4 transition-all hover:border-emerald-500/60",
                      campaign.trigger_type === "rsvp_accepted"
                        ? "border-emerald-500 bg-emerald-500/5 ring-2 ring-emerald-500/20"
                        : "border-border bg-card/50",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-sm font-bold text-foreground">RSVP Accepted</span>
                      <span className="rounded-full bg-blue-500/15 px-2 py-0.5 text-[10px] font-semibold text-blue-700 dark:text-blue-400">
                        Manual & List
                      </span>
                    </div>
                    <p className="mt-1.5 text-xs text-muted-foreground leading-relaxed">
                      Invite selected contacts or audience lists. Contacts advance through reminders once they accept the RSVP.
                    </p>
                  </div>
                </div>
              </div>

              {/* Bottom Continue Action */}
              <div className="flex justify-end pt-2">
                <Button
                  type="button"
                  size="default"
                  className="rounded-xl bg-orange-500 hover:bg-orange-600 text-white px-6 font-semibold gap-2 shadow-sm transition-all"
                  disabled={!campaign.event}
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
                event={selectedEvent}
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
                title: WHATSAPP_TEMPLATES[st.template_type]?.label || st.template_type,
                message_text: WHATSAPP_TEMPLATES[st.template_type]?.body || "",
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
