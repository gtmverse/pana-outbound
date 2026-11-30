import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import Link from "next/link";
import toast from "react-hot-toast";
import {
  Archive,
  BarChart3,
  Copy,
  GitBranch,
  Megaphone,
  MessageCircle,
  MessageSquare,
  MoreHorizontal,
  Trash2,
  Zap,
  Linkedin,
  Layers,
} from "lucide-react";
import MainLayout from "@/components/main-layout";
import { InlineLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { useWorkspaceAdminSettingsAccess } from "@/lib/permissions";
import { useHeader } from "@/lib/HeaderContext";
import { SHOW_CAMPAIGNS_TRANSACTIONAL_TAB } from "@/lib/emailCampaignsFeature";
import {
  SettingsEntityTableShell,
  SettingsEntityTableHead,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
  SettingsPillTabs,
  formatSettingsDateTime,
} from "@/components/settings/settings-entity-ui";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import {
  EmailCampaignsDisabledRedirect,
  useEmailCampaignsGate,
} from "@/lib/useEmailCampaignsGate";
import { useWorkspaceBilling } from "@/lib/useWorkspaceBilling";
import { PlanUpgradePanel } from "@/components/billing/PlanUpgradePanel";
import { isCombinedCampaignsUiEnabled } from "@/lib/combinedCampaignsFeature";

/** Visible tabs. Transactional stays in code but hidden until event hub ships. */
const ALL_TABS = [
  { id: "transactional", label: "Transactional", icon: Zap },
  { id: "sequences", label: "Email", icon: GitBranch },
  { id: "whatsapp", label: "WhatsApp", icon: MessageCircle },
  { id: "linkedin", label: "LinkedIn", icon: Linkedin },
  ...(isCombinedCampaignsUiEnabled()
    ? [{ id: "combined", label: "Email & LinkedIn", icon: Layers }]
    : []),
];

const TABS = SHOW_CAMPAIGNS_TRANSACTIONAL_TAB
  ? ALL_TABS
  : ALL_TABS.filter((t) => t.id !== "transactional");

function StatusPill({ status }) {
  const colors = {
    draft: "bg-gray-100 text-gray-700",
    active: "bg-emerald-50 text-emerald-700",
    paused: "bg-amber-50 text-amber-700",
    scheduled: "bg-blue-50 text-blue-700",
    sending: "bg-blue-50 text-blue-700",
    completed: "bg-emerald-50 text-emerald-700",
    cancelled: "bg-gray-100 text-gray-600",
    archived: "bg-gray-100 text-gray-600",
    failed: "bg-red-50 text-red-700",
  };
  return (
    <span
      className={cn(
        "inline-flex rounded-full px-2 py-0.5 text-xs font-medium capitalize",
        colors[status] || colors.draft,
      )}
    >
      {status}
    </span>
  );
}

function tabFromQuery(tab) {
  // Former Broadcasts / Transactional (when hidden) → Sequences.
  if (tab === "broadcasts") return "sequences";
  if (tab === "whatsapp") return "whatsapp";
  if (tab === "linkedin") return "linkedin";
  if (tab === "combined" || tab === "multichannel") return "combined";
  if (tab === "automations" || tab === "transactional") {
    return SHOW_CAMPAIGNS_TRANSACTIONAL_TAB ? "transactional" : "sequences";
  }
  if (tab === "sequences") return "sequences";
  return "sequences";
}

function startLabel(triggerType) {
  const map = {
    lead_created: "Lead captured",
    lead_status_change: "Status change",
    lead_assigned: "Lead assigned",
    event_followup: "Event follow-up",
    event_registration: "Event registration",
    audience: "List / audience",
    manual_enrollment: "Manual",
  };
  return map[triggerType] || String(triggerType || "").replace(/_/g, " ");
}

function CampaignsEmptyState() {
  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-record-detail-border bg-white px-6 py-16 text-center">
      <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-orange-50">
        <Megaphone className="h-7 w-7 text-orange-500" />
      </div>
      <h3 className="mb-1 text-base font-semibold text-gray-900">
        No campaigns yet
      </h3>
      <p className="max-w-md text-sm text-muted-foreground">
        Campaigns you create show up here.
      </p>
    </div>
  );
}

