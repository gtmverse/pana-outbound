// @ts-nocheck
import { useState, useCallback, useEffect } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  ArrowLeft,
  Save,
  Rocket,
  GitBranch,
  Users,
  UserCheck,
  Calendar,
  Clock,
  CheckCircle2,
  AlertCircle,
  Sliders,
  Check,
} from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { useHeader } from "@/lib/HeaderContext";
import {
  LinkedInSequenceFlowCanvas,
  validateSequenceNode,
} from "@/components/linkedin-campaigns/LinkedInSequenceFlowCanvas";
import { LinkedInAccountSelector } from "@/components/linkedin-campaigns/LinkedInAccountSelector";
import { SequenceSendSchedule } from "@/components/email-campaigns/SequenceSendSchedule";
import {
  DEFAULT_MAX_DELAY_MINUTES,
  DEFAULT_MIN_DELAY_MINUTES,
  LinkedInSequenceSendSchedule,
} from "@/components/linkedin-campaigns/LinkedInSequenceSendSchedule";
import { LinkedInSequenceEntryPanel } from "@/components/linkedin-campaigns/LinkedInSequenceEntryPanel";
import { buildSequenceGraphPayload } from "@/lib/linkedinSequenceGraph";
import { cn } from "@/lib/utils";
import { CampaignLaunchReview } from "@/components/campaigns/CampaignLaunchReview";
import { CampaignStepNav } from "@/components/campaigns/CampaignStepNav";
import { UnsavedChangesDialog } from "@/components/ui/unsaved-changes-dialog";
import { useUnsavedFormGuard } from "@/hooks/useUnsavedFormGuard";

