// @ts-nocheck
import { useState, useCallback, useEffect, useRef } from "react";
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
  BarChart3,
} from "lucide-react";
import MainLayout from "@/components/main-layout";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { useHeader } from "@/lib/HeaderContext";
import { CombinedSequenceFlowCanvas } from "@/components/campaigns/CombinedSequenceFlowCanvas";
import { LinkedInAccountSelector } from "@/components/linkedin-campaigns/LinkedInAccountSelector";
import { LinkedInSequenceSendSchedule } from "@/components/linkedin-campaigns/LinkedInSequenceSendSchedule";
import { LinkedInSequenceEntryPanel } from "@/components/linkedin-campaigns/LinkedInSequenceEntryPanel";
import { buildSequenceGraphPayload, parseSequenceStepsFromDag } from "@/lib/linkedinSequenceGraph";
import { cn } from "@/lib/utils";
import { CampaignStepNav } from "@/components/campaigns/CampaignStepNav";
import { CampaignLaunchView } from "@/components/campaigns/CampaignLaunchView";
import { CampaignPerformance } from "@/components/campaigns/CampaignPerformance";

function CombinedCampaignDetailContent() {
  const router = useRouter();
  const { id: sequenceId } = router.query;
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

  const [activeTab, setActiveTab] = useState("builder");
  // A running campaign opens on its lead progress; drafts open on the builder.
  const openedOnStatusRef = useRef(false);
  const [localSteps, setLocalSteps] = useState([]);
  const [saving, setSaving] = useState(false);

  const { data: sequence, mutate, isLoading } = useSWR(
    workspaceId && sequenceId ? `/v1/${workspaceId}/linkedin-sequences/${sequenceId}/` : null,
    (url) => apiClient.get(url)
  );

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
    if (!sequence || openedOnStatusRef.current) return;
    openedOnStatusRef.current = true;
    if (sequence.status === "active" || sequence.status === "paused") setActiveTab("launch");
  }, [sequence]);

  useEffect(() => {
    if (sequence) {
      if (sequence.dag_graph && sequence.dag_graph.nodes) {
        const parsed = parseSequenceStepsFromDag(sequence.dag_graph);
        setLocalSteps(parsed);
      } else if (Array.isArray(sequence.steps)) {
        setLocalSteps(sequence.steps);
      }
    }
  }, [sequence]);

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

  const handleDeleteStep = useCallback((stepId) => {
    setLocalSteps((prev) => {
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

  const handleSave = async () => {
    if (!workspaceId || !sequenceId) return;
    setSaving(true);
    try {
      const dagPayload = buildSequenceGraphPayload(localSteps);
      await apiClient.patch(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/`, {
        dag_graph: {
          ...dagPayload,
          multichannel: true,
        },
      });
      await apiClient.post(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/compile-graph/`);
      await mutate();
      toast.success("Multichannel flow saved successfully.");
    } catch (err: any) {
      toast.error(err?.message || "Failed to save flow");
    } finally {
      setSaving(false);
    }
  };

  useEffect(() => {
    setTitle(sequence?.name || "Multichannel Campaign");
    setSubtitle("Email & LinkedIn Sequence");

    setActions(
      <div className="flex items-center gap-3">
        <Button
          size="sm"
          onClick={handleSave}
          disabled={saving}
          className="h-9 rounded-xl bg-orange-500 text-white hover:bg-orange-600 px-4 text-xs font-semibold gap-1.5 shadow-sm"
        >
          <Save className="h-4 w-4" />
          {saving ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    );

    return () => {
      clearHeader();
      setActions(null);
    };
  }, [setTitle, setSubtitle, clearHeader, setActions, handleSave, saving, sequence?.name]);

  return (
    <div className="flex h-full min-h-0 flex-col bg-background">
      <CampaignStepNav
        active={activeTab}
        onChange={setActiveTab}
        steps={[
          { id: "builder", label: "Sequence", icon: GitBranch },
          { id: "audience", label: "Leads", icon: Users },
          { id: "launch", label: "Launch", icon: Rocket },
          { id: "analytics", label: "Performance", icon: BarChart3 },
        ]}
        extras={[{ id: "settings", label: "Schedule & settings", icon: Calendar }]}
      />

      <div className={cn("flex-1 overflow-auto p-6 mx-auto space-y-6", activeTab === "builder" || activeTab === "launch" ? "w-full max-w-none" : "w-full max-w-6xl")}>
        {activeTab === "audience" && sequence && (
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
                } catch (err) {
                  toast.error(err?.response?.data?.error || err?.response?.data?.detail || "Failed to save campaign");
                }
              }}
              onContinueToSequence={() => setActiveTab("builder")}
            />
          </div>
        )}

        {activeTab === "launch" && sequence && (
          <CampaignLaunchView workspaceId={workspaceId} sequenceId={sequenceId} steps={sequence.steps || []} />
        )}

        {activeTab === "analytics" && <CampaignPerformance workspaceId={workspaceId} sequenceId={sequenceId} />}

        {activeTab === "builder" && (
          <CombinedSequenceFlowCanvas
            steps={localSteps}
            sequenceTimezone={sequence?.timezone || "Asia/Kolkata"}
            schedule={{ start: sequence?.send_window_start?.slice(0, 5), end: sequence?.send_window_end?.slice(0, 5) }}
            onEditSenders={() => setActiveTab("settings")}
            onAddStep={handleAddStep}
            onUpdateStep={handleUpdateStep}
            onDeleteStep={handleDeleteStep}
          />
        )}

        {activeTab === "settings" && sequence && (
          <div className="bg-card border border-border rounded-2xl p-6 shadow-xs max-w-2xl space-y-4">
            <h3 className="text-sm font-bold text-foreground">Delivery Schedule & Sending Window</h3>
            <LinkedInSequenceSendSchedule
              timezone={sequence.timezone || "Asia/Kolkata"}
              sendWindowStart={sequence.send_window_start ? sequence.send_window_start.substring(0, 5) : "09:00"}
              sendWindowEnd={sequence.send_window_end ? sequence.send_window_end.substring(0, 5) : "18:00"}
              sendWeekdays={sequence.send_weekdays || [0, 1, 2, 3, 4]}
              startDate={sequence.start_date || ""}
              endDate={sequence.end_date ? sequence.end_date.split("T")[0] : ""}
              canManage={true}
              onChange={async (patch) => {
                await apiClient.patch(`/v1/${workspaceId}/linkedin-sequences/${sequenceId}/`, patch);
                mutate();
                toast.success("Schedule updated");
              }}
            />
          </div>
        )}
      </div>
    </div>
  );
}

export default function CombinedCampaignDetailPage() {
  return (
    <MainLayout>
      <CombinedCampaignDetailContent />
    </MainLayout>
  );
}

CombinedCampaignDetailPage.getLayout = function getLayout(page) {
  return page;
};