function EmailCampaignsContent() {
  const router = useRouter();
  const { setTitle, setActions, clearHeader } = useHeader();
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userProfile?.active_workspace?.id;
  const campaignsEnabled = useEmailCampaignsGate(workspaceId);
  const {
    billingLoaded,
    hasEmailCampaigns,
    isLoading: billingLoading,
  } = useWorkspaceBilling(workspaceId);
  const { canManage } = useWorkspaceAdminSettingsAccess(userProfile, workspaceId);
  const [activeTab, setActiveTab] = useState(tabFromQuery(router.query.tab));
  const [pausingId, setPausingId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [actionBusyId, setActionBusyId] = useState(null);
  const [confirmAction, setConfirmAction] = useState(null);

  useEffect(() => {
    if (!router.isReady) return;
    const next = tabFromQuery(router.query.tab);
    setActiveTab(next);
    const raw = router.query.tab;
    if (
      raw === "broadcasts" ||
      raw === "automations" ||
      (raw === "transactional" && !SHOW_CAMPAIGNS_TRANSACTIONAL_TAB)
    ) {
      router.replace(
        {
          pathname: router.pathname,
          query: { ...router.query, tab: next },
        },
        undefined,
        { shallow: true },
      );
    }
  }, [router.isReady, router.query.tab]);

  const setTab = (id) => {
    setActiveTab(id);
    router.replace(
      {
        pathname: router.pathname,
        query: { ...router.query, tab: id },
      },
      undefined,
      { shallow: true },
    );
  };

  const campaignsKey =
    campaignsEnabled && workspaceId ? `email-campaigns-${workspaceId}` : null;
  const sequencesKey =
    campaignsEnabled && workspaceId ? `email-sequences-${workspaceId}` : null;
  const automationsKey =
    campaignsEnabled && workspaceId && SHOW_CAMPAIGNS_TRANSACTIONAL_TAB
      ? `outreach-automations-${workspaceId}`
      : null;
  const whatsappKey =
    campaignsEnabled && workspaceId ? `whatsapp-campaigns-${workspaceId}` : null;

  const {
    data: campaignsData,
    isLoading: loadingCampaigns,
    error: campaignsError,
    mutate: mutateCampaigns,
  } = useSWR(campaignsKey, () => apiClient.getEmailCampaigns(workspaceId));

  const {
    data: sequencesData,
    isLoading: loadingSequences,
    error: sequencesError,
    mutate: mutateSequences,
  } = useSWR(sequencesKey, () => apiClient.getEmailSequences(workspaceId));

  const {
    data: automationsData,
    isLoading: loadingAutomations,
    error: automationsError,
    mutate: mutateAutomations,
  } = useSWR(
    automationsKey,
    () => apiClient.getOutreachAutomations?.(workspaceId),
  );

  const {
    data: whatsappData,
    isLoading: loadingWhatsapp,
    mutate: mutateWhatsapp,
  } = useSWR(whatsappKey, () => apiClient.getWhatsAppCampaigns(workspaceId));

  const linkedinKey =
    campaignsEnabled && workspaceId ? `linkedin-sequences-${workspaceId}` : null;
  const {
    data: linkedinData,
    isLoading: loadingLinkedin,
    mutate: mutateLinkedin,
  } = useSWR(linkedinKey, () =>
    apiClient.get(`/v1/${workspaceId}/linkedin-sequences/`).then((r) => r.results ?? r.data ?? r ?? []),
  );

  const campaigns = campaignsData?.results || campaignsData || [];
  const sequences = sequencesData?.results || sequencesData || [];
  const automations = automationsData?.results || [];
  const whatsappCampaigns = whatsappData?.results || whatsappData || [];
  const linkedinCampaigns = Array.isArray(linkedinData) ? linkedinData : [];

  const sequenceRows = useMemo(() => {
    return (sequences || [])
      .map((s) => ({
        kind: "sequence",
        id: s.id,
        name: s.name,
        status: s.status,
        start: startLabel(s.trigger_type),
        metric: s.enrollment_count ?? 0,
        metricLabel: "enrolled",
        updated_at: s.updated_at,
        href: `/email-campaigns/sequences/${s.id}`,
      }))
      .sort((a, b) => {
        const ta = a.updated_at ? new Date(a.updated_at).getTime() : 0;
        const tb = b.updated_at ? new Date(b.updated_at).getTime() : 0;
        return tb - ta;
      });
  }, [sequences]);

  const legacyBroadcasts = useMemo(() => {
    return (campaigns || [])
      .map((c) => ({
        id: c.id,
        name: c.name,
        status: c.status,
        metric:
          c.total_recipients != null
            ? `${c.sent_count ?? 0}/${c.total_recipients}`
            : (c.sent_count ?? 0),
        updated_at: c.updated_at,
      }))
      .sort((a, b) => {
        const ta = a.updated_at ? new Date(a.updated_at).getTime() : 0;
        const tb = b.updated_at ? new Date(b.updated_at).getTime() : 0;
        return tb - ta;
      });
  }, [campaigns]);

  const whatsappRows = useMemo(() => {
    return (whatsappCampaigns || [])
      .map((c) => ({
        id: c.id,
        name: c.name,
        status: c.status,
        start: startLabel(c.trigger_type),
        metric: c.enrollment_count ?? 0,
        metricLabel: "enrolled",
        updated_at: c.updated_at,
        href: `/whatsapp-campaigns/${c.id}`,
      }))
      .sort((a, b) => {
        const ta = a.updated_at ? new Date(a.updated_at).getTime() : 0;
        const tb = b.updated_at ? new Date(b.updated_at).getTime() : 0;
        return tb - ta;
      });
  }, [whatsappCampaigns]);

  const linkedinRows = useMemo(() => {
    return (linkedinCampaigns || [])
      .filter((c) => !c.dag_graph?.multichannel)
      .map((c) => ({
        id: c.id,
        name: c.name,
        status: c.status,
        start: "Manual Custom",
        metric: c.enrollment_count ?? 0,
        metricLabel: "Lead(s)",
        updated_at: c.updated_at,
        href: `/linkedin-campaigns/sequences/${c.id}`,
      }))
      .sort((a, b) => {
        const ta = a.updated_at ? new Date(a.updated_at).getTime() : 0;
        const tb = b.updated_at ? new Date(b.updated_at).getTime() : 0;
        return tb - ta;
      });
  }, [linkedinCampaigns]);

  const combinedRows = useMemo(() => {
    return (linkedinCampaigns || [])
      .filter((c) => c.dag_graph?.multichannel || (c.dag_graph?.nodes && c.dag_graph.nodes.some((n) => n.data?.action_type === "send_email" || n.data?.action_type === "email")))
      .map((c) => ({
        id: c.id,
        name: c.name,
        status: c.status,
        start: "Multichannel Flow",
        metric: c.enrollment_count ?? 0,
        metricLabel: "Lead(s)",
        updated_at: c.updated_at,
        href: `/campaigns/combined/${c.id}`,
      }))
      .sort((a, b) => {
        const ta = a.updated_at ? new Date(a.updated_at).getTime() : 0;
        const tb = b.updated_at ? new Date(b.updated_at).getTime() : 0;
        return tb - ta;
      });
  }, [linkedinCampaigns]);

  const createSequence = useCallback(async () => {
    if (!canManage || !workspaceId || creating) return;
    setCreating(true);
    try {
      const browserTz =
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : "UTC";
      const created = await apiClient.createEmailSequence(workspaceId, {
        name: "New campaign",
        trigger_type: "lead_created",
        trigger_conditions: {},
        timezone: browserTz || "UTC",
        send_window_start: "09:00:00",
        send_window_end: "17:00:00",
        send_weekdays: [0, 1, 2, 3, 4],
      });
      router.push(
        workspacePath(workspaceId, `/email-campaigns/sequences/${created.id}`),
      );
    } catch (err) {
      toast.error(err?.message || "Failed to create campaign");
      setCreating(false);
    }
  }, [canManage, workspaceId, creating, router]);

  const createWhatsAppCampaign = useCallback(async () => {
    if (!canManage || !workspaceId || creating) return;
    setCreating(true);
    try {
      const browserTz =
        typeof Intl !== "undefined"
          ? Intl.DateTimeFormat().resolvedOptions().timeZone
          : "UTC";
      // We need an event to create a WhatsApp campaign because the DB requires it (null=False).
      // We fetch the first active event to use as a placeholder. The user will change it in the builder.
      const events = await apiClient.fetch(`/v1/${workspaceId}/events/?segment=active&page_size=1`);
      if (!events || !events.results || events.results.length === 0) {
        throw new Error("You must create an event first before creating a WhatsApp campaign.");
      }
      const firstEventId = events.results[0].id;

      const created = await apiClient.createWhatsAppCampaign(workspaceId, {
        name: "New WhatsApp campaign",
        event: firstEventId,
        trigger_type: "form_submitted",
        timezone: browserTz || "UTC",
        send_window_start: "09:00:00",
        send_window_end: "17:00:00",
        send_weekdays: [0, 1, 2, 3, 4],
      });
      
      if (!created || !created.id) {
        throw new Error("No campaign ID returned from API");
      }

      router.push(
        workspacePath(workspaceId, `/whatsapp-campaigns/${created.id}`),
      );
    } catch (err) {
      toast.error(err?.message || "Failed to create WhatsApp campaign");
      setCreating(false);
    }
  }, [canManage, workspaceId, creating, router]);

  const duplicateSequence = useCallback(
    async (row) => {
      if (!canManage || !workspaceId || !row?.id) return;
      setActionBusyId(row.id);
      try {
        const clone = await apiClient.duplicateEmailSequence(
          workspaceId,
          row.id,
        );
        toast.success("Campaign duplicated as draft");
        await mutateSequences();
        if (clone?.id) {
          router.push(
            workspacePath(
              workspaceId,
              `/email-campaigns/sequences/${clone.id}`,
            ),
          );
        }
      } catch (err) {
        toast.error(err?.message || "Failed to duplicate");
      } finally {
        setActionBusyId(null);
      }
    },
    [canManage, workspaceId, mutateSequences, router],
  );

  const duplicateWhatsAppCampaign = useCallback(
    async (row) => {
      if (!canManage || !workspaceId || !row?.id) return;
      setActionBusyId(row.id);
      try {
        const clone = await apiClient.duplicateWhatsAppCampaign(
          workspaceId,
          row.id,
        );
        toast.success("Campaign duplicated as draft");
        await mutateWhatsapp();
        if (clone?.id) {
          router.push(
            workspacePath(workspaceId, `/whatsapp-campaigns/${clone.id}`),
          );
        }
      } catch (err) {
        toast.error(err?.message || "Failed to duplicate");
      } finally {
        setActionBusyId(null);
      }
    },
    [canManage, workspaceId, mutateWhatsapp, router],
  );

  const duplicateLinkedInSequence = useCallback(
    async (row) => {
      if (!canManage || !workspaceId || !row?.id) return;
      setActionBusyId(row.id);
      try {
        const clone = await apiClient.duplicateLinkedInSequence(
          workspaceId,
          row.id,
        );
        toast.success("Campaign duplicated as draft");
        await mutateLinkedin();
        if (clone?.id) {
          router.push(
            workspacePath(
              workspaceId,
              `/linkedin-campaigns/sequences/${clone.id}`,
            ),
          );
        }
      } catch (err) {
        toast.error(err?.message || "Failed to duplicate");
      } finally {
        setActionBusyId(null);
      }
    },
    [canManage, workspaceId, mutateLinkedin, router],
  );

  const runConfirmAction = useCallback(async () => {
    if (!confirmAction || !workspaceId) return;
    const { type, row } = confirmAction;
    setActionBusyId(row.id);
    try {
      if (type === "delete-sequence") {
        await apiClient.deleteEmailSequence(workspaceId, row.id);
        toast.success("Campaign deleted");
        await mutateSequences();
      } else if (type === "archive-sequence") {
        await apiClient.archiveEmailSequence(workspaceId, row.id);
        toast.success("Campaign archived");
        await mutateSequences();
      } else if (type === "delete-broadcast") {
        await apiClient.deleteEmailCampaign(workspaceId, row.id);
        toast.success("Legacy send deleted");
        await mutateCampaigns();
      } else if (type === "delete-whatsapp-campaign") {
        await apiClient.deleteWhatsAppCampaign(workspaceId, row.id);
        toast.success("Campaign deleted");
        await mutateWhatsapp();
      } else if (type === "archive-whatsapp-campaign") {
        await apiClient.archiveWhatsAppCampaign(workspaceId, row.id);
        toast.success("Campaign archived");
        await mutateWhatsapp();
      }
      setConfirmAction(null);
    } catch (err) {
      toast.error(err?.message || "Failed to update");
    } finally {
      setActionBusyId(null);
    }
  }, [confirmAction, workspaceId, mutateSequences, mutateCampaigns, mutateWhatsapp]);

  useEffect(() => {
    const { mailbox } = router.query;
    if (mailbox === "connected") toast.success("Mailbox connected");
    if (mailbox === "error") toast.error("Failed to connect mailbox");
  }, [router.query.mailbox]);

  useEffect(() => {
    setTitle("Campaigns");
  }, [setTitle]);

  useEffect(() => {
    if (!campaignsEnabled || !workspaceId) return;
    setActions(
      <div className="flex items-center gap-2">
        {activeTab !== "linkedin" && (
          <Button variant="outline" size="sm" asChild>
            <Link
              href={workspacePath(workspaceId, "/email-campaigns/logs")}
              className="flex items-center gap-1"
            >
              <BarChart3 className="h-4 w-4 mr-1" />
              Send logs
            </Link>
          </Button>
        )}
        {canManage && (activeTab === "sequences" || activeTab === "whatsapp" || activeTab === "linkedin" || activeTab === "combined") ? (
          <Button
            type="button"
            className="h-9 shrink-0 rounded-lg px-4 text-sm"
            disabled={creating}
            onClick={() => {
              if (activeTab === "whatsapp") createWhatsAppCampaign();
              else if (activeTab === "linkedin") router.push(workspacePath(workspaceId, "/linkedin-campaigns/sequences/create"));
              else if (activeTab === "combined") router.push(workspacePath(workspaceId, "/campaigns/combined/create"));
              else createSequence();
            }}
          >
            {creating ? "Creating…" : "New campaign"}
          </Button>
        ) : null}
      </div>,
    );
    return () => setActions(null);
  }, [
    campaignsEnabled,
    workspaceId,
    canManage,
    setActions,
    activeTab,
    creating,
    createSequence,
    createWhatsAppCampaign,
    duplicateWhatsAppCampaign,
  ]);

  useEffect(() => {
    return () => clearHeader();
  }, [clearHeader]);

  const billingBlocked =
    campaignsError?.status === 403 ||
    sequencesError?.status === 403 ||
    (SHOW_CAMPAIGNS_TRANSACTIONAL_TAB && automationsError?.status === 403) ||
    (billingLoaded && !hasEmailCampaigns());

  const togglePause = async (item) => {
    if (!canManage || !item?.can_pause) return;
    const nextPaused = item.status === "active";
    setPausingId(item.id);
    try {
      await apiClient.pauseOutreachAutomation(workspaceId, {
        id: item.id,
        paused: nextPaused,
      });
      toast.success(
        nextPaused
          ? "Transactional email paused"
          : "Transactional email resumed",
      );
      mutateAutomations();
    } catch (err) {
      toast.error(err?.message || "Failed to update");
    } finally {
      setPausingId(null);
    }
  };

  if (!campaignsEnabled) {
    return <EmailCampaignsDisabledRedirect workspaceId={workspaceId} />;
  }

  if (!workspaceId) {
    return <InlineLoader />;
  }

  if (billingLoading && !billingLoaded) {
    return <InlineLoader />;
  }

  if (billingBlocked) {
    return (
      <PlanUpgradePanel
        workspaceId={workspaceId}
        title="Campaigns"
        description="Campaigns are available on Team plans. Upgrade to connect your mailbox and send outreach."
      />
    );
  }

  const loadingOutbound = loadingSequences;
  const showTabBar = TABS.length > 1;
  const showEmptyCampaigns =
    !loadingOutbound && sequenceRows.length === 0 && activeTab === "sequences";
  const confirmBusy = Boolean(
    confirmAction && actionBusyId === confirmAction.row?.id,
  );

  return (
    <div className="space-y-6 p-6 max-w-6xl mx-auto">
      {/* <div>
        <p className="text-sm text-muted-foreground">
          Campaigns are your GTM outreach — trigger drips or list / audience
          sends. Choose how it starts in the builder. Confirmations and
          reminders are configured on events and forms.
        </p>
      </div> */}

      {showTabBar ? (
        <SettingsPillTabs tabs={TABS} activeId={activeTab} onChange={setTab} />
      ) : null}

      {SHOW_CAMPAIGNS_TRANSACTIONAL_TAB && activeTab === "transactional" && (
        <SettingsEntityTableShell>
          <TableHeader>
            <TableRow>
              <SettingsEntityTableHead>Name</SettingsEntityTableHead>
              <SettingsEntityTableHead>Trigger</SettingsEntityTableHead>
              <SettingsEntityTableHead>Scope</SettingsEntityTableHead>
              <SettingsEntityTableHead>Status</SettingsEntityTableHead>
              <SettingsEntityTableHead>Updated</SettingsEntityTableHead>
              <SettingsEntityTableHead className="text-right">
                Actions
              </SettingsEntityTableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {loadingAutomations ? (
              <SettingsEntityEmptyRow colSpan={6} message="Loading..." />
            ) : automations.length === 0 ? (
              <SettingsEntityEmptyRow
                colSpan={6}
                message="No transactional emails yet. Configure registration, reminders, form thank-you, or follow-ups on events and forms — they show up here."
              />
            ) : (
              automations.map((a) => (
                <TableRow key={a.id} className="hover:bg-muted/50">
                  <SettingsEntityTableCell>
                    <div className="font-medium text-gray-900">{a.name}</div>
                    {a.description ? (
                      <div className="text-xs text-muted-foreground mt-0.5 line-clamp-1">
                        {a.description}
                      </div>
                    ) : null}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell className="capitalize text-sm">
                    {String(a.trigger || "").replace(/_/g, " ")}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell className="text-sm">
                    {a.scope_label || "—"}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    <StatusPill status={a.status} />
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {formatSettingsDateTime(a.updated_at)}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell className="text-right">
                    <div
                      className="inline-flex items-center gap-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {canManage && a.can_pause ? (
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          disabled={pausingId === a.id}
                          onClick={() => togglePause(a)}
                        >
                          {a.status === "active" ? "Pause" : "Resume"}
                        </Button>
                      ) : null}
                      <Button type="button" variant="ghost" size="sm" asChild>
                        <Link
                          href={workspacePath(
                            workspaceId,
                            a.manage_path ||
                              "/email-campaigns?tab=transactional",
                          )}
                        >
                          Manage
                        </Link>
                      </Button>
                    </div>
                  </SettingsEntityTableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </SettingsEntityTableShell>
      )}

      {activeTab === "sequences" &&
        (showEmptyCampaigns ? (
          <CampaignsEmptyState />
        ) : (
          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow>
                <SettingsEntityTableHead>Name</SettingsEntityTableHead>
                <SettingsEntityTableHead>Status</SettingsEntityTableHead>
                <SettingsEntityTableHead>Starts</SettingsEntityTableHead>
                <SettingsEntityTableHead>Progress</SettingsEntityTableHead>
                <SettingsEntityTableHead>Updated</SettingsEntityTableHead>
                {canManage ? (
                  <SettingsEntityTableHead className="text-right">
                    Actions
                  </SettingsEntityTableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loadingOutbound ? (
                <SettingsEntityEmptyRow
                  colSpan={canManage ? 6 : 5}
                  message="Loading..."
                />
              ) : (
                sequenceRows.map((row) => (
                  <TableRow
                    key={row.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() =>
                      router.push(workspacePath(workspaceId, row.href))
                    }
                  >
                    <SettingsEntityTableCell>
                      <div className="font-medium text-gray-900">
                        {row.name}
                      </div>
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      <StatusPill status={row.status} />
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="text-sm">
                      {row.start}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="text-sm text-muted-foreground">
                      {row.metric} {row.metricLabel}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      {formatSettingsDateTime(row.updated_at)}
                    </SettingsEntityTableCell>
                    {canManage ? (
                      <SettingsEntityTableCell className="text-right">
                        <div
                          className="inline-flex"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0"
                                disabled={actionBusyId === row.id}
                              >
                                <MoreHorizontal className="h-4 w-4" />
                                <span className="sr-only">Actions</span>
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onClick={() => duplicateSequence(row)}
                              >
                                <Copy className="mr-2 h-4 w-4" />
                                Duplicate
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={
                                  row.status === "active" ||
                                  row.status === "archived"
                                }
                                title={
                                  row.status === "active"
                                    ? "Pause before archiving"
                                    : undefined
                                }
                                onClick={() => {
                                  if (
                                    row.status === "active" ||
                                    row.status === "archived"
                                  ) {
                                    return;
                                  }
                                  setConfirmAction({
                                    type: "archive-sequence",
                                    row,
                                  });
                                }}
                              >
                                <Archive className="mr-2 h-4 w-4" />
                                Archive
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={row.status === "active"}
                                className={
                                  row.status === "active"
                                    ? undefined
                                    : "text-red-600 focus:text-red-600"
                                }
                                title={
                                  row.status === "active"
                                    ? "Pause or archive before deleting"
                                    : undefined
                                }
                                onClick={() => {
                                  if (row.status === "active") return;
                                  setConfirmAction({
                                    type: "delete-sequence",
                                    row,
                                  });
                                }}
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </SettingsEntityTableCell>
                    ) : null}
                  </TableRow>
                ))
              )}
            </TableBody>
          </SettingsEntityTableShell>
        ))}

      {activeTab === "whatsapp" &&
        (whatsappRows.length === 0 && !loadingWhatsapp ? (
          <CampaignsEmptyState />
        ) : (
          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow>
                <SettingsEntityTableHead>Name</SettingsEntityTableHead>
                <SettingsEntityTableHead>Status</SettingsEntityTableHead>
                <SettingsEntityTableHead>Starts</SettingsEntityTableHead>
                <SettingsEntityTableHead>Progress</SettingsEntityTableHead>
                <SettingsEntityTableHead>Updated</SettingsEntityTableHead>
                {canManage ? (
                  <SettingsEntityTableHead className="text-right">
                    Actions
                  </SettingsEntityTableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loadingWhatsapp ? (
                <SettingsEntityEmptyRow
                  colSpan={canManage ? 6 : 5}
                  message="Loading..."
                />
              ) : (
                whatsappRows.map((row) => (
                  <TableRow
                    key={row.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() =>
                      router.push(workspacePath(workspaceId, row.href))
                    }
                  >
                    <SettingsEntityTableCell>
                      <div className="font-medium text-gray-900">
                        {row.name}
                      </div>
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      <StatusPill status={row.status} />
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="text-sm">
                      {row.start}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="text-sm text-muted-foreground">
                      {row.metric} {row.metricLabel}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      {formatSettingsDateTime(row.updated_at)}
                    </SettingsEntityTableCell>
                    {canManage ? (
                      <SettingsEntityTableCell className="text-right">
                        <div
                          className="inline-flex"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0"
                                disabled={actionBusyId === row.id}
                              >
                                <MoreHorizontal className="h-4 w-4" />
                                <span className="sr-only">Actions</span>
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onClick={() => duplicateWhatsAppCampaign(row)}
                              >
                                <Copy className="mr-2 h-4 w-4" />
                                Duplicate
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={
                                  row.status === "active" ||
                                  row.status === "archived"
                                }
                                title={
                                  row.status === "active"
                                    ? "Pause before archiving"
                                    : undefined
                                }
                                onClick={() => {
                                  if (
                                    row.status === "active" ||
                                    row.status === "archived"
                                  ) {
                                    return;
                                  }
                                  setConfirmAction({
                                    type: "archive-whatsapp-campaign",
                                    row,
                                  });
                                }}
                              >
                                <Archive className="mr-2 h-4 w-4" />
                                Archive
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={row.status === "active"}
                                className={
                                  row.status === "active"
                                    ? undefined
                                    : "text-red-600 focus:text-red-600"
                                }
                                title={
                                  row.status === "active"
                                    ? "Pause or archive before deleting"
                                    : undefined
                                }
                                onClick={() => {
                                  if (row.status === "active") return;
                                  setConfirmAction({
                                    type: "delete-whatsapp-campaign",
                                    row,
                                  });
                                }}
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </SettingsEntityTableCell>
                    ) : null}
                  </TableRow>
                ))
              )}
            </TableBody>
          </SettingsEntityTableShell>
        ))}

      {activeTab === "linkedin" &&
        (!loadingLinkedin && linkedinRows.length === 0 ? (
          <CampaignsEmptyState />
        ) : (
          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow>
                <SettingsEntityTableHead>Name</SettingsEntityTableHead>
                <SettingsEntityTableHead>Status</SettingsEntityTableHead>
                <SettingsEntityTableHead>Starts</SettingsEntityTableHead>
                <SettingsEntityTableHead>Progress</SettingsEntityTableHead>
                <SettingsEntityTableHead>Updated</SettingsEntityTableHead>
                {canManage ? (
                  <SettingsEntityTableHead className="text-right">
                    Actions
                  </SettingsEntityTableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loadingLinkedin ? (
                <SettingsEntityEmptyRow
                  colSpan={canManage ? 6 : 5}
                  message="Loading..."
                />
              ) : (
                linkedinRows.map((row) => (
                  <TableRow
                    key={row.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() =>
                      router.push(workspacePath(workspaceId, row.href))
                    }
                  >
                    <SettingsEntityTableCell>
                      <div className="font-medium text-gray-900">
                        {row.name}
                      </div>
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      <StatusPill status={row.status} />
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="text-sm">
                      {row.start}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="text-sm text-muted-foreground">
                      {row.metric} {row.metricLabel}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      {formatSettingsDateTime(row.updated_at)}
                    </SettingsEntityTableCell>
                    {canManage ? (
                      <SettingsEntityTableCell className="text-right">
                        <div
                          className="inline-flex"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0"
                                disabled={actionBusyId === row.id}
                              >
                                <MoreHorizontal className="h-4 w-4" />
                                <span className="sr-only">Actions</span>
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onClick={() => duplicateLinkedInSequence(row)}
                              >
                                <Copy className="mr-2 h-4 w-4" />
                                Duplicate
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={row.status === "active"}
                                className={
                                  row.status === "active"
                                    ? undefined
                                    : "text-red-600 focus:text-red-600"
                                }
                                title={
                                  row.status === "active"
                                    ? "Pause or archive before deleting"
                                    : undefined
                                }
                                onClick={async () => {
                                  if (row.status === "active") return;
                                  if (!confirm(`Delete campaign "${row.name}"?`)) return;
                                  setActionBusyId(row.id);
                                  try {
                                    await apiClient.delete(
                                      `/v1/${workspaceId}/linkedin-sequences/${row.id}/`,
                                    );
                                    mutateLinkedin();
                                    toast.success("Campaign deleted");
                                  } catch (err: any) {
                                    toast.error(err?.message || "Failed to delete");
                                  } finally {
                                    setActionBusyId(null);
                                  }
                                }}
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </SettingsEntityTableCell>
                    ) : null}
                  </TableRow>
                ))
              )}
            </TableBody>
          </SettingsEntityTableShell>
        ))}

      {activeTab === "combined" &&
        (!loadingLinkedin && combinedRows.length === 0 ? (
          <CampaignsEmptyState />
        ) : (
          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow>
                <SettingsEntityTableHead>Name</SettingsEntityTableHead>
                <SettingsEntityTableHead>Status</SettingsEntityTableHead>
                <SettingsEntityTableHead>Channels</SettingsEntityTableHead>
                <SettingsEntityTableHead>Starts</SettingsEntityTableHead>
                <SettingsEntityTableHead>Progress</SettingsEntityTableHead>
                <SettingsEntityTableHead>Updated</SettingsEntityTableHead>
                {canManage ? (
                  <SettingsEntityTableHead className="text-right">
                    Actions
                  </SettingsEntityTableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {loadingLinkedin ? (
                <SettingsEntityEmptyRow
                  colSpan={canManage ? 7 : 6}
                  message="Loading..."
                />
              ) : (
                combinedRows.map((row) => (
                  <TableRow
                    key={row.id}
                    className="cursor-pointer hover:bg-muted/50"
                    onClick={() =>
                      router.push(workspacePath(workspaceId, row.href))
                    }
                  >
                    <SettingsEntityTableCell>
                      <div className="font-medium text-gray-900">
                        {row.name}
                      </div>
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      <StatusPill status={row.status} />
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      <div className="flex items-center gap-1">
                        <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-extrabold bg-blue-100 text-blue-700">
                          <Mail className="h-2.5 w-2.5" /> EMAIL
                        </span>
                        <span className="inline-flex items-center gap-0.5 rounded px-1.5 py-0.5 text-[9px] font-extrabold bg-orange-100 text-orange-700">
                          <Linkedin className="h-2.5 w-2.5" /> LINKEDIN
                        </span>
                      </div>
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="text-sm">
                      {row.start}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell className="text-sm text-muted-foreground">
                      {row.metric} {row.metricLabel}
                    </SettingsEntityTableCell>
                    <SettingsEntityTableCell>
                      {formatSettingsDateTime(row.updated_at)}
                    </SettingsEntityTableCell>
                    {canManage ? (
                      <SettingsEntityTableCell className="text-right">
                        <div
                          className="inline-flex"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8 w-8 p-0"
                                disabled={actionBusyId === row.id}
                              >
                                <MoreHorizontal className="h-4 w-4" />
                                <span className="sr-only">Actions</span>
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end">
                              <DropdownMenuItem
                                onClick={() => duplicateLinkedInSequence(row)}
                              >
                                <Copy className="mr-2 h-4 w-4" />
                                Duplicate
                              </DropdownMenuItem>
                              <DropdownMenuItem
                                disabled={row.status === "active"}
                                className={
                                  row.status === "active"
                                    ? undefined
                                    : "text-red-600 focus:text-red-600"
                                }
                                title={
                                  row.status === "active"
                                    ? "Pause or archive before deleting"
                                    : undefined
                                }
                                onClick={async () => {
                                  if (row.status === "active") return;
                                  if (!confirm(`Delete campaign "${row.name}"?`)) return;
                                  setActionBusyId(row.id);
                                  try {
                                    await apiClient.delete(
                                      `/v1/${workspaceId}/linkedin-sequences/${row.id}/`,
                                    );
                                    mutateLinkedin();
                                    toast.success("Campaign deleted");
                                  } catch (err: any) {
                                    toast.error(err?.message || "Failed to delete");
                                  } finally {
                                    setActionBusyId(null);
                                  }
                                }}
                              >
                                <Trash2 className="mr-2 h-4 w-4" />
                                Delete
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </SettingsEntityTableCell>
                    ) : null}
                  </TableRow>
                ))
              )}
            </TableBody>
          </SettingsEntityTableShell>
        ))}

      {activeTab === "sequences" &&
      !loadingCampaigns &&
      legacyBroadcasts.length > 0 ? (
        <div className="space-y-3 pt-2">
          <div>
            <h2 className="text-sm font-semibold text-gray-900">
              Legacy one-time sends
            </h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Older broadcast sends are no longer used for new campaigns. You
              can delete them when they are not actively sending.
            </p>
          </div>
          <SettingsEntityTableShell>
            <TableHeader>
              <TableRow>
                <SettingsEntityTableHead>Name</SettingsEntityTableHead>
                <SettingsEntityTableHead>Status</SettingsEntityTableHead>
                <SettingsEntityTableHead>Sent</SettingsEntityTableHead>
                <SettingsEntityTableHead>Updated</SettingsEntityTableHead>
                {canManage ? (
                  <SettingsEntityTableHead className="text-right">
                    Actions
                  </SettingsEntityTableHead>
                ) : null}
              </TableRow>
            </TableHeader>
            <TableBody>
              {legacyBroadcasts.map((row) => (
                <TableRow key={row.id}>
                  <SettingsEntityTableCell>
                    <div className="font-medium text-gray-900">{row.name}</div>
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    <StatusPill status={row.status} />
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell className="text-sm text-muted-foreground">
                    {row.metric}
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {formatSettingsDateTime(row.updated_at)}
                  </SettingsEntityTableCell>
                  {canManage ? (
                    <SettingsEntityTableCell className="text-right">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="text-red-600"
                        disabled={
                          row.status === "sending" || actionBusyId === row.id
                        }
                        title={
                          row.status === "sending"
                            ? "Cancel the send before deleting"
                            : undefined
                        }
                        onClick={() =>
                          setConfirmAction({
                            type: "delete-broadcast",
                            row,
                          })
                        }
                      >
                        <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                        Delete
                      </Button>
                    </SettingsEntityTableCell>
                  ) : null}
                </TableRow>
              ))}
            </TableBody>
          </SettingsEntityTableShell>
        </div>
      ) : null}

      <AlertDialog
        open={Boolean(confirmAction)}
        onOpenChange={(open) => {
          if (!open && !confirmBusy) setConfirmAction(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {confirmAction?.type === "delete-broadcast"
                ? "Delete legacy send?"
                : confirmAction?.type === "archive-sequence"
                  ? "Archive campaign?"
                  : confirmAction?.type === "archive-whatsapp-campaign"
                    ? "Archive campaign?"
                    : "Delete campaign?"}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {confirmAction?.type === "delete-broadcast"
                ? `"${confirmAction?.row?.name || "This send"}" will be permanently removed.`
                : confirmAction?.type === "archive-sequence"
                  ? `"${confirmAction?.row?.name || "This campaign"}" will be archived and can no longer be activated. Duplicate it to start a new draft.`
                  : confirmAction?.type === "archive-whatsapp-campaign"
                    ? `"${confirmAction?.row?.name || "This campaign"}" will be archived and can no longer be activated. Duplicate it to start a new draft.`
                    : `"${confirmAction?.row?.name || "This campaign"}" and its steps will be permanently removed. Enrollments and send history for this campaign will also be deleted.`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={confirmBusy}>Cancel</AlertDialogCancel>
            <Button
              type="button"
              variant={
                confirmAction?.type === "archive-sequence" || confirmAction?.type === "archive-whatsapp-campaign"
                  ? "default"
                  : "destructive"
              }
              disabled={confirmBusy}
              onClick={runConfirmAction}
            >
              {confirmBusy
                ? confirmAction?.type === "archive-sequence" || confirmAction?.type === "archive-whatsapp-campaign"
                  ? "Archiving..."
                  : "Deleting..."
                : confirmAction?.type === "archive-sequence" || confirmAction?.type === "archive-whatsapp-campaign"
                  ? "Archive"
                  : "Delete"}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  );
}

export default function EmailCampaignsPage() {
  return (
    <MainLayout>
      <EmailCampaignsContent />
    </MainLayout>
  );
}

EmailCampaignsPage.getLayout = function getLayout(page) {
  return page;
};
