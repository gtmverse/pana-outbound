import { useCallback, useEffect, useState } from "react";
import { useRouter } from "next/router";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Play, Pause } from "lucide-react";
import type { IconType } from "react-icons";
import {
  HiOutlineChartBar,
  HiOutlineCog6Tooth,
  HiOutlineExclamationTriangle,
  HiOutlineQueueList,
  HiOutlineUserGroup,
} from "react-icons/hi2";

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
import { WhatsAppSequenceEntryPanel } from "@/components/whatsapp-campaigns/WhatsAppSequenceEntryPanel";
import {
  UNAPPROVED_TEMPLATE_TYPES,
  WhatsAppSequenceBuilder,
} from "@/components/whatsapp-campaigns/WhatsAppSequenceBuilder";
import { WhatsAppAnalyticsPanel } from "@/components/whatsapp-campaigns/WhatsAppAnalyticsPanel";
import { useEmailCampaignsGate } from "@/lib/useEmailCampaignsGate";
import { cn } from "@/lib/utils";
import {
  RECORD_DETAIL_BG,
  RECORD_DETAIL_TAB_BAR,
  recordDetailBgClass,
  recordDetailTabContentClass,
  recordDetailTabButtonClass,
  recordDetailTabIconClass,
} from "@/lib/record-detail-ui";

import {
  BuilderTabId,
  nextTabAfter,
  tabOrderFor,
} from "@/lib/whatsappBuilderTabs";

const TABS: { id: BuilderTabId; label: string; icon: IconType }[] = [
  { id: "config", label: "Campaign config", icon: HiOutlineCog6Tooth },
  { id: "sequence", label: "Sequence", icon: HiOutlineQueueList },
  { id: "audience", label: "Audience", icon: HiOutlineUserGroup },
  { id: "analytics", label: "Analytics", icon: HiOutlineChartBar },
];

function tabsFor(triggerType?: string) {
  return tabOrderFor(triggerType).map((id) => TABS.find((t) => t.id === id)!);
}

