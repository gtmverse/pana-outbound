// @ts-nocheck
import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Play,
  Pause,
  ArrowLeft,
  GitBranch,
  Users,
  Clock,
  Settings as SettingsIcon,
  BarChart3,
  Save,
  Linkedin,
  CheckCircle2,
  Send,
  UserCheck,
  MessageSquare,
  ListChecks,
  AlertCircle,
} from "lucide-react";
import MainLayout from "@/components/main-layout";
import {
  RECORD_DETAIL_TAB_BAR,
  recordDetailTabButtonClass,
  recordDetailTabIconClass,
} from "@/lib/record-detail-ui";
import { InlineLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { useHeader } from "@/lib/HeaderContext";
import { LinkedInSequenceFlowCanvas, validateSequenceNode } from "@/components/linkedin-campaigns/LinkedInSequenceFlowCanvas";
import { LinkedInAccountSelector } from "@/components/linkedin-campaigns/LinkedInAccountSelector";
import { LinkedInSequenceHistory } from "@/components/linkedin-campaigns/LinkedInSequenceHistory";
import { LinkedInAccountAnalytics } from "@/components/linkedin-campaigns/LinkedInAccountAnalytics";
import { LinkedInStatusBadge } from "@/components/linkedin-campaigns/LinkedInStatusBadge";
import { LinkedInSequenceEntryPanel } from "@/components/linkedin-campaigns/LinkedInSequenceEntryPanel";
import { LinkedInSequenceSendSchedule } from "@/components/linkedin-campaigns/LinkedInSequenceSendSchedule";
import { buildSequenceGraphPayload } from "@/lib/linkedinSequenceGraph";
import { cn } from "@/lib/utils";

function reconstructStepsFromBackend(backendSteps = []) {
  if (!Array.isArray(backendSteps)) return [];
  return backendSteps.map((s) => ({
    ...s,
    next_step_yes: s.next_step_yes ? (typeof s.next_step_yes === "object" ? s.next_step_yes.id : s.next_step_yes) : null,
    next_step_no: s.next_step_no ? (typeof s.next_step_no === "object" ? s.next_step_no.id : s.next_step_no) : null,
  }));
}

function LinkedInSequenceContent() {
  const router = useRouter();
  const { id: sequenceId } = router.query;
  const { setTitle, setSubtitle, setActions, clearHeader } = useHeader();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());

  const rawWs = router.query.workspaceId;
  const pathWorkspaceId =
    typeof rawWs === "string"
      ? rawWs
      : Array.isArray(rawWs)
        ? rawWs[0]
        : undefined;
  const workspaceId = pathWorkspaceId || userData?.active_workspace?.id;

  const [activeTab, setActiveTab] = useState("builder");
  const [analyticsTab, setAnalyticsTab] = useState("tasks");
  const [editingName, setEditingName] = useState(false);
  const [nameValue, setNameValue] = useState("");
  const [togglingStatus, setTogglingStatus] = useState(false);
  const [saving, setSaving] = useState(false);
  const [localSteps, setLocalSteps] = useState([]);

  // Campaign settings & schedule state
  const [senderConnectionIds, setSenderConnectionIds] = useState([]);
  const [sendWindowStart, setSendWindowStart] = useState("09:00");
  const [sendWindowEnd, setSendWindowEnd] = useState("17:00");
  const [sendWeekdays, setSendWeekdays] = useState([0, 1, 2, 3, 4]);
  const [timezone, setTimezone] = useState("UTC");
  const [stopOnReply, setStopOnReply] = useState(true);
  const [startDate, setStartDate] = useState("");

  const { data: sequence, mutate, isLoading } = useSWR(
    workspaceId && sequenceId
      ? ["linkedin-sequence", workspaceId, sequenceId]
      : null,
    () =>
      apiClient
        .get(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/`)
        .then((r) => r.data ?? r),
  );

  const { data: enrollmentsData, mutate: mutateEnrollments } = useSWR(
    workspaceId && sequenceId
      ? ["linkedin-sequence-enrollments", workspaceId, sequenceId]
      : null,
    () =>
      apiClient
        .get(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/enrollments/`)
        .then((r) => r.results ?? r.data ?? r ?? []),
  );

  const { data: connectionsData } = useSWR(
    workspaceId ? ["linkedin-connections", workspaceId] : null,
    () =>
      apiClient
        .get(`/v1/${workspaceId}/linkedin-connections/`)
        .then((r) => r.results ?? r.data ?? r ?? []),
  );

  const enrollments = Array.isArray(enrollmentsData) ? enrollmentsData : [];
  const connections = Array.isArray(connectionsData) ? connectionsData : [];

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

  useEffect(() => {
    if (sequence) {
      setNameValue(sequence.name || "");
      const poolIds = Array.isArray(sequence.sender_pool)
        ? sequence.sender_pool.map((e) => String(e.connection_id || e.id)).filter(Boolean)
        : [];
      if (poolIds.length > 0) {
        setSenderConnectionIds(poolIds);
      } else if (sequence.sender_connection) {
        setSenderConnectionIds([String(sequence.sender_connection)]);
      }
      setSendWindowStart(sequence.send_window_start || "09:00");
      setSendWindowEnd(sequence.send_window_end || "17:00");
      setSendWeekdays(
        Array.isArray(sequence.send_weekdays) && sequence.send_weekdays.length > 0
          ? sequence.send_weekdays
          : [0, 1, 2, 3, 4]
      );
      setTimezone(sequence.timezone || "UTC");
      setStopOnReply(sequence.stop_on_reply !== false);
      setStartDate(sequence.start_date || "");
      if (Array.isArray(sequence.steps)) {
        setLocalSteps(reconstructStepsFromBackend(sequence.steps));
      }
    }
  }, [sequence]);

  const handleStatusToggle = useCallback(async () => {
    if (!sequence) return;
    const isActivating = sequence.status !== "active" && sequence.status !== "running";
    const newStatus = isActivating ? "active" : "paused";
    setTogglingStatus(true);
    try {
      if (sequence.status === "draft" && isActivating) {
        await apiClient.post(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/launch/`);
        toast.success("Campaign launched successfully");
      } else {
        await apiClient.patch(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/`, {
          status: newStatus,
        });
        toast.success(`Campaign ${isActivating ? "resumed" : "paused"}`);
      }
      // Refresh campaign, enrollments, and tasks
      await mutate();
      await mutateEnrollments();
    } catch (err: any) {
      const msg = err?.response?.data?.error || err?.message || "Failed to update campaign status";
      toast.error(msg);
    } finally {
      setTogglingStatus(false);
    }
  }, [sequence, workspaceId, sequenceId, mutate]);

  const handleNameSave = useCallback(async () => {
    if (!nameValue.trim() || nameValue === sequence?.name) {
      setEditingName(false);
      return;
    }
    try {
      await apiClient.patch(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/`, {
        name: nameValue.trim(),
      });
      await mutate();
      toast.success("Campaign name updated");
    } catch (err) {
      toast.error(err?.message || "Failed to update name");
    } finally {
      setEditingName(false);
    }
  }, [nameValue, sequence, workspaceId, sequenceId, mutate]);

  const handleAddStep = useCallback((newStep, targetIndex) => {
    setLocalSteps((prev) => {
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
    setLocalSteps((prev) =>
      prev.map((s, idx) =>
        s.id === stepId || idx === stepId ? { ...s, ...updates } : s,
      ),
    );
  }, []);

  const [deletedStepIds, setDeletedStepIds] = useState([]);

  const handleDeleteStep = useCallback((stepId) => {
    const target = localSteps.find((s, idx) => s.id === stepId || idx === stepId);
    if (target?.id && !String(target.id).startsWith("step_")) {
      setDeletedStepIds((prev) => [...prev, target.id]);
    }
    setLocalSteps((prev) => {
      const isTarget = (s, idx) => s.id === stepId || idx === stepId;
      const removedIds = prev.filter(isTarget).map((s) => s.id);
      const linkOf = (v) => (v ? (typeof v === "object" ? v.id : v) : null);

      // Clear links pointing at the deleted step too, so the saved graph does not
      // keep an edge to a node that no longer exists.
      return prev
        .filter((s, idx) => !isTarget(s, idx))
        .map((s) => {
          const patch = {};
          if (removedIds.includes(linkOf(s.next_step_yes))) patch.next_step_yes = null;
          if (removedIds.includes(linkOf(s.next_step_no))) patch.next_step_no = null;
          return Object.keys(patch).length ? { ...s, ...patch } : s;
        });
    });
  }, [localSteps]);

  const handleSaveAll = useCallback(async () => {
    setSaving(true);
    try {
      // Validate sequence graph steps before sending
      if (localSteps.length > 0) {
        for (let i = 0; i < localSteps.length; i++) {
          const v = validateSequenceNode(localSteps[i], i, localSteps);
          if (!v.isValid) {
            toast.error(`Step #${i + 1} (${localSteps[i].action_type}): ${v.errors[0]}`);
            setSaving(false);
            return;
          }
        }
      }

      const dagGraphPayload = buildSequenceGraphPayload(localSteps);

      const effectiveIds = senderConnectionIds;

      const senderPoolPayload = effectiveIds.map((id) => ({
        connection_id: id,
        weight: 50,
      }));

      // Patch top-level sequence fields and graph payload
      await apiClient.patch(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/`, {
        name: nameValue.trim() || sequence?.name,
        sender_pool: senderPoolPayload,
        send_window_start: sendWindowStart || null,
        send_window_end: sendWindowEnd || null,
        send_weekdays: sendWeekdays,
        timezone: timezone || "UTC",
        start_date: startDate || null,
        stop_on_reply: stopOnReply,
        dag_graph: dagGraphPayload,
      });

      // Send graph to backend to validate and compile sequence steps authoritative state
      await apiClient.post(
        `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/compile-graph/`
      );

      // Delete removed DB steps
      for (const delId of deletedStepIds) {
        try {
          await apiClient.delete(
            `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/steps/${delId}/`
          );
        } catch (err: any) {
          toast.error(err?.response?.data?.error || err?.response?.data?.detail || `Failed to delete step ${delId}`);
        }
      }
      setDeletedStepIds([]);


      await mutate();
      toast.success("Campaign sequence saved successfully");
    } catch (err: any) {
      const serverErr =
        err?.response?.data?.error ||
        err?.response?.data?.detail ||
        (typeof err?.response?.data === "object" ? JSON.stringify(err?.response?.data) : null) ||
        err?.message ||
        "Failed to save sequence";
      toast.error(typeof serverErr === "string" ? serverErr : "Failed to save sequence");
    } finally {
      setSaving(false);
    }
  }, [
    localSteps,
    senderConnectionIds,
    workspaceId,
    sequenceId,
    nameValue,
    sequence,
    sendWindowStart,
    sendWindowEnd,
    sendWeekdays,
    timezone,
    startDate,
    stopOnReply,
    deletedStepIds,
    mutate
  ]);

  useEffect(() => {
    if (!sequence) return;
    
    setTitle(sequence.name || "LinkedIn Campaign");
    
    setSubtitle(
      <div className="flex items-center gap-2">
        <span className="text-sm font-medium uppercase tracking-wider text-gray-500">
          {activeTab.replace("_", " ")}
        </span>
        <LinkedInStatusBadge status={sequence.status} size="sm" />
      </div>
    );

    setActions(
      <div className="flex items-center gap-3">
        <Button
          size="sm"
          variant={sequence.status === "active" ? "outline" : "default"}
          onClick={handleStatusToggle}
          disabled={togglingStatus}
          className={cn(
            "gap-1.5 rounded-xl text-xs font-semibold transition-all px-4",
            sequence.status === "active"
              ? "border-amber-200 text-amber-700 bg-amber-50 hover:bg-amber-100"
              : "bg-emerald-500 text-white hover:bg-emerald-600 border-transparent shadow-sm",
          )}
        >
          {sequence.status === "active" ? (
            <>
              <Pause className="h-3.5 w-3.5" /> Pause Campaign
            </>
          ) : (
            <>
              <Play className="h-3.5 w-3.5" /> Launch Campaign
            </>
          )}
        </Button>

        <Button
          size="sm"
          onClick={handleSaveAll}
          disabled={saving}
          className="h-9 rounded-xl bg-orange-500 text-white hover:bg-orange-600 px-5 text-xs font-semibold gap-1.5 shadow-sm"
        >
          <Save className="h-4 w-4" />
          {saving ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    );

    return () => clearHeader();
  }, [
    sequence,
    setTitle,
    setSubtitle,
    clearHeader,
    setActions,
    editingName,
    nameValue,
    handleNameSave,
    handleStatusToggle,
    togglingStatus,
    handleSaveAll,
    saving,
    activeTab
  ]);

  if (isLoading || !workspaceId) return <InlineLoader />;

  if (!sequence) {
    return (
      <div className="flex flex-col items-center justify-center gap-3 py-24 text-center">
        <p className="font-medium text-foreground">Campaign not found</p>
        <Button
          variant="outline"
          size="sm"
          onClick={() =>
            router.push(workspacePath(workspaceId, "/email-campaigns?tab=linkedin"))
          }
        >
          Back to Campaigns List
        </Button>
      </div>
    );
  }

  // Calculate campaign metrics for the Analytics tab
  const totalEnrolled = enrollments.length;
  const activeCount = enrollments.filter((e) => e.status === "active").length;
  const repliedCount = enrollments.filter((e) => e.status === "replied").length;
  const completedCount = enrollments.filter((e) => e.status === "completed").length;
  const replyRate = totalEnrolled > 0 ? Math.round((repliedCount / totalEnrolled) * 100) : 0;

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      {/* Campaign Navigation Bar */}
      <div className={RECORD_DETAIL_TAB_BAR}>
        <div className="flex min-h-10 items-end gap-2">
          {[
            { id: "sender_schedule", label: "Sender & Schedule", icon: Clock },
            { id: "audience", label: "Audience", icon: Users },
            { id: "builder", label: "Sequence Builder", icon: GitBranch },
            { id: "settings", label: "Settings", icon: SettingsIcon },
            { id: "analytics", label: "Activity & Stats", icon: BarChart3 },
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
          {/* Campaign body */}

      {/* Tab: Audience */}
      {activeTab === "audience" && (
        <div className="mx-auto max-w-5xl rounded-xl border border-record-detail-border bg-white p-4 sm:p-6">
          <LinkedInSequenceEntryPanel
            sequence={sequence}
            workspaceId={workspaceId}
            userId={userData?.id}
            canManage={true}
            events={events}
            statuses={statuses}
            onSaveSequence={async (patch) => {
              mutate({ ...sequence, ...patch }, false);
              try {
                await apiClient.patch(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/`, patch);
                await mutate();
              } catch (err: any) {
                toast.error(err?.response?.data?.error || err?.response?.data?.detail || "Failed to save sequence");
              }
            }}
            onContinueToSequence={() => {
              setActiveTab("builder");
            }}
          />
        </div>
      )}

      {/* Tab 1: Sequence Builder */}
      {activeTab === "builder" && (
        <LinkedInSequenceFlowCanvas
          steps={localSteps}
          sequenceTimezone={sequence?.timezone || "Asia/Kolkata"}
          onAddStep={handleAddStep}
          onUpdateStep={handleUpdateStep}
          onDeleteStep={handleDeleteStep}
        />
      )}

      {/* Tab 3: Sender & Schedule Settings */}
      {activeTab === "sender_schedule" && (
        <div className="space-y-6 max-w-2xl bg-card border border-border rounded-xl p-6 shadow-xs">
          <div>
            <h3 className="text-base font-bold text-foreground">Sender Account & Dispatch Schedule</h3>
            <p className="text-xs text-muted-foreground mt-1">
              Configure which LinkedIn sender profile dispatches messages and specify working send windows.
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                LinkedIn Sender Accounts
              </label>
              {connections.length === 0 ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs text-amber-800 flex items-center gap-2">
                  <AlertCircle className="h-4 w-4 flex-shrink-0" />
                  <span>No LinkedIn account connected in this workspace. Please connect an account under Settings → Integrations.</span>
                </div>
              ) : (
                <div className="text-xs text-muted-foreground">
                  {senderConnectionIds.length > 0
                    ? `${senderConnectionIds.length} account(s) assigned via Campaign Configuration.`
                    : "No accounts assigned. Please assign accounts in Campaign Configuration."}
                </div>
              )}
            </div>

            <LinkedInSequenceSendSchedule
              timezone={timezone}
              sendWindowStart={sendWindowStart}
              sendWindowEnd={sendWindowEnd}
              sendWeekdays={sendWeekdays}
              startDate={startDate}
              canManage={true}
              onChange={(patch) => {
                if (patch.timezone !== undefined) setTimezone(patch.timezone);
                if (patch.send_window_start !== undefined) setSendWindowStart(patch.send_window_start);
                if (patch.send_window_end !== undefined) setSendWindowEnd(patch.send_window_end);
                if (patch.send_weekdays !== undefined) setSendWeekdays(patch.send_weekdays);
                if (patch.start_date !== undefined) setStartDate(patch.start_date);
              }}
            />
          </div>
        </div>
      )}

      {/* Tab 4: Campaign Settings */}
      {activeTab === "settings" && (
        <div className="space-y-6 max-w-2xl bg-card border border-border rounded-xl p-6 shadow-xs">
          <div>
            <h3 className="text-base font-bold text-foreground">Campaign Configuration</h3>
            <p className="text-xs text-muted-foreground mt-1">
              General options for sequence automation behavior.
            </p>
          </div>

          <LinkedInAccountSelector
            workspaceId={workspaceId}
            selectedConnectionIds={senderConnectionIds}
            onSelectConnections={setSenderConnectionIds}
          />

          <div className="space-y-4 pt-4 border-t border-border">
            <div>
              <label className="block text-xs font-semibold uppercase tracking-wider text-muted-foreground mb-1.5">
                Campaign Name
              </label>
              <Input
                value={nameValue}
                onChange={(e) => setNameValue(e.target.value)}
                placeholder="e.g. Q3 Sales Decision Makers Outreach"
              />
            </div>

            <div className="pt-2 border-t border-border space-y-3">
              <label className="flex items-start gap-3 cursor-pointer">
                <input
                  type="checkbox"
                  checked={stopOnReply}
                  onChange={(e) => setStopOnReply(e.target.checked)}
                  className="mt-1 h-4 w-4 rounded border-border text-orange-500 focus:ring-orange-500"
                />
                <div>
                  <p className="text-sm font-semibold text-foreground">Stop sequence on reply (Recommended)</p>
                  <p className="text-xs text-muted-foreground">
                    Automatically pause future sequence steps for a lead as soon as they reply to any message.
                  </p>
                </div>
              </label>
            </div>
          </div>
        </div>
      )}

      {/* Tab 5: Activity & Analytics */}
      {activeTab === "analytics" && (
        <div className="space-y-6">
          {/* Summary Stat Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-4 gap-4">
            <div className="rounded-2xl border border-border/60 bg-card p-5 shadow-sm hover:shadow-md transition-shadow">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-xs font-bold uppercase tracking-wider">Total Enrolled</span>
                <Users className="h-4 w-4 text-orange-500" />
              </div>
              <p className="mt-2 text-2xl font-bold text-foreground">{totalEnrolled}</p>
              <p className="text-xs text-muted-foreground mt-1">{activeCount} currently active</p>
            </div>

            <div className="rounded-2xl border border-border/60 bg-card p-5 shadow-sm hover:shadow-md transition-shadow">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-xs font-bold uppercase tracking-wider">Replies Received</span>
                <MessageSquare className="h-4 w-4 text-emerald-500" />
              </div>
              <p className="mt-2 text-2xl font-bold text-foreground">{repliedCount}</p>
              <p className="text-xs text-emerald-600 font-medium mt-1">{replyRate}% response rate</p>
            </div>

            <div className="rounded-2xl border border-border/60 bg-card p-5 shadow-sm hover:shadow-md transition-shadow">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-xs font-bold uppercase tracking-wider">Completed</span>
                <CheckCircle2 className="h-4 w-4 text-blue-500" />
              </div>
              <p className="mt-2 text-2xl font-bold text-foreground">{completedCount}</p>
              <p className="text-xs text-muted-foreground mt-1">Reached end of flow</p>
            </div>

            <div className="rounded-2xl border border-border/60 bg-card p-5 shadow-sm hover:shadow-md transition-shadow">
              <div className="flex items-center justify-between text-muted-foreground">
                <span className="text-xs font-bold uppercase tracking-wider">Sequence Steps</span>
                <GitBranch className="h-4 w-4 text-purple-500" />
              </div>
              <p className="mt-2 text-2xl font-bold text-foreground">{localSteps.length}</p>
              <p className="text-xs text-muted-foreground mt-1">Defined graph nodes</p>
            </div>
          </div>

          {/* Sub-tabs: per-account task ledger, and the lead conversations */}
          <div className="flex items-center gap-1.5 border-b border-border">
            {[
              { key: "tasks", label: "Tasks & Accounts", Icon: ListChecks },
              { key: "messages", label: "Messages", Icon: MessageSquare },
            ].map(({ key, label, Icon }) => (
              <button
                key={key}
                onClick={() => setAnalyticsTab(key)}
                className={cn(
                  "flex items-center gap-2 border-b-2 px-3 pb-2.5 pt-1 text-xs font-semibold transition-colors",
                  analyticsTab === key
                    ? "border-orange-500 text-orange-600 dark:text-orange-400"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                <Icon className="h-4 w-4" />
                {label}
              </button>
            ))}
          </div>

          {analyticsTab === "tasks" ? (
            <LinkedInAccountAnalytics
              workspaceId={workspaceId}
              sequenceId={sequenceId}
            />
          ) : (
            <LinkedInSequenceHistory
              workspaceId={workspaceId}
              sequenceId={sequenceId}
              showSummaryCards={false}
            />
          )}
        </div>
      )}
      
        </div>
      </div>
    </div>
  );
}

export default function LinkedInSequencePage() {
  return (
    <MainLayout>
      <LinkedInSequenceContent />
    </MainLayout>
  );
}

LinkedInSequencePage.getLayout = function getLayout(page) {
  return page;
};
