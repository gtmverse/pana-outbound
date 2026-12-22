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
  Calendar,
  CheckCircle2,
  AlertCircle,
  Mail,
  Linkedin,
  Layers,
  Sparkles,
  Check,
  ShieldCheck,
} from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { useHeader } from "@/lib/HeaderContext";
import {
  CombinedSequenceFlowCanvas,
  validateCombinedNode,
} from "@/components/campaigns/CombinedSequenceFlowCanvas";
import { LinkedInAccountSelector } from "@/components/linkedin-campaigns/LinkedInAccountSelector";
import { SequenceMailboxPool } from "@/components/email-campaigns/SequenceMailboxPool";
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

function CreateCombinedCampaignContent() {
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
  const [activeTab, setActiveTab] = useState("details"); // details | leads | builder | review

  // Campaign State
  const [campaignName, setCampaignName] = useState("");
  const [stopOnReply, setStopOnReply] = useState(true);
  const [startDate, setStartDate] = useState(
    new Date().toISOString().split("T")[0],
  );
  const [selectedConnectionIds, setSelectedConnectionIds] = useState([]);
  const [selectedMailboxPool, setSelectedMailboxPool] = useState([]);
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


  const { data: statusesData } = useSWR(
    workspaceId ? `lead-statuses-${workspaceId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/lead-statuses/`),
  );
  const statuses = statusesData?.results || statusesData || [];

  // Fetch Mailbox Connections
  const { data: mailboxes = [] } = useSWR(
    workspaceId ? `mailbox-connections-${workspaceId}` : null,
    () => apiClient.getMailboxConnections(workspaceId),
  );

  // Fetch LinkedIn Connections
  const { data: connectionsData } = useSWR(
    workspaceId ? `/v1/${workspaceId}/linkedin-connections/` : null,
    (url) => apiClient.get(url),
  );
  const connections = Array.isArray(connectionsData?.results)
    ? connectionsData.results
    : Array.isArray(connectionsData)
      ? connectionsData
      : [];

  // Auto-select first healthy mailbox if none selected
  useEffect(() => {
    if (selectedMailboxPool.length === 0 && mailboxes.length > 0) {
      const activeMb = mailboxes.find((m) => m.status === "active") || mailboxes[0];
      if (activeMb) {
        setSelectedMailboxPool([{ mailbox_id: activeMb.id, weight: 1 }]);
      }
    }
  }, [mailboxes, selectedMailboxPool.length]);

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
    if (!workspaceId) return null;

    // Validate sequence graph step inputs
    if (steps.length > 0) {
      for (let i = 0; i < steps.length; i++) {
        const v = validateCombinedNode(steps[i], i, steps);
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

    const senderPoolPayload = selectedConnectionIds.map((id) => ({
      connection_id: id,
      weight: 50,
    }));

    const payload = {
      name: campaignName.trim(),
      trigger_type: triggerType || "audience",
      trigger_conditions: triggerConditions,
      status: "draft",
      sender_connection: selectedConnectionIds[0] || null,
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
      dag_graph: {
        ...dagGraphPayload,
        multichannel: true,
        mailbox_pool: selectedMailboxPool,
      },
    };

    const res = await apiClient.post(
      `/v1/${workspaceId}/linkedin-sequences/`,
      payload,
    );
    const sequenceId = res.id || res.data?.id;

    if (sequenceId) {
      await apiClient.post(
        `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/compile-graph/`,
      );

      if (selectedLeadIds.length > 0) {
        await apiClient.post(
          `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/enrollments/`,
          { lead_ids: selectedLeadIds },
        );
      }
    }

    return sequenceId;
  }, [
    campaignName,
    selectedConnectionIds,
    selectedMailboxPool,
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
    selectedLeadIds,
  ]);

  const handleSaveDraft = useCallback(async () => {
    setSaving(true);
    try {
      const sequenceId = await saveCampaignDraft();
      if (sequenceId) {
        toast.success("Multichannel campaign saved as DRAFT.");
        router.push(
          workspacePath(workspaceId, "/email-campaigns?tab=combined"),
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
      const sequenceId = await saveCampaignDraft();
      if (!sequenceId) {
        setLaunching(false);
        return;
      }

      const launchRes = await apiClient.post(
        `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/launch/`,
      );

      toast.success(
        `Multichannel Campaign LAUNCHED! Enrolled ${launchRes.enrolled_count || selectedLeadIds.length} lead(s).`,
      );
      // Straight to the lead progress view of what was just launched
      router.push(workspacePath(workspaceId, `/campaigns/combined/${sequenceId}`));
    } catch (err: any) {
      const msg =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        err?.message ||
        "Failed to launch campaign";
      toast.error(typeof msg === "string" ? msg : "Failed to launch campaign");
    } finally {
      setLaunching(false);
    }
  }, [saveCampaignDraft, workspaceId, selectedLeadIds.length, router]);

  useEffect(() => {
    setTitle("New Multichannel Campaign");
    setSubtitle("Email & LinkedIn Sequence Wizard");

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

  const hasEmailSteps = steps.some((s) => s.action_type === "send_email" || s.action_type === "email");
  const hasLinkedInSteps = steps.some((s) => s.action_type !== "send_email" && s.action_type !== "email");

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

          {/* Step 1: Campaign Details & Dual Senders */}
          {activeTab === "details" && (
            <div className="space-y-6 max-w-4xl">
              <div className="bg-card border border-border rounded-2xl p-6 shadow-xs space-y-4">
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-orange-100 text-orange-600">
                    <Layers className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-foreground">
                      Step 1: Campaign Setup & Sending Window
                    </h2>
                    <p className="text-xs text-muted-foreground">
                      Configure delivery schedule across both Email & LinkedIn channels.
                    </p>
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-semibold text-foreground mb-1">
                    Campaign Name <span className="text-red-500">*</span>
                  </label>
                  <Input
                    placeholder="e.g. Q3 Multichannel Outreach — US Tech Executives"
                    value={campaignName}
                    onChange={(e) => setCampaignName(e.target.value)}
                    className="h-10 rounded-xl text-sm"
                  />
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
                    Automatically stop sequence when lead replies on <strong>either</strong> Email or LinkedIn
                  </label>
                </div>
              </div>

              {/* Senders Section */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                {/* Email Mailbox Pool */}
                <div className="bg-card border border-blue-100 dark:border-blue-900/60 rounded-2xl p-6 shadow-xs space-y-4">
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-blue-100 text-blue-600">
                      <Mail className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-foreground">Email Senders (Mailboxes)</h3>
                      <p className="text-[11px] text-muted-foreground">Deliver emails via connected accounts</p>
                    </div>
                  </div>

                  {mailboxes.length === 0 ? (
                    <div className="rounded-xl border border-dashed border-blue-200 bg-blue-50/50 p-4 text-xs text-blue-800 text-center">
                      No mailbox connected yet. Connect Gmail/Outlook in Settings → Integrations.
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {mailboxes.map((mb) => {
                        const isSelected = selectedMailboxPool.some((p) => p.mailbox_id === mb.id);
                        return (
                          <div
                            key={mb.id}
                            onClick={() => {
                              if (isSelected) {
                                setSelectedMailboxPool((prev) => prev.filter((p) => p.mailbox_id !== mb.id));
                              } else {
                                setSelectedMailboxPool((prev) => [...prev, { mailbox_id: mb.id, weight: 1 }]);
                              }
                            }}
                            className={cn(
                              "flex items-center justify-between p-3 rounded-xl border cursor-pointer transition-colors text-xs",
                              isSelected
                                ? "border-blue-500 bg-blue-50/60 dark:bg-blue-950/40 text-blue-900 dark:text-blue-200"
                                : "border-slate-200 hover:bg-slate-50 dark:border-slate-800 text-slate-700"
                            )}
                          >
                            <div className="flex items-center gap-2">
                              <input
                                type="checkbox"
                                checked={isSelected}
                                onChange={() => {}}
                                className="rounded text-blue-600"
                              />
                              <span className="font-semibold">{mb.email || mb.label || "Mailbox"}</span>
                            </div>
                            <span className="text-[10px] text-muted-foreground capitalize">{mb.provider}</span>
                          </div>
                        );
                      })}
                    </div>
                  )}
                </div>

                {/* LinkedIn Senders */}
                <div className="bg-card border border-orange-100 dark:border-orange-900/60 rounded-2xl p-6 shadow-xs space-y-4">
                  <div className="flex items-center gap-2">
                    <div className="flex h-7 w-7 items-center justify-center rounded-lg bg-orange-100 text-orange-600">
                      <Linkedin className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-bold text-foreground">LinkedIn Senders</h3>
                      <p className="text-[11px] text-muted-foreground">Send connection requests & DMs</p>
                    </div>
                  </div>

                  <LinkedInAccountSelector
                    workspaceId={workspaceId}
                    selectedConnectionIds={selectedConnectionIds}
                    onSelectConnections={setSelectedConnectionIds}
                  />
                </div>
              </div>

              <div className="flex justify-end pt-2">
                <Button
                  size="sm"
                  onClick={() => {
                    if (!campaignName.trim()) {
                      toast.error("Please enter a campaign name.");
                      return;
                    }
                    setActiveTab("leads");
                  }}
                  className="bg-orange-500 text-white hover:bg-orange-600 rounded-xl text-xs font-semibold px-6 h-10 cursor-pointer"
                >
                  Continue to Audience Selection →
                </Button>
              </div>
            </div>
          )}

          {/* Step 2: Audience Selection */}
          {activeTab === "leads" && (
            <div className="mx-auto max-w-5xl rounded-xl border border-record-detail-border bg-white p-4 sm:p-6 space-y-4">
              <div className="flex items-center justify-between pb-2 border-b">
                <div>
                  <h2 className="text-base font-bold text-foreground">Step 2: Select Multichannel Audience</h2>
                  <p className="text-xs text-muted-foreground">
                    Enroll leads with Email, LinkedIn, or both for optimal cross-channel engagement.
                  </p>
                </div>
                <div className="flex items-center gap-2 text-xs font-semibold">
                  <span className="flex items-center gap-1 text-blue-600 bg-blue-50 px-2.5 py-1 rounded-lg">
                    <Mail className="h-3.5 w-3.5" /> Email
                  </span>
                  <span className="flex items-center gap-1 text-orange-600 bg-orange-50 px-2.5 py-1 rounded-lg">
                    <Linkedin className="h-3.5 w-3.5" /> LinkedIn
                  </span>
                </div>
              </div>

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
                onContinueToSequence={() => setActiveTab("builder")}
              />
            </div>
          )}

          {/* Step 3: Combined Sequence Flow Builder */}
          {activeTab === "builder" && (
            <div className="space-y-6">
              <CombinedSequenceFlowCanvas
                steps={steps}
                sequenceTimezone={timezoneStr || "Asia/Kolkata"}
                senders={connections.filter((c) => selectedConnectionIds.map(String).includes(String(c.id)))}
                mailboxes={mailboxes.filter((mb) => selectedMailboxPool.some((p) => p.mailbox_id === mb.id))}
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
                  ← Back to Audience Selection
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
          {activeTab === "review" && (() => {
            const hasEmailStep = steps.some((s) => s.action_type === "send_email" || s.action_type === "email" || s.channel === "email");
            const hasLinkedInStep = steps.some((s) => !(s.action_type === "send_email" || s.action_type === "email" || s.channel === "email"));
            return (
              <CampaignLaunchReview
                workspaceId={workspaceId}
                campaignName={campaignName}
                steps={steps}
                validate={validateCombinedNode}
                leadIds={selectedLeadIds}
                audienceFromView={triggerType !== "manual"}
                senders={connections.filter((c) => selectedConnectionIds.map(String).includes(String(c.id)))}
                mailboxes={mailboxes.filter((mb) => selectedMailboxPool.some((p) => p.mailbox_id === mb.id))}
                schedule={{ start: sendWindowStart, end: sendWindowEnd }}
                onEditSenders={() => setActiveTab("details")}
                checks={[
                  { label: "Campaign name", ok: !!campaignName.trim(), onFix: () => setActiveTab("details") },
                  ...(hasEmailStep
                    ? [{ label: "Mailbox", ok: selectedMailboxPool.length > 0, onFix: () => setActiveTab("details") }]
                    : []),
                  ...(hasLinkedInStep
                    ? [{ label: "LinkedIn account", ok: selectedConnectionIds.length > 0, onFix: () => setActiveTab("details") }]
                    : []),
                  { label: "Steps added", ok: steps.length > 0, onFix: () => setActiveTab("builder") },
                  {
                    label: "Steps complete",
                    ok: steps.every((s, i) => validateCombinedNode(s, i, steps).isValid),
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
            );
          })()}
        </div>
      </div>
    </div>
  );
}

export default function CreateCombinedCampaignPage() {
  return (
    <MainLayout>
      <CreateCombinedCampaignContent />
    </MainLayout>
  );
}

CreateCombinedCampaignPage.getLayout = function getLayout(page) {
  return page;
};
