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
  RECORD_DETAIL_TAB_BAR,
  recordDetailTabButtonClass,
  recordDetailTabIconClass,
} from "@/lib/record-detail-ui";
import {
  LinkedInSequenceFlowCanvas,
  validateSequenceNode,
} from "@/components/linkedin-campaigns/LinkedInSequenceFlowCanvas";
import { LinkedInAccountSelector } from "@/components/linkedin-campaigns/LinkedInAccountSelector";
import { SequenceSendSchedule } from "@/components/email-campaigns/SequenceSendSchedule";
import { LinkedInSequenceSendSchedule } from "@/components/linkedin-campaigns/LinkedInSequenceSendSchedule";
import { LinkedInSequenceEntryPanel } from "@/components/linkedin-campaigns/LinkedInSequenceEntryPanel";
import { buildSequenceGraphPayload } from "@/lib/linkedinSequenceGraph";
import { cn } from "@/lib/utils";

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

  const [saving, setSaving] = useState(false);
  const [launching, setLaunching] = useState(false);

  const { data: eventsData } = useSWR(
    workspaceId ? `events-list-${workspaceId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/events/`),
  );
  const events = eventsData?.results || eventsData || [];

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
      end_date: endDate ? new Date(endDate).toISOString() : null,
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
        router.push(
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
  }, [saveCampaignDraft, router, workspaceId]);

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
      router.push(
        workspacePath(workspaceId, "/email-campaigns?tab=linkedin"),
      );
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
  }, [saveCampaignDraft, workspaceId, selectedLeadIds.length, router]);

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
      <div className={RECORD_DETAIL_TAB_BAR}>
        <div className="flex min-h-10 items-end gap-2">
          {[
            { id: "details", label: "Setup & Account", icon: Calendar },
            { id: "leads", label: "Audience", icon: Users },
            { id: "builder", label: "Sequence", icon: GitBranch },
            { id: "review", label: "Review & Launch", icon: CheckCircle2 },
          ].map((tab) => {
            const Icon = tab.icon;
            const isActive = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                onClick={() => setActiveTab(tab.id)}
                className={recordDetailTabButtonClass(isActive)}
              >
                <Icon className={recordDetailTabIconClass(isActive)} />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      <div className="flex-1 overflow-auto">
        <div className="space-y-6 p-6 max-w-6xl mx-auto">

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
              canManage={true}
              onChange={(patch) => {
                if (patch.timezone !== undefined) setTimezoneStr(patch.timezone);
                if (patch.send_window_start !== undefined) setSendWindowStart(patch.send_window_start);
                if (patch.send_window_end !== undefined) setSendWindowEnd(patch.send_window_end);
                if (patch.send_weekdays !== undefined) setSendWeekdays(patch.send_weekdays);
                if (patch.start_date !== undefined) setStartDate(patch.start_date);
                if (patch.end_date !== undefined) setEndDate(patch.end_date ? patch.end_date.split("T")[0] : "");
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
            events={events}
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

      {/* Step 6: Review & Launch */}
      {activeTab === "review" && (
        <div className="space-y-6 max-w-4xl">
          <div className="bg-card border border-border rounded-2xl p-6 shadow-xs space-y-6">
            <div className="flex items-center justify-between border-b border-border pb-4">
              <div>
                <h2 className="text-lg font-bold text-foreground">
                  Campaign Review & Readiness Check
                </h2>
                <p className="text-xs text-muted-foreground">
                  Verify campaign parameters before launching or saving draft.
                </p>
              </div>
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold bg-amber-500/10 text-amber-600 border border-amber-500/20 px-3 py-1 rounded-full">
                  Status: DRAFT
                </span>
              </div>
            </div>

            {/* Campaign Summary Grid */}
            <div className="grid grid-cols-3 gap-4 bg-accent/40 rounded-xl p-4 border border-border/50 text-xs">
              <div>
                <span className="text-muted-foreground block font-medium">
                  Campaign Name
                </span>
                <span className="font-bold text-foreground text-sm">
                  {campaignName || "Untitled Campaign"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block font-medium">
                  Sender LinkedIn Account
                </span>
                <span className="font-bold text-foreground text-sm">
                  {selectedConnection?.linkedin_username ||
                    selectedConnection?.label ||
                    "Selected Account"}
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block font-medium">
                  Selected Leads
                </span>
                <span className="font-bold text-orange-600 dark:text-orange-400 text-sm">
                  {selectedLeadIds.length} lead(s) enrolled
                </span>
              </div>
            </div>

            {/* Sequence Breakdown Checklist */}
            <div className="space-y-3">
              <h3 className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                Configured Sequence Steps & Execution Schedule
              </h3>
              <div className="space-y-2">
                {steps.map((st, idx) => {
                  const dDays = Number(st.delay_days ?? st.days ?? 0);
                  const dHours = Number(st.delay_hours ?? st.hours ?? 0);
                  const dMins = Number(st.delay_minutes ?? st.minutes ?? 0);
                  const hasDelay = dDays > 0 || dHours > 0 || dMins > 0;

                  let delayLabel = "";
                  if (hasDelay) {
                    const parts = [];
                    if (dDays > 0) parts.push(`${dDays}d`);
                    if (dHours > 0) parts.push(`${dHours}h`);
                    if (dMins > 0) parts.push(`${dMins}m`);
                    delayLabel = `Wait ${parts.join(" ")} ${idx === 0 ? "after launch" : "after Step #" + idx}`;
                  } else if (st.date || st.scheduled_at) {
                    delayLabel = `${st.date || (st.scheduled_at ? st.scheduled_at.split("T")[0] : "")} ${st.time || ""}`.trim();
                  } else {
                    delayLabel = idx === 0 ? "Execute immediately on launch" : `Execute immediately after Step #${idx}`;
                  }

                  return (
                    <div
                      key={st.id || idx}
                      className="flex flex-wrap items-center justify-between gap-2 bg-card border border-border rounded-xl p-3 text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <span className="h-6 w-6 rounded-full bg-orange-500/10 text-orange-600 border border-orange-200 font-bold flex items-center justify-center shrink-0">
                          {idx + 1}
                        </span>
                        <div className="min-w-0">
                          <span className="font-bold text-foreground uppercase tracking-wide">
                            {st.action_type?.replace("_", " ")}
                          </span>
                          {st.message_text && (
                            <p className="text-[11px] text-muted-foreground truncate max-w-md">
                              "{st.message_text}"
                            </p>
                          )}
                        </div>
                      </div>
                      <div className="flex items-center gap-2 font-semibold text-slate-600 dark:text-slate-300 text-[11px] shrink-0">
                        <span className="flex items-center gap-1.5 bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-300 border border-slate-200 dark:border-slate-800 px-2.5 py-1 rounded-lg">
                          <Clock className="h-3.5 w-3.5 text-slate-500" />
                          {delayLabel}
                        </span>
                        <span className="text-[10px] text-muted-foreground font-mono">
                          ({timezoneStr || st.timezone || "Asia/Kolkata"})
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Sending Window & Settings */}
            <div className="grid grid-cols-2 gap-4 border-t border-border pt-4 text-xs">
              <div>
                <span className="text-muted-foreground block font-medium">
                  Sending Window
                </span>
                <span className="font-bold text-foreground">
                  {sendWindowStart} → {sendWindowEnd} ({timezoneStr})
                </span>
              </div>
              <div>
                <span className="text-muted-foreground block font-medium">
                  Stop on Reply
                </span>
                <span className="font-bold text-foreground">
                  {stopOnReply ? "Enabled" : "Disabled"}
                </span>
              </div>
            </div>

            {/* Launch CTA Action Card */}
            <div className="flex items-center justify-between bg-orange-500/10 border border-orange-500/20 rounded-2xl p-5 shadow-sm">
              <div>
                <h4 className="text-[13px] font-bold text-orange-700 dark:text-orange-300">
                  Ready to launch campaign?
                </h4>
                <p className="text-[12px] text-orange-600/80 mt-1">
                  Launching activates sequence execution via Celery background
                  scheduler.
                </p>
              </div>
              <div className="flex items-center gap-3">
                <Button
                  size="sm"
                  variant="outline"
                  onClick={handleSaveDraft}
                  disabled={saving || launching}
                  className="rounded-xl text-xs font-semibold"
                >
                  Save as Draft Only
                </Button>
                <Button
                  size="sm"
                  onClick={handleLaunchCampaign}
                  disabled={saving || launching}
                  className="bg-orange-500 text-white hover:bg-orange-600 rounded-xl text-xs font-semibold px-6 gap-1.5 shadow-sm"
                >
                  <Rocket className="h-4 w-4" />
                  {launching ? "Launching..." : "Launch Campaign Now"}
                </Button>
              </div>
            </div>
            </div>
          </div>
      )}
      
        </div>
      </div>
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