function CreateLinkedInCampaignContent() {
  const router = useRouter();
  const { setTitle, setSubtitle, clearHeader, setActions } = useHeader();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());

  const rawWs = router.query.workspaceId;
  const pathWorkspaceId =
    typeof rawWs === "string"
      ? rawWs
      : Array.isArray(rawWs)
        ? rawWs[0]
        : undefined;
  const workspaceId = pathWorkspaceId || userData?.active_workspace?.id;

  // Active step in the creation wizard
  const [activeTab, setActiveTab] = useState("details"); // details | account | leads | builder | schedule | review

  // Campaign State
  const [campaignName, setCampaignName] = useState("");
  const [stopOnReply, setStopOnReply] = useState(true);
  const [startDate, setStartDate] = useState(
    new Date().toISOString().split("T")[0],
  );
  const [selectedConnectionIds, setSelectedConnectionIds] = useState([]);
  const [selectedLeadIds, setSelectedLeadIds] = useState([]);
  const [steps, setSteps] = useState([]);
  const [triggerType, setTriggerType] = useState("audience");
  const [triggerConditions, setTriggerConditions] = useState({});

  // Limits & Sending Window State
  const [sendWindowStart, setSendWindowStart] = useState("09:00");
  const [sendWindowEnd, setSendWindowEnd] = useState("18:00");
  const [sendWeekdays, setSendWeekdays] = useState([0, 1, 2, 3, 4]);
  const [timezoneStr, setTimezoneStr] = useState("Asia/Kolkata");
  const [endDate, setEndDate] = useState("");
  const [minDelayMinutes, setMinDelayMinutes] = useState(DEFAULT_MIN_DELAY_MINUTES);
  const [maxDelayMinutes, setMaxDelayMinutes] = useState(DEFAULT_MAX_DELAY_MINUTES);

  const [saving, setSaving] = useState(false);
  const [launching, setLaunching] = useState(false);

  // Nothing is stored until the draft is saved, so ask before leaving a wizard with work in it.
  const hasWork = !!campaignName.trim() || steps.length > 0 || selectedLeadIds.length > 0;
  const guard = useUnsavedFormGuard({ isDirty: hasWork });
  const { navigateWithoutGuard, registerSaveHandler } = guard;
  const stayOnPage = guard.dialog.onStay;


  const { data: statusesData } = useSWR(
    workspaceId ? `lead-statuses-${workspaceId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/lead-statuses/`),
  );
  const statuses = statusesData?.results || statusesData || [];

  // Fetch connections data for review screen summary
  const { data: connectionsData } = useSWR(
    workspaceId ? `/v1/${workspaceId}/linkedin-connections/` : null,
    (url) => apiClient.get(url),
  );
  const connections = Array.isArray(connectionsData?.results)
    ? connectionsData.results
    : Array.isArray(connectionsData)
      ? connectionsData
      : [];
  const selectedConnection = connections.find(
    (c) => selectedConnectionIds.includes(c.id),
  );

  const handleAddStep = useCallback((newStep, targetIndex) => {
    setSteps((prev) => {
      if (targetIndex === null || targetIndex === undefined) {
        return [...prev, newStep];
      } else {
        const nextSteps = [...prev];
        nextSteps.splice(targetIndex, 0, newStep);
        return nextSteps;
      }
    });
  }, []);

  const handleUpdateStep = useCallback((stepId, updates) => {
    setSteps((prev) =>
      prev.map((s, idx) =>
        s.id === stepId || idx === stepId ? { ...s, ...updates } : s,
      ),
    );
  }, []);

  const handleDeleteStep = useCallback((stepId) => {
    setSteps((prev) => {
      const isTarget = (s, idx) => s.id === stepId || idx === stepId;
      const removedIds = prev.filter(isTarget).map((s) => s.id);
      const linkOf = (v) => (v ? (typeof v === "object" ? v.id : v) : null);

      // Drop the step *and* any links still pointing at it — a leftover
      // next_step_yes/no reference survives into the saved graph as an edge to a
      // node that no longer exists.
      return prev
        .filter((s, idx) => !isTarget(s, idx))
        .map((s) => {
          const patch = {};
          if (removedIds.includes(linkOf(s.next_step_yes))) patch.next_step_yes = null;
          if (removedIds.includes(linkOf(s.next_step_no))) patch.next_step_no = null;
          return Object.keys(patch).length ? { ...s, ...patch } : s;
        });
    });
  }, []);

  // Helper to save sequence as DRAFT
  const saveCampaignDraft = useCallback(async (): Promise<string | null> => {
    if (!campaignName.trim()) {
      toast.error("Please enter a campaign name.");
      setActiveTab("details");
      return null;
    }
    if (selectedConnectionIds.length === 0) {
      toast.error("Please select at least one sender account");
      setActiveTab("account");
      return null;
    }
    if (!workspaceId) return null;

    // Validate sequence graph step inputs
    if (steps.length > 0) {
      for (let i = 0; i < steps.length; i++) {
        const v = validateSequenceNode(steps[i], i, steps);
        if (!v.isValid) {
          toast.error(
            `Step #${i + 1} (${steps[i].action_type}): ${v.errors[0]}`,
          );
          setActiveTab("builder");
          return null;
        }
      }
    }

    const dagGraphPayload = buildSequenceGraphPayload(steps);

    const effectiveConnectionIds = selectedConnectionIds;

    const senderPoolPayload = effectiveConnectionIds.map((id) => ({
      connection_id: id,
      weight: 50,
    }));

    // Save as DRAFT
    const payload = {
      name: campaignName.trim(),
      trigger_type: triggerType || "audience",
      trigger_conditions: triggerConditions,
      status: "draft",
      sender_connection: effectiveConnectionIds[0] || null,
      sender_pool: senderPoolPayload,
      send_window_start: sendWindowStart ? `${sendWindowStart}:00` : "09:00:00",
      send_window_end: sendWindowEnd ? `${sendWindowEnd}:00` : "18:00:00",
      send_weekdays: sendWeekdays,
      timezone: timezoneStr || "Asia/Kolkata",
      start_date: startDate || null,
      end_date: endDate || null,
      min_delay_minutes: minDelayMinutes,
      max_delay_minutes: maxDelayMinutes,
      stop_on_reply: Boolean(stopOnReply),
      dag_graph: dagGraphPayload,
    };

    const res = await apiClient.post(
      `/v1/${workspaceId}/linkedin-sequences/`,
      payload,
    );
    const sequenceId = res.id || res.data?.id;

    if (sequenceId) {
      // Compile graph on backend to finalize steps
      await apiClient.post(
        `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/compile-graph/`,
      );

      // Enroll selected leads if any or auto-enroll audience filter leads
      if (selectedLeadIds.length > 0) {
        await apiClient.post(
          `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/enrollments/`,
          { lead_ids: selectedLeadIds },
        );
      } else if (
        triggerType !== "manual_enrollment" &&
        triggerConditions &&
        Object.keys(triggerConditions).length > 0
      ) {
        try {
          await apiClient.enrollLinkedInSequenceAudience(workspaceId, sequenceId, {
            audience_filter: {
              ...triggerConditions,
              audience_sync: true,
            },
            audience_sync: true,
          });
        } catch (e) {
          // Ignore fallback enrollment error if audience is empty
        }
      }
    }

    return sequenceId;
  }, [
    campaignName,
    selectedConnectionIds,
    workspaceId,
    steps,
    triggerType,
    triggerConditions,
    sendWindowStart,
    sendWindowEnd,
    sendWeekdays,
    timezoneStr,
    startDate,
    endDate,
    stopOnReply,
    selectedLeadIds
  ]);

  const handleSaveDraft = useCallback(async () => {
    setSaving(true);
    try {
      const sequenceId = await saveCampaignDraft();
      if (sequenceId) {
        toast.success("Campaign saved as DRAFT successfully.");
        navigateWithoutGuard(
          workspacePath(workspaceId, "/email-campaigns?tab=linkedin"),
        );
      }
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        err?.message ||
        "Failed to save draft";
      toast.error(typeof msg === "string" ? msg : "Failed to save draft");
    } finally {
      setSaving(false);
    }
  }, [saveCampaignDraft, navigateWithoutGuard, workspaceId]);

  const handleLaunchCampaign = useCallback(async () => {
    setLaunching(true);
    try {
      // 1. Create or save draft sequence
      const sequenceId = await saveCampaignDraft();
      if (!sequenceId) {
        setLaunching(false);
        return;
      }

      // 2. Call backend launch endpoint
      const launchRes = await apiClient.post(
        `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/launch/`,
      );

      toast.success(
        `Campaign LAUNCHED successfully! Enrolled ${launchRes.enrolled_count || selectedLeadIds.length} lead(s).`,
      );
      // Straight to the lead progress view of what was just launched
      navigateWithoutGuard(workspacePath(workspaceId, `/linkedin-campaigns/sequences/${sequenceId}`));
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        (typeof err?.response?.data === "object"
          ? JSON.stringify(err?.response?.data)
          : null) ||
        err?.message ||
        "Failed to launch campaign";
      toast.error(typeof msg === "string" ? msg : "Failed to launch campaign");
    } finally {
      setLaunching(false);
    }
  }, [saveCampaignDraft, workspaceId, selectedLeadIds.length, navigateWithoutGuard]);

  // "Save as draft" in the leave dialog: save, then carry on to where the user was going.
  useEffect(() => {
    registerSaveHandler(async () => {
      try {
        const sequenceId = await saveCampaignDraft();
        if (!sequenceId) {
          // Something required is missing; the toast says what and the wizard shows that step.
          stayOnPage();
          return false;
        }
        toast.success("Campaign saved as a draft.");
        return true;
      } catch (err: any) {
        const msg = err?.response?.data?.error || err?.response?.data?.detail || "Failed to save draft";
        toast.error(typeof msg === "string" ? msg : "Failed to save draft");
        return false;
      }
    });
  }, [registerSaveHandler, stayOnPage, saveCampaignDraft]);

  useEffect(() => {
    setTitle("New LinkedIn Campaign");
    setSubtitle("LinkedIn Campaign Wizard");

    setActions(
      <div className="flex items-center gap-3">
        <Button
          size="sm"
          variant="outline"
          onClick={handleSaveDraft}
          disabled={saving || launching}
          className="h-9 rounded-xl px-4 text-xs font-semibold gap-1.5"
        >
          <Save className="h-4 w-4 text-slate-500" />
          {saving ? "Saving Draft..." : "Save as Draft"}
        </Button>

        <Button
          size="sm"
          onClick={handleLaunchCampaign}
          disabled={saving || launching}
          className="h-9 rounded-xl bg-orange-500 text-white hover:bg-orange-600 px-5 text-xs font-semibold gap-1.5 shadow-sm"
        >
          <Rocket className="h-4 w-4" />
          {launching ? "Launching..." : "Launch Campaign"}
        </Button>
      </div>
    );

    return () => {
      clearHeader();
      setActions(null);
    };
  }, [setTitle, setSubtitle, clearHeader, setActions, handleSaveDraft, handleLaunchCampaign, saving, launching]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Step Progress Nav Header */}
      <CampaignStepNav
        active={activeTab}
        onChange={setActiveTab}
        steps={[
          { id: "details", label: "Setup", icon: Calendar },
          { id: "leads", label: "Leads", icon: Users },
          { id: "builder", label: "Sequence", icon: GitBranch },
          { id: "review", label: "Review & launch", icon: CheckCircle2 },
        ]}
      />

      <div className="flex-1 overflow-auto">
        <div className={cn("space-y-6 p-6 mx-auto", activeTab === "builder" || activeTab === "review" ? "max-w-none" : "max-w-6xl")}>

      {/* Step 1: Campaign Details & Sender Account */}
      {activeTab === "details" && (
        <div className="space-y-6 max-w-4xl">
          {/* Campaign Details Form */}
          <div className="bg-card border border-border rounded-2xl p-6 shadow-xs space-y-4">
            <h2 className="text-base font-bold text-foreground">
              Step 1: Campaign Setup & Schedule Window
            </h2>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-semibold text-foreground mb-1">
                  Campaign Name <span className="text-red-500">*</span>
                </label>
                <Input
                  placeholder="e.g. Q3 Founders Outreach — India"
                  value={campaignName}
                  onChange={(e) => setCampaignName(e.target.value)}
                  className="h-10 rounded-xl text-sm"
                />
              </div>

            </div>

            <LinkedInSequenceSendSchedule
              timezone={timezoneStr}
              sendWindowStart={sendWindowStart}
              sendWindowEnd={sendWindowEnd}
              sendWeekdays={sendWeekdays}
              startDate={startDate}
              endDate={endDate}
              minDelayMinutes={minDelayMinutes}
              maxDelayMinutes={maxDelayMinutes}
              canManage={true}
              onChange={(patch) => {
                if (patch.timezone !== undefined) setTimezoneStr(patch.timezone);
                if (patch.send_window_start !== undefined) setSendWindowStart(patch.send_window_start);
                if (patch.send_window_end !== undefined) setSendWindowEnd(patch.send_window_end);
                if (patch.send_weekdays !== undefined) setSendWeekdays(patch.send_weekdays);
                if (patch.start_date !== undefined) setStartDate(patch.start_date);
                if (patch.end_date !== undefined) setEndDate(patch.end_date ? patch.end_date.split("T")[0] : "");
                if (patch.min_delay_minutes !== undefined) setMinDelayMinutes(patch.min_delay_minutes);
                if (patch.max_delay_minutes !== undefined) setMaxDelayMinutes(patch.max_delay_minutes);
              }}
            />

            <div className="flex items-center gap-3 pt-1">
              <input
                type="checkbox"
                id="stopOnReply"
                checked={stopOnReply}
                onChange={(e) => setStopOnReply(e.target.checked)}
                className="h-4 w-4 rounded border-slate-300 text-orange-500 focus:ring-orange-500 cursor-pointer"
              />
              <label
                htmlFor="stopOnReply"
                className="text-xs font-medium text-foreground cursor-pointer"
              >
                Automatically stop sequence when lead replies on LinkedIn
              </label>
            </div>
          </div>

          {/* Sender Account Selector */}
          <div className="bg-card border border-border rounded-2xl p-6 shadow-xs">
            <LinkedInAccountSelector
              workspaceId={workspaceId}
              selectedConnectionIds={selectedConnectionIds}
              onSelectConnections={setSelectedConnectionIds}
            />
          </div>

          <div className="flex justify-end pt-2">
            <Button
              size="sm"
              onClick={() => {
                if (!campaignName.trim()) {
                  toast.error("Please enter a campaign name.");
                  return;
                }
                const hasAccounts = selectedConnectionIds.length > 0;
                if (!hasAccounts) {
                  toast.error("Please select at least one LinkedIn sender account.");
                  return;
                }
                setActiveTab("leads");
              }}
              className="bg-orange-500 text-white hover:bg-orange-600 rounded-xl text-xs font-semibold px-6 h-10 cursor-pointer"
            >
              Continue to Lead Selection →
            </Button>
          </div>
        </div>
      )}

      {/* Step 2: Audience Selection */}
      {activeTab === "leads" && (
        <div className="mx-auto max-w-5xl rounded-xl border border-record-detail-border bg-white p-4 sm:p-6">
          <LinkedInSequenceEntryPanel
            sequence={{
              id: null,
              name: campaignName,
              trigger_type: triggerType,
              trigger_conditions: triggerConditions,
            }}
            workspaceId={workspaceId}
            userId={userData?.id}
            canManage={true}
            statuses={statuses}
            selectedLeadIds={selectedLeadIds}
            onSelectionChange={setSelectedLeadIds}
            onSaveSequence={(patch) => {
              if (patch.trigger_type !== undefined) setTriggerType(patch.trigger_type);
              if (patch.trigger_conditions !== undefined) setTriggerConditions(patch.trigger_conditions);
            }}
            onContinueToSequence={async () => {
              if (
                selectedLeadIds.length === 0 &&
                workspaceId &&
                triggerType !== "manual_enrollment"
              ) {
                try {
                  const preview = await apiClient.previewLinkedInSequenceAudience(workspaceId, "draft", {
                    sample_size: 200,
                    audience_filter: triggerConditions || {},
                  });
                  const sampleLeads = preview?.sample || [];
                  const matchingIds = sampleLeads.map((l) => l.id).filter(Boolean);
                  if (matchingIds.length > 0) {
                    setSelectedLeadIds(matchingIds);
                    toast.success(`Selected ${matchingIds.length} lead(s) for campaign.`);
                  }
                } catch (e) {
                  // Ignore preview error
                }
              }
              setActiveTab("builder");
            }}
          />
        </div>
      )}

      {/* Step 3: Sequence Builder */}
      {activeTab === "builder" && (
        <div className="space-y-6">
          <LinkedInSequenceFlowCanvas
            steps={steps}
            sequenceTimezone={timezoneStr || "Asia/Kolkata"}
            senders={connections.filter((c) => selectedConnectionIds.map(String).includes(String(c.id)))}
            schedule={{ start: sendWindowStart, end: sendWindowEnd }}
            onEditSenders={() => setActiveTab("details")}
            onAddStep={handleAddStep}
            onUpdateStep={handleUpdateStep}
            onDeleteStep={handleDeleteStep}
          />
          <div className="flex justify-between pt-4">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setActiveTab("leads")}
              className="rounded-xl text-xs"
            >
              ← Back to Lead Selection
            </Button>
            <Button
              size="sm"
              onClick={() => setActiveTab("review")}
              className="bg-orange-500 text-white hover:bg-orange-600 rounded-xl text-xs font-semibold px-6"
            >
              Continue to Review & Launch →
            </Button>
          </div>
        </div>
      )}

      {/* Step 4: Review & Launch, lemlist-style preview per lead */}
      {activeTab === "review" && (
        <CampaignLaunchReview
          workspaceId={workspaceId}
          campaignName={campaignName}
          steps={steps}
          validate={validateSequenceNode}
          leadIds={selectedLeadIds}
          audienceFromView={triggerType !== "manual"}
          senders={connections.filter((c) => selectedConnectionIds.map(String).includes(String(c.id)))}
          schedule={{ start: sendWindowStart, end: sendWindowEnd }}
          onEditSenders={() => setActiveTab("details")}
          checks={[
            { label: "Campaign name", ok: !!campaignName.trim(), onFix: () => setActiveTab("details") },
            { label: "LinkedIn account", ok: selectedConnectionIds.length > 0, onFix: () => setActiveTab("details") },
            { label: "Steps added", ok: steps.length > 0, onFix: () => setActiveTab("builder") },
            {
              label: "Steps complete",
              ok: steps.every((s, i) => validateSequenceNode(s, i, steps).isValid),
              onFix: () => setActiveTab("builder"),
            },
            {
              label: triggerType === "manual" ? `${selectedLeadIds.length} leads` : "Audience from view",
              ok: triggerType !== "manual" || selectedLeadIds.length > 0,
              blocking: false,
              onFix: () => setActiveTab("leads"),
            },
          ]}
          onBack={() => setActiveTab("builder")}
          onSaveDraft={handleSaveDraft}
          onLaunch={handleLaunchCampaign}
          saving={saving}
          launching={launching}
        />
      )}
      
        </div>
      </div>

      <UnsavedChangesDialog
        {...guard.dialog}
        title="Leave this campaign?"
        saveLabel="Save as draft"
        description={"This campaign hasn't been saved yet.\nSave it as a draft to finish later, or discard it."}
      />
    </div>
  );
}

export default function CreateLinkedInCampaignPage() {
  return (
    <MainLayout>
      <CreateLinkedInCampaignContent />
    </MainLayout>
  );
}

CreateLinkedInCampaignPage.getLayout = function getLayout(page) {
  return page;
};