function WhatsAppDetailTabs({
  activeTab,
  onChange,
  lockedTabs,
  tabs = TABS,
}: {
  activeTab: BuilderTabId;
  onChange: (tab: BuilderTabId) => void;
  /** Tabs that cannot be opened yet, mapped to the reason why. */
  lockedTabs?: Partial<Record<BuilderTabId, string>>;
  tabs?: typeof TABS;
}) {
  return (
    <div className={RECORD_DETAIL_TAB_BAR}>
      <div className="flex min-h-10 items-end gap-2">
        {tabs.map((tab) => {
          const Icon = tab.icon;
          const isActive = activeTab === tab.id;
          const lockedReason = lockedTabs?.[tab.id];

          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => onChange(tab.id)}
              disabled={Boolean(lockedReason)}
              title={lockedReason}
              className={cn(
                recordDetailTabButtonClass(isActive),
                lockedReason && "cursor-not-allowed opacity-50",
              )}
            >
              <Icon
                className={recordDetailTabIconClass(isActive)}
                aria-hidden
              />
              <span>{tab.label}</span>
            </button>
          );
        })}
      </div>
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

  const [builderTab, setBuilderTab] = useState<BuilderTabId>("config");
  const [statusBusy, setStatusBusy] = useState(false);

  const { data: eventsResponse } = useSWR(
    workspaceId ? `workspace-events-${workspaceId}` : null,
    () => listEvents(workspaceId, { limit: 1000 })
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
  const publishedFormIds = new Set(
    formsList
      .filter((f: any) => f.status === "published")
      .map((f: any) => String(f.id)),
  );

  const { data: campaign, mutate, isLoading } = useSWR(
    campaignsEnabled && workspaceId && campaignId
      ? `whatsapp-campaign-${workspaceId}-${campaignId}`
      : null,
    () => apiClient.getWhatsAppCampaign(workspaceId, campaignId),
  );

  const saveCampaign = useCallback(
    async (patch) => {
      try {
        const updated = await apiClient.updateWhatsAppCampaign(
          workspaceId,
          campaignId,
          patch,
        );
        mutate(
          (current) => ({
            ...(current || {}),
            ...updated,
          }),
          false,
        );
        return updated;
      } catch (err) {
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
    const tabLabel = TABS.find((t) => t.id === builderTab)?.label;
    setSubtitle(
      <span className="text-sm font-medium uppercase tracking-wider text-gray-500">
        {tabLabel}
      </span>,
    );

    if (canManage && campaign.status !== "archived") {
      const isActive = campaign.status === "active";
      const hasNoSteps = !campaign.steps || campaign.steps.length === 0;
      // Derived from the template map so an approval flip in one place unblocks
      // activation — this used to hard-code event_invitation, which kept every
      // RSVP campaign permanently un-activatable after Meta approved it.
      const unapprovedStep = campaign.steps?.find((s: any) =>
        UNAPPROVED_TEMPLATE_TYPES.includes(s.template_type),
      );
      const hasUnapprovedSteps = Boolean(unapprovedStep);

      let disabledReason = undefined;
      if (!isActive) {
        if (hasNoSteps) disabledReason = "Please add at least one sequence step before activating";
        else if (hasUnapprovedSteps) disabledReason = `Campaign cannot be activated because the "${unapprovedStep.template_type}" template is pending Meta approval`;
      }

      setActions(
        <Button
          type="button"
          variant={isActive ? "outline" : "default"}
          className={cn("gap-2", isActive && "border-gray-200")}
          onClick={toggleStatus}
          disabled={statusBusy || (!isActive && (hasNoSteps || hasUnapprovedSteps))}
          title={disabledReason}
        >
          {isActive ? (
            <>
              <Pause className="h-4 w-4" /> Pause
            </>
          ) : (
            <>
              <Play className="h-4 w-4" /> Activate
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
  // A submission only enrolls into this campaign when it carries the campaign's
  // event, and there are two ways it can. The landing page posts event_id
  // explicitly, so being the event's registration form is enough; a form opened
  // directly at /f/<id> has no event_id, and the backend falls back to the
  // form's own default_event_id. Either link makes the campaign work, so only
  // the absence of both is worth warning about. The landing id also has to
  // resolve — landing_document keeps pointing at forms that were later deleted.
  const landingFormId = selectedEvent ? formIdFromEvent(selectedEvent) : null;
  const eventForms = formsList.filter(
    (f: any) =>
      f.status === "published" &&
      (String(f.id) === String(landingFormId) ||
        String(f.settings?.default_event_id || "") === String(campaign.event)),
  );
  // Both lists in flight means we cannot tell yet: stay quiet rather than flash.
  const formsKnown = Boolean(selectedEvent && formsResponse);
  const selectedEventHasForm = !formsKnown || eventForms.length > 0;

  // Having a form is not enough — a WhatsApp campaign needs a number to send
  // to, and none of the built-in templates used to collect one. Every send path
  // reads Lead.whatsapp_number, which is whatsapp_phone or phone, so a form
  // mapping neither produces registrants nobody can message.
  const formWithPhone = eventForms.find((f: any) =>
    Object.values(f.lead_mapping || {}).some(
      (target) => target === "phone" || target === "whatsapp_phone",
    ),
  );
  const eventFormTakesPhone = !formsKnown || Boolean(formWithPhone);
  const phonelessForm = eventFormTakesPhone ? null : eventForms[0];

  // Picking an audience before there is a sequence means choosing who receives
  // nothing, so the tab stays shut until the campaign has steps.
  const hasSequence = Array.isArray(campaign.steps) && campaign.steps.length > 0;
  const isRsvp = campaign.trigger_type === "rsvp_accepted";
  // An RSVP campaign picks its audience before its sequence, so the lock would
  // be telling the user to do the two steps in the opposite order to the tabs.
  const lockedTabs =
    hasSequence || isRsvp
      ? undefined
      : { audience: "Build the sequence first — there is nothing to send yet" };

  // The Continue buttons walk the same order as the tabs — see nextTabAfter.
  const nextAfter = (tab: BuilderTabId) =>
    nextTabAfter(tab, campaign.trigger_type);
  const labelFor = (tab: BuilderTabId | null) =>
    tab ? `Continue to ${TABS.find((t) => t.id === tab)?.label ?? tab}` : "";

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <WhatsAppDetailTabs
        activeTab={builderTab}
        onChange={setBuilderTab}
        lockedTabs={lockedTabs}
        tabs={tabsFor(campaign.trigger_type)}
      />

      <div
        className={cn("flex min-h-0 min-w-0 flex-1 flex-col", recordDetailBgClass)}
        style={{ backgroundColor: RECORD_DETAIL_BG }}
      >
        <div
          className={cn(
            recordDetailTabContentClass(builderTab, "config"),
            recordDetailBgClass,
            "min-h-0 flex-1",
          )}
          style={{ backgroundColor: RECORD_DETAIL_BG }}
        >
          {builderTab === "config" ? (
            <div className="mx-auto max-w-4xl space-y-6">
              <div className="rounded-xl border border-record-detail-border bg-white p-4 sm:p-6 space-y-3">
                <div>
                  <h2 className="text-base font-semibold text-gray-900">
                    Campaign details
                  </h2>
                  <p className="text-sm text-muted-foreground">
                    Name this campaign so your team can find it later.
                  </p>
                </div>
                <div className="space-y-2 max-w-md">
                  <Label htmlFor="campaign-name">Campaign name</Label>
                  <Input
                    id="campaign-name"
                    value={campaign.name || ""}
                    disabled={!canManage}
                    onChange={(e) =>
                      mutate({ ...campaign, name: e.target.value }, false)
                    }
                    onBlur={() => saveCampaign({ name: campaign.name })}
                  />
                </div>
              </div>

              <div className="rounded-xl border border-record-detail-border bg-white p-4 sm:p-6 space-y-4 border-l-4 border-l-primary">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900">Event selector <span className="text-red-500">*</span></h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    Select the event this campaign belongs to.
                  </p>
                </div>
                <div className="space-y-2 max-w-md">
                  <Select
                    value={campaign.event || ""}
                    onValueChange={(v) => saveCampaign({ event: v })}
                    disabled={!canManage}
                  >
                    <SelectTrigger>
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

                {!selectedEventHasForm && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <HiOutlineExclamationTriangle
                        className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
                        aria-hidden
                      />
                      <p className="text-sm text-amber-900">
                        This event has no form associated with it. Create a
                        published form and set this event as its Default event to
                        run this WhatsApp campaign.
                      </p>
                    </div>
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      className="border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
                      asChild
                    >
                      <Link href={workspacePath(workspaceId, "/settings/forms")}>
                        Go to Form Builder
                      </Link>
                    </Button>
                  </div>
                )}

                {/* Creating an event also creates its registration form, so the
                    warning above almost never fires. This one does: none of the
                    built-in templates collected a phone number, and without one
                    every registrant is skipped for having nothing to message. */}
                {selectedEventHasForm && phonelessForm && (
                  <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 space-y-3">
                    <div className="flex items-start gap-2.5">
                      <HiOutlineExclamationTriangle
                        className="mt-0.5 h-5 w-5 shrink-0 text-amber-600"
                        aria-hidden
                      />
                      <p className="text-sm text-amber-900">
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
                      className="border-amber-300 bg-white text-amber-900 hover:bg-amber-100"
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
              </div>

              <div className="rounded-xl border border-record-detail-border bg-white p-4 sm:p-6 space-y-4">
                <div>
                  <h3 className="text-sm font-semibold text-gray-900">Join rules</h3>
                  <p className="text-sm text-muted-foreground mt-0.5">
                    Choose what adds someone. Everyone who hits that trigger can join.
                  </p>
                </div>
                <div className="space-y-2 max-w-md">
                  <Label>Start when</Label>
                  <Select
                    value={campaign.trigger_type || "form_submitted"}
                    onValueChange={(v) => saveCampaign({ trigger_type: v })}
                    disabled={!canManage}
                  >
                    <SelectTrigger>
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="form_submitted">Registration form submitted</SelectItem>
                      <SelectItem value="rsvp_accepted">RSVP Accepted</SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="text-xs text-muted-foreground">
                    {campaign.trigger_type === "rsvp_accepted"
                      ? "People are added to this campaign manually from the Audience tab — new RSVPs don't join on their own."
                      : "New matching people join automatically after you Activate."}
                  </p>
                </div>
              </div>

              {/* No send schedule. Each step already carries its own timing,
                  and every template here is either transactional or anchored to
                  the event, so a daily window had nothing left to decide. */}
              <div className="flex justify-end">
                <Button
                  type="button"
                  disabled={!campaign.event}
                  onClick={() => {
                    const next = nextAfter("config");
                    if (next) setBuilderTab(next);
                  }}
                >
                  {labelFor(nextAfter("config"))}
                </Button>
              </div>
            </div>
          ) : builderTab === "sequence" ? (
            <div className="mx-auto max-w-4xl space-y-6">
              <WhatsAppSequenceBuilder
                campaign={campaign}
                workspaceId={workspaceId}
                canManage={canManage}
                event={selectedEvent}
                onOpenAudience={() => setBuilderTab("audience")}
              />
              <div className="flex justify-end">
                <Button
                  type="button"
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
                  {labelFor(nextAfter("sequence"))}
                </Button>
              </div>
            </div>
          ) : builderTab === "audience" ? (
            <div className="mx-auto max-w-4xl space-y-6">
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
              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={() => {
                    const next = nextAfter("audience");
                    if (next) setBuilderTab(next);
                  }}
                >
                  {labelFor(nextAfter("audience"))}
                </Button>
              </div>
            </div>
          ) : builderTab === "analytics" ? (
            <div className="mx-auto max-w-4xl space-y-6">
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
