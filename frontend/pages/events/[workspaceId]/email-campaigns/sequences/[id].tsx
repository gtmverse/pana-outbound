// @ts-nocheck
import { useCallback, useEffect, useRef, useState } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Play, Pause } from "lucide-react";
import MainLayout from "@/components/main-layout";
import { InlineLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { apiClient } from "@/lib/apiClient";
import { clampMailboxDailySendLimit } from "@/lib/mailboxDailyLimit";
import { useWorkspaceAdminSettingsAccess } from "@/lib/permissions";
import { useHeader } from "@/lib/HeaderContext";
import { SequenceMailboxPool } from "@/components/email-campaigns/SequenceMailboxPool";
import {
  DEFAULT_SEND_WEEKDAYS,
  DEFAULT_SEND_WINDOW_END,
  DEFAULT_SEND_WINDOW_START,
  SequenceSendSchedule,
} from "@/components/email-campaigns/SequenceSendSchedule";
import { SequenceFlowCanvas } from "@/components/email-campaigns/SequenceFlowCanvas";
import { CampaignLaunchView, emailLaunchSource, htmlToText } from "@/components/campaigns/CampaignLaunchView";
import { SequenceAnalyticsPanel } from "@/components/email-campaigns/SequenceAnalyticsPanel";
import { SequenceEntryPanel } from "@/components/email-campaigns/SequenceEntryPanel";
import { SequenceStatusConfirmDialog } from "@/components/email-campaigns/SequenceStatusConfirmDialog";
import SequenceDetailTabs, {
  sequenceDetailTabLabel,
  type SequenceDetailTabId,
} from "@/components/email-campaigns/SequenceDetailTabs";
import {
  SequenceSidePanel,
  getEntryFlowLabel,
} from "@/components/email-campaigns/SequenceSidePanel";
import {
  EmailCampaignsDisabledRedirect,
  useEmailCampaignsGate,
} from "@/lib/useEmailCampaignsGate";
import { useWorkspaceBilling } from "@/lib/useWorkspaceBilling";
import { PlanUpgradePanel } from "@/components/billing/PlanUpgradePanel";
import { DEFAULT_TIMEZONE } from "@/lib/timezoneOptions";
import { cn } from "@/lib/utils";
import { senderPoolHasHealthyMailboxes } from "@/lib/mailboxConnect";
import {
  RECORD_DETAIL_BG,
  recordDetailBgClass,
  recordDetailTabContentClass,
} from "@/lib/record-detail-ui";

function normalizePool(pool, sequence) {
  if (Array.isArray(pool) && pool.length > 0) {
    return pool.map((e) => ({
      mailbox_id: String(e.mailbox_id || e.id),
      weight: Math.max(1, Number(e.weight) || 1),
    }));
  }
  if (sequence?.sender_connection) {
    return [{ mailbox_id: String(sequence.sender_connection), weight: 1 }];
  }
  return [];
}

function SequenceBuilderContent() {
  const router = useRouter();
  const { id: sequenceId } = router.query;
  const { setTitle, setSubtitle, setActions, clearHeader } = useHeader();
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userProfile?.active_workspace?.id;
  const userId = userProfile?.id;
  const campaignsEnabled = useEmailCampaignsGate(workspaceId);
  const {
    billingLoaded,
    hasEmailCampaigns,
    isLoading: billingLoading,
  } = useWorkspaceBilling(workspaceId);
  const { canManage } = useWorkspaceAdminSettingsAccess(userProfile, workspaceId);

  const [builderTab, setBuilderTab] = useState<SequenceDetailTabId>("mailboxes");
  // Like lemlist: a running campaign opens on Launch, a set-up draft on Sequence.
  const openedOnStatusRef = useRef(false);
  const [panelMode, setPanelMode] = useState("start"); // start | email
  const [stepDraft, setStepDraft] = useState(null);
  const [selectedStepId, setSelectedStepId] = useState(null);
  const [localPool, setLocalPool] = useState(null);
  const [addingStep, setAddingStep] = useState(false);
  const [statusConfirm, setStatusConfirm] = useState(null); // "activate" | "pause" | null
  const [statusBusy, setStatusBusy] = useState(false);
  const [stepToDelete, setStepToDelete] = useState(null);
  const [deleteBusy, setDeleteBusy] = useState(false);
  const limitSaveTimers = useRef({});
  const openStatusConfirmRef = useRef(null);

  const { data: sequence, mutate, isLoading } = useSWR(
    campaignsEnabled && workspaceId && sequenceId
      ? `email-sequence-${workspaceId}-${sequenceId}`
      : null,
    () => apiClient.getEmailSequence(workspaceId, sequenceId),
  );

  const { data: mailboxes = [], mutate: mutateMailboxes } = useSWR(
    campaignsEnabled && workspaceId ? `mailbox-connections-${workspaceId}` : null,
    () => apiClient.getMailboxConnections(workspaceId),
  );

  const { data: eventsData } = useSWR(
    campaignsEnabled && workspaceId ? `events-list-${workspaceId}` : null,
    // Every event, so the audience picker can find older ones (default page is 20).
    () => apiClient.get(`/v1/${workspaceId}/events/`, { params: { page_size: 500 } }),
  );
  const events = eventsData?.results || eventsData || [];

  const { data: statusesData } = useSWR(
    campaignsEnabled && workspaceId ? `lead-statuses-${workspaceId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/lead-statuses/`),
  );
  const statuses = statusesData?.results || statusesData || [];

  const { data: templatesData } = useSWR(
    campaignsEnabled && workspaceId ? `email-templates-${workspaceId}` : null,
    () => apiClient.getEmailTemplates(workspaceId),
  );
  const templates = templatesData?.results || templatesData || [];

  useEffect(() => {
    if (!sequence) return;
    setLocalPool(normalizePool(sequence.sender_pool, sequence));
  }, [sequence?.id, sequence?.sender_pool, sequence?.sender_connection]);

  const senderPool = localPool ?? normalizePool(sequence?.sender_pool, sequence);

  useEffect(() => {
    if (!sequence || openedOnStatusRef.current) return;
    openedOnStatusRef.current = true;
    if (sequence.status === "active" || sequence.status === "paused") setBuilderTab("launch");
    else if (normalizePool(sequence.sender_pool, sequence).length > 0) setBuilderTab("sequence");
  }, [sequence]);

  const capacityLocked = sequence?.status === "active";
  const canEditCapacity = canManage && !capacityLocked;

  const saveSequence = useCallback(
    async (patch) => {
      try {
        const updated = await apiClient.updateEmailSequence(
          workspaceId,
          sequenceId,
          patch,
        );
        mutate(
          (current) => ({
            ...(current || {}),
            ...updated,
            steps: updated.steps ?? current?.steps ?? [],
          }),
          false,
        );
        if (patch.sender_pool) {
          setLocalPool(normalizePool(updated.sender_pool, updated));
        }
        if (updated?.schedule_rebalanced) {
          const n = Number(updated.rebalanced_enrollments) || 0;
          toast.success(
            n > 0
              ? `Schedule rebalanced for ${n} lead${n === 1 ? "" : "s"}.`
              : "Schedule rebalanced.",
          );
        }
        return updated;
      } catch (err) {
        toast.error(err?.message || "Failed to save");
        throw err;
      }
    },
    [workspaceId, sequenceId, mutate],
  );

  const savePool = async (nextPool) => {
    if (!canEditCapacity) {
      toast.error(
        "Pause this campaign before changing senders. Activate again to apply the new pace.",
      );
      return;
    }
    setLocalPool(nextPool);
    try {
      await saveSequence({ sender_pool: nextPool });
    } catch {
      setLocalPool(normalizePool(sequence?.sender_pool, sequence));
    }
  };

  const onLimitChange = (mailboxId, limit, commit) => {
    const nextLimit = clampMailboxDailySendLimit(limit);
    if (!canEditCapacity) {
      if (commit) {
        toast.error(
          "Pause this campaign before changing daily limits. Activate again to apply the new pace.",
        );
        mutateMailboxes();
      }
      return;
    }
    mutateMailboxes(
      (current) =>
        (current || []).map((m) =>
          m.id === mailboxId ? { ...m, daily_send_limit: nextLimit } : m,
        ),
      false,
    );
    if (!commit) return;
    const key = String(mailboxId);
    clearTimeout(limitSaveTimers.current[key]);
    limitSaveTimers.current[key] = setTimeout(async () => {
      try {
        const updated = await apiClient.updateMailboxConnection(
          workspaceId,
          mailboxId,
          { daily_send_limit: nextLimit },
        );
        mutateMailboxes();
        if (updated?.schedule_rebalanced) {
          const n = Number(updated.rebalanced_enrollments) || 0;
          toast.success(
            n > 0
              ? `Daily limit updated — schedule rebalanced for ${n} lead${n === 1 ? "" : "s"}.`
              : "Daily limit updated — schedule rebalanced.",
          );
        }
      } catch (err) {
        toast.error(err?.message || "Failed to update daily limit");
        mutateMailboxes();
      }
    }, 300);
  };

  const selectStep = (step) => {
    setStepDraft({ ...step, sequence_id: sequenceId });
    setSelectedStepId(step.id);
    setPanelMode("email");
  };

  const selectStart = () => {
    setSelectedStepId(null);
    setStepDraft(null);
    setPanelMode("start");
  };

  const addStep = async () => {
    if (!canManage || addingStep) return;
    setAddingStep(true);
    const order = (sequence?.steps?.length || 0) + 1;
    const payload = {
      step_order: order,
      delay_days: order === 1 ? 0 : 2,
      delay_hours: 0,
      subject: `Email ${order}`,
      body_html: "<p>Hi {lead_name},</p><p></p>",
      is_enabled: true,
    };
    try {
      const created = await apiClient.createSequenceStep(
        workspaceId,
        sequenceId,
        payload,
      );
      await mutate(
        (current) => ({
          ...current,
          steps: [...(current?.steps || []), created].sort(
            (a, b) => a.step_order - b.step_order,
          ),
        }),
        false,
      );
      selectStep(created);
      toast.success("Email step added");
    } catch (err) {
      toast.error(err?.message || "Failed to add email step");
      mutate();
    } finally {
      setAddingStep(false);
    }
  };

  const saveStep = async (draftOverride = null, options = {}) => {
    const draft = draftOverride || stepDraft;
    if (!draft?.id) return;
    try {
      const payload = {
        delay_days: draft.delay_days ?? 0,
        delay_hours: draft.delay_hours ?? 0,
        subject: draft.subject || "",
        body_html: draft.body_html || "",
        email_template: draft.email_template || null,
        signature_id: draft.signature_id || "",
        signature_name: draft.signature_name || "",
        signature_html: draft.signature_html || "",
        signature_size: draft.signature_size || "",
        is_enabled: draft.is_enabled !== false,
      };
      const updated = await apiClient.updateSequenceStep(
        workspaceId,
        sequenceId,
        draft.id,
        payload,
      );
      await mutate(
        (current) => ({
          ...current,
          steps: (current?.steps || []).map((s) =>
            s.id === updated.id ? { ...s, ...updated } : s,
          ),
        }),
        false,
      );
      setStepDraft({ ...updated });
      toast.success(options.successMessage || "Email saved");
    } catch (err) {
      toast.error(err?.message || "Failed to save step");
    }
  };

  const saveDelay = async (step, { delay_days, delay_hours }) => {
    try {
      const updated = await apiClient.updateSequenceStep(
        workspaceId,
        sequenceId,
        step.id,
        { delay_days, delay_hours },
      );
      await mutate(
        (current) => ({
          ...current,
          steps: (current?.steps || []).map((s) =>
            s.id === updated.id ? { ...s, ...updated } : s,
          ),
        }),
        false,
      );
      if (selectedStepId === step.id && stepDraft) {
        setStepDraft({ ...stepDraft, ...updated });
      }
    } catch (err) {
      toast.error(err?.message || "Failed to save wait");
      throw err;
    }
  };

  const requestDeleteStep = (step) => {
    if (!step?.id) return;
    setStepToDelete(step);
  };

  const confirmDeleteStep = async () => {
    if (!stepToDelete?.id) return;
    setDeleteBusy(true);
    try {
      await apiClient.deleteSequenceStep(
        workspaceId,
        sequenceId,
        stepToDelete.id,
      );
      await mutate(
        (current) => ({
          ...current,
          steps: (current?.steps || []).filter((s) => s.id !== stepToDelete.id),
        }),
        false,
      );
      if (selectedStepId === stepToDelete.id) {
        selectStart();
      }
      setStepToDelete(null);
      toast.success("Email removed from sequence");
    } catch (err) {
      toast.error(err?.message || "Delete failed");
    } finally {
      setDeleteBusy(false);
    }
  };

  const confirmToggleActive = useCallback(async () => {
    if (!sequence || !statusConfirm) return;
    setStatusBusy(true);
    try {
      if (statusConfirm === "pause") {
        await apiClient.pauseEmailSequence(workspaceId, sequenceId);
        toast.success("Campaign paused — sends stopped until you Activate again.");
      } else {
        if (!senderPool.length) {
          toast.error("Select at least one sender mailbox first");
          setBuilderTab("mailboxes");
          setStatusConfirm(null);
          return;
        }
        if (!senderPoolHasHealthyMailboxes(mailboxes, senderPool)) {
          toast.error("Reconnect sender mailboxes before activating");
          setBuilderTab("mailboxes");
          setStatusConfirm(null);
          return;
        }
        const enabledSteps = (sequence.steps || []).filter(
          (s) => s.is_enabled !== false,
        ).length;
        if (enabledSteps < 1) {
          toast.error("Add at least one email on the Sequence tab first");
          setBuilderTab("sequence");
          setStatusConfirm(null);
          return;
        }
        await apiClient.activateEmailSequence(workspaceId, sequenceId);
        const n = Number(sequence.enrollment_count) || 0;
        toast.success(
          n > 0
            ? `Campaign activated — schedule rebalanced for ${n} lead${n === 1 ? "" : "s"}.`
            : "Campaign activated. Add people on the Audience tab when ready.",
        );
      }
      setStatusConfirm(null);
      mutate();
    } catch (err) {
      toast.error(err?.message || "Failed to update status");
    } finally {
      setStatusBusy(false);
    }
  }, [
    sequence,
    statusConfirm,
    senderPool.length,
    mailboxes,
    workspaceId,
    sequenceId,
    mutate,
  ]);

  openStatusConfirmRef.current = () => {
    if (!sequence) return;
    if (sequence.status === "active") {
      setStatusConfirm("pause");
      return;
    }
    setStatusConfirm("activate");
  };

  useEffect(() => {
    if (isLoading || !sequence) {
      setTitle("Loading...");
      setSubtitle(null);
      setActions(null);
      return;
    }

    setTitle(sequence.name || "Sequence");
    setSubtitle(
      <span className="text-sm font-medium uppercase tracking-wider text-gray-500">
        {sequenceDetailTabLabel(builderTab)}
      </span>,
    );

    if (canManage && sequence.status !== "archived") {
      const isActive = sequence.status === "active";
      const enabledSteps = (sequence.steps || []).filter(
        (s) => s.is_enabled !== false,
      ).length;
      const missingMailbox = !isActive && senderPool.length < 1;
      const unhealthyMailbox =
        !isActive &&
        senderPool.length > 0 &&
        !senderPoolHasHealthyMailboxes(mailboxes, senderPool);
      const missingStep = !isActive && enabledSteps < 1;
      const incomplete = missingMailbox || unhealthyMailbox || missingStep;
      const activateTitle = missingMailbox && missingStep
        ? "Needs a mailbox and at least one Sequence email"
        : missingMailbox
          ? "Select at least one sender mailbox on Mailbox config"
          : unhealthyMailbox
            ? "Reconnect sender mailboxes on Mailbox config"
            : missingStep
              ? "Add at least one email on the Sequence tab"
              : undefined;
      setActions(
        <Button
          type="button"
          variant={isActive || incomplete ? "outline" : "default"}
          className={cn(
            "gap-2",
            isActive && "border-gray-200",
            incomplete && "opacity-60",
          )}
          title={activateTitle}
          onClick={() => openStatusConfirmRef.current?.()}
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
  }, [
    isLoading,
    sequence,
    builderTab,
    canManage,
    senderPool.length,
    mailboxes,
    setTitle,
    setSubtitle,
    setActions,
  ]);

  useEffect(() => {
    return () => clearHeader();
  }, [clearHeader]);

  if (!campaignsEnabled) {
    return <EmailCampaignsDisabledRedirect workspaceId={workspaceId} />;
  }

  if (billingLoading && !billingLoaded) {
    return <InlineLoader />;
  }

  if (workspaceId && billingLoaded && !hasEmailCampaigns()) {
    return (
      <PlanUpgradePanel
        workspaceId={workspaceId}
        title="Campaigns"
        description="Campaigns are available on Team plans. Upgrade to connect your mailbox and send outreach."
      />
    );
  }

  if (!workspaceId || isLoading || !sequence) {
    return <InlineLoader />;
  }

  const triggerLabel = getEntryFlowLabel(sequence.trigger_type);

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <SequenceDetailTabs activeTab={builderTab} onChange={setBuilderTab} />

      <SequenceStatusConfirmDialog
        open={Boolean(statusConfirm)}
        mode={statusConfirm || "activate"}
        sequence={sequence}
        mailboxes={mailboxes}
        senderPool={senderPool}
        busy={statusBusy}
        onOpenChange={(open) => {
          if (!open && !statusBusy) setStatusConfirm(null);
        }}
        onConfirm={confirmToggleActive}
        onFixMailbox={() => setBuilderTab("mailboxes")}
        onFixSequence={() => setBuilderTab("sequence")}
      />

      <AlertDialog
        open={Boolean(stepToDelete)}
        onOpenChange={(open) => {
          if (!open && !deleteBusy) setStepToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>Remove this email?</AlertDialogTitle>
            <AlertDialogDescription>
              {stepToDelete
                ? `Email ${stepToDelete.step_order || ""} will be removed from this sequence. People already past this step are not affected.`
                : "This email will be removed from the sequence."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleteBusy}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant="destructive"
              disabled={deleteBusy}
              onClick={confirmDeleteStep}
            >
              {deleteBusy ? "Removing…" : "Remove email"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <div
        className={cn("flex min-h-0 min-w-0 flex-1 flex-col", recordDetailBgClass)}
        style={{ backgroundColor: RECORD_DETAIL_BG }}
      >
        <div
          className={cn(
            recordDetailTabContentClass(builderTab, "mailboxes"),
            recordDetailBgClass,
            "min-h-0 flex-1",
          )}
          style={{ backgroundColor: RECORD_DETAIL_BG }}
        >
          {builderTab === "mailboxes" ? (
            <div className="mx-auto max-w-5xl space-y-4">
              {capacityLocked ? (
                <div className="rounded-lg border border-amber-200 bg-amber-50/70 px-4 py-3 text-sm text-amber-950">
                  This campaign is active. Pause it before adding or removing
                  senders or changing the send schedule, then Activate again to
                  rebalance the queue. Leads keep their existing From address.
                </div>
              ) : null}

              <div className="rounded-xl border border-record-detail-border bg-white px-4 py-3 sm:px-5">
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
                  <Label
                    htmlFor="sequence-name"
                    className="shrink-0 text-sm font-medium text-gray-900 sm:w-36"
                  >
                    Campaign name
                  </Label>
                  <Input
                    id="sequence-name"
                    className="max-w-xl"
                    value={sequence.name || ""}
                    disabled={!canManage}
                    onChange={(e) =>
                      mutate({ ...sequence, name: e.target.value }, false)
                    }
                    onBlur={() => saveSequence({ name: sequence.name })}
                  />
                </div>
              </div>

              <div className="grid gap-4 lg:grid-cols-2 lg:items-stretch">
                <SequenceMailboxPool
                  workspaceId={workspaceId}
                  mailboxes={mailboxes}
                  senderPool={senderPool}
                  onChange={savePool}
                  onLimitChange={onLimitChange}
                  canManage={canManage}
                  capacityLocked={capacityLocked}
                  variant="panel"
                />

                <SequenceSendSchedule
                  timezone={sequence.timezone}
                  sendWindowStart={sequence.send_window_start}
                  sendWindowEnd={sequence.send_window_end}
                  sendWeekdays={sequence.send_weekdays}
                  canManage={canEditCapacity}
                  variant="panel"
                  subtitle={
                    capacityLocked
                      ? "Pause the campaign to edit timezone, weekdays, or send window."
                      : undefined
                  }
                  onLocalChange={(patch) =>
                    mutate({ ...sequence, ...patch }, false)
                  }
                  onSave={(patch) => saveSequence(patch)}
                />
              </div>

              <div className="flex justify-end">
                <Button
                  type="button"
                  onClick={async () => {
                    const needsDefaults =
                      canEditCapacity &&
                      (!sequence.send_window_start ||
                        !sequence.send_window_end ||
                        !sequence.timezone ||
                        !Array.isArray(sequence.send_weekdays) ||
                        sequence.send_weekdays.length === 0);
                    if (needsDefaults) {
                      try {
                        await saveSequence({
                          timezone: sequence.timezone || DEFAULT_TIMEZONE,
                          send_window_start:
                            sequence.send_window_start ||
                            DEFAULT_SEND_WINDOW_START,
                          send_window_end:
                            sequence.send_window_end || DEFAULT_SEND_WINDOW_END,
                          send_weekdays:
                            Array.isArray(sequence.send_weekdays) &&
                            sequence.send_weekdays.length > 0
                              ? sequence.send_weekdays
                              : DEFAULT_SEND_WEEKDAYS,
                        });
                      } catch {
                        /* toast already shown */
                      }
                    }
                    setBuilderTab("sequence");
                  }}
                >
                  Continue to Sequence
                </Button>
              </div>
            </div>
          ) : builderTab === "launch" ? (
            <CampaignLaunchView
              steps={(sequence.steps || []).map((st) => ({
                step_order: st.step_order,
                action_type: "send_email",
                subject: st.subject,
                message_text: htmlToText(st.body_html),
              }))}
              source={emailLaunchSource(workspaceId, sequenceId)}
            />
          ) : builderTab === "analytics" ? (
            <SequenceAnalyticsPanel
              workspaceId={workspaceId}
              sequenceId={sequenceId}
            />
          ) : builderTab === "audience" ? (
            <div className="mx-auto max-w-5xl rounded-xl border border-record-detail-border bg-white p-4 sm:p-6">
              <SequenceEntryPanel
                sequence={sequence}
                workspaceId={workspaceId}
                userId={userId}
                canManage={canManage}
                events={events}
                statuses={statuses}
                onSaveSequence={async (patch) => {
                  mutate({ ...sequence, ...patch }, false);
                  await saveSequence(patch);
                }}
                onContinueToSequence={() => {
                  setBuilderTab("sequence");
                  selectStart();
                }}
                onContinueToLaunch={() => setBuilderTab("launch")}
              />
            </div>
          ) : (
            <div className="grid items-start gap-4 lg:grid-cols-[minmax(0,1fr)_460px]">
              <div
                className="min-h-[calc(100vh-220px)] rounded-xl border border-record-detail-border bg-slate-50/60 dark:bg-slate-950/40"
                style={{ backgroundImage: "radial-gradient(#cbd5e1 1px, transparent 1px)", backgroundSize: "20px 20px" }}
              >
                <SequenceFlowCanvas
                  mailboxCount={senderPool.length}
                  scheduleLabel={
                    sequence.send_window_start && sequence.send_window_end
                      ? `${sequence.send_window_start.slice(0, 5)} – ${sequence.send_window_end.slice(0, 5)}`
                      : ""
                  }
                  triggerType={sequence.trigger_type}
                  triggerLabel={triggerLabel}
                  steps={sequence.steps || []}
                  selectedStepId={selectedStepId}
                  panelMode={panelMode}
                  onSelectStart={selectStart}
                  onSelectStep={selectStep}
                  onSaveDelay={saveDelay}
                  onAddStep={addStep}
                  onDeleteStep={requestDeleteStep}
                  canManage={canManage}
                  addingStep={addingStep}
                />
              </div>

              <div className="min-h-[420px] rounded-xl border border-record-detail-border bg-white p-4 sm:p-6 lg:sticky lg:top-4">
                <SequenceSidePanel
                  mode={panelMode}
                  stepDraft={stepDraft}
                  setStepDraft={setStepDraft}
                  templates={templates}
                  workspaceId={workspaceId}
                  canManage={canManage}
                  startLabel={triggerLabel}
                  onOpenEntry={() => setBuilderTab("audience")}
                  onSaveStep={saveStep}
                />
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default function SequenceBuilderPage() {
  return (
    <MainLayout>
      <SequenceBuilderContent />
    </MainLayout>
  );
}

SequenceBuilderPage.getLayout = function getLayout(page) {
  return page;
};
