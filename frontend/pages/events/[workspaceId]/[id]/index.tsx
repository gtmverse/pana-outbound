import { useState, useEffect, useRef, useMemo, useCallback } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { Edit } from "lucide-react";
import { SectionLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import apiClient from "@/lib/apiClient";
import useSWR from "swr";
import toast from "react-hot-toast";
import EventOverview from "@/components/events/event-overview";
import EventCampaignHub from "@/components/events/event-campaign-hub";
import EventLeads from "@/components/events/event-leads";
import EventExpenses from "@/components/events/event-expenses";
import EventActivations from "@/components/events/event-activations";
import EventTasks from "@/components/events/tasks/event-tasks";
import EventAssets from "@/components/events/event-assets";
import EventPreEventSignals from "@/components/events/event-pre-event-signals";
import EventProspects from "@/components/events/prospects/event-prospects";
import { isEventProspectsUiEnabled } from "@/lib/icpProfilesFeature";
import EventActivityLog from "@/components/events/event-activity-log";
import EventQrGeneration from "@/components/events/event-qr-generation";
import EventAttendeeList from "@/components/events/hosting/event-attendee-list";
import EventRegistrationSettings from "@/components/events/hosting/event-registration-settings";
import EventExhibitors from "@/components/events/hosting/event-exhibitors";
import EventTickets from "@/components/events/hosting/event-tickets";
import { isOwnedEvent } from "@/lib/eventCreateFlow";
import EventRecordSidebar from "@/components/events/event-record-sidebar";
import EventDetailTabs, {
  eventDetailTabLabel,
  type EventDetailTabId,
} from "@/components/events/event-detail-tabs";
import { completeEvent, reopenEvent } from "@/lib/eventsService";
import { useHeader } from "@/lib/HeaderContext";
import { workspacePath } from "@/lib/workspacePath";
import { usePermissions } from "@/lib/permissions";
import { cn } from "@/lib/utils";
import { RECORD_DETAIL_BG, recordDetailBgClass, isEventRecordId } from "@/lib/record-detail-ui";

const VALID_TABS = new Set<EventDetailTabId>([
  "overview",
  "pre-event-signals",
  "prospects",
  "leads",
  "expenses",
  "activations",
  "tasks",
  "assets",
  "activity",
  "landing",
  "qr",
  "attendees",
  "check-in",
  "registration",
  "exhibitors",
  "tickets",
]);

function parseTabQuery(value: unknown): EventDetailTabId {
  // Pre-event signals now live inside Prospects; keep old links working.
  if (value === "pre-event-signals" && isEventProspectsUiEnabled()) return "prospects";
  // Attendance (check-in) is part of the Guests list now.
  if (value === "check-in") return "attendees";
  if (typeof value === "string" && VALID_TABS.has(value as EventDetailTabId)) {
    return value as EventDetailTabId;
  }
  return "overview";
}

export default function EventDetailPage() {
  const router = useRouter();
  const { id } = router.query;
  const eventId = Array.isArray(id) ? id[0] : id;
  const routeWorkspaceId =
    typeof router.query.workspaceId === "string"
      ? router.query.workspaceId
      : Array.isArray(router.query.workspaceId)
        ? router.query.workspaceId[0]
        : undefined;
  const [activeTab, setActiveTab] = useState<EventDetailTabId>("overview");
  const [event, setEvent] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  // Id of the event currently on screen; refreshing it again happens in the background.
  const loadedEventIdRef = useRef<string | null>(null);
  const [completeDialogOpen, setCompleteDialogOpen] = useState(false);
  const [statusBusy, setStatusBusy] = useState<string | null>(null);
  const prevTabRef = useRef(activeTab);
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

  const { canEdit, canView, buildScopedPermissions } = usePermissions(workspaceId);
  const canEditEvent = canEdit("event");
  const canViewEvent = canView("event");

  const eventLeadsPermissions = buildScopedPermissions("leads");
  const eventExpensesPermissions = buildScopedPermissions("expenses");
  const eventTasksPermissions = buildScopedPermissions("tasks");
  const eventAssetsPermissions = buildScopedPermissions("assets");

  const visibleTabIds = useMemo((): EventDetailTabId[] => {
    const tabs: EventDetailTabId[] = [];
    if (canViewEvent) {
      tabs.push("overview");
      // Hosting tools only exist for events the workspace runs itself.
      if (isOwnedEvent(event)) tabs.push("attendees", "registration", "tickets", "exhibitors");
      // Prospects includes signal scanning; the standalone screen is the fallback when it's off.
      tabs.push(isEventProspectsUiEnabled() ? "prospects" : "pre-event-signals");
      tabs.push("activations", "activity", "landing");
    }
    if (eventLeadsPermissions.canView) tabs.push("leads");
    if (eventExpensesPermissions.canView) tabs.push("expenses");
    if (eventTasksPermissions.canView) tabs.push("tasks");
    if (eventAssetsPermissions.canView) {
      tabs.push("assets", "qr");
    }
    return tabs.length ? tabs : ["overview"];
  }, [
    canViewEvent,
    event,
    eventLeadsPermissions.canView,
    eventExpensesPermissions.canView,
    eventTasksPermissions.canView,
    eventAssetsPermissions.canView,
  ]);

  const fetchEvent = useCallback(async () => {
    if (!router.isReady || !isEventRecordId(eventId) || !workspaceId) return;
    // Only show the full-page loader for a different event. Refreshing the same
    // event (e.g. after saving a setting) keeps the page mounted so tabs and
    // panels don't lose their state.
    const background = loadedEventIdRef.current === eventId;
    try {
      if (!background) setLoading(true);
      const response = await apiClient.get(`/v1/${workspaceId}/events/${eventId}/`);
      const eventData = response.data || response;
      setEvent(eventData);
      loadedEventIdRef.current = eventId;
    } catch (error) {
      console.error("Failed to fetch event:", error);
      if (!background) setEvent(null);
    } finally {
      setLoading(false);
    }
  }, [router.isReady, eventId, workspaceId]);

  useEffect(() => {
    if (!router.isReady || !eventId) return;
    if (isEventRecordId(eventId)) return;
    const ws = routeWorkspaceId || workspaceId;
    if (!ws) return;
    const dest =
      eventId === "settings"
        ? workspacePath(ws, "/settings/profile")
        : workspacePath(ws, `/${eventId}`);
    window.location.replace(dest);
  }, [router.isReady, eventId, routeWorkspaceId, workspaceId]);
  useEffect(() => {
    // Owned-event tabs depend on the event, so wait for it before falling back.
    if (!event) return;
    if (!visibleTabIds.includes(activeTab)) {
      const fallback = visibleTabIds[0] ?? "overview";
      setActiveTab(fallback);
      if (router.isReady && workspaceId && isEventRecordId(eventId)) {
        router.replace(
          {
            pathname: router.pathname,
            query: { ...router.query, tab: fallback },
          },
          undefined,
          { shallow: true },
        );
      }
    }
  }, [activeTab, visibleTabIds, router, workspaceId, eventId]);

  useEffect(() => {
    if (isEventRecordId(eventId) && workspaceId) {
      fetchEvent();
    }
  }, [eventId, workspaceId, fetchEvent]);

  useEffect(() => {
    if (router.query.tab) {
      setActiveTab(parseTabQuery(router.query.tab));
    }
  }, [router.query.tab]);

  useEffect(() => {
    if (
      prevTabRef.current !== activeTab &&
      (activeTab === "overview" || activeTab === "landing") &&
      isEventRecordId(eventId) &&
      workspaceId
    ) {
      fetchEvent();
    }
    prevTabRef.current = activeTab;
  }, [activeTab, eventId, workspaceId, fetchEvent]);

  useEffect(() => {
    if (!loading && event) {
      setTitle(event.name || "Event");
      setSubtitle(
        <span className="text-sm font-medium uppercase tracking-wider text-gray-500">
          {eventDetailTabLabel(activeTab)}
        </span>,
      );

      const statusKey = (event.status || "active").toLowerCase();
      const actions: React.ReactNode[] = [];

      if (canEditEvent) {
        if (statusKey === "active") {
          actions.push(
            <Button
              key="complete"
              disabled={!!statusBusy}
              onClick={() => setCompleteDialogOpen(true)}
            >
              {statusBusy === "complete" ? "Updating…" : "Mark as completed"}
            </Button>,
          );
        }
        if (statusKey === "completed") {
          actions.push(
            <Button
              key="reopen"
              variant="outline"
              className="border-gray-200"
              disabled={!!statusBusy}
              onClick={() =>
                runStatusAction("reopen", () =>
                  reopenEvent(workspaceId!, event.id),
                )
              }
            >
              {statusBusy === "reopen" ? "Working…" : "Reopen event"}
            </Button>,
          );
        }
        actions.push(
          <Button
            key="edit"
            variant="outline"
            onClick={() =>
              workspaceId &&
              router.push(workspacePath(workspaceId, `/${event.id}/edit`))
            }
            className="border-gray-200"
          >
            <Edit className="mr-2 h-4 w-4" />
            Edit event
          </Button>,
        );
      }

      setActions(actions.length > 0 ? <div className="flex items-center gap-2">{actions}</div> : null);
    } else if (loading) {
      setTitle("Loading...");
      setSubtitle(null);
      setActions(null);
    }
  }, [
    loading,
    event,
    activeTab,
    canEditEvent,
    statusBusy,
    workspaceId,
    router,
  ]);

  useEffect(() => {
    return () => {
      clearHeader();
    };
  }, [clearHeader]);

  const runStatusAction = async (
    key: string,
    fn: () => Promise<unknown>,
  ) => {
    try {
      setStatusBusy(key);
      const result = await fn();
      const updated =
        result &&
        typeof result === "object" &&
        ("event" in result
          ? (result as { event?: unknown }).event
          : (result as { data?: { event?: unknown } }).data?.event);
      if (updated) {
        setEvent(updated);
      } else {
        await fetchEvent();
      }
      toast.success("Event updated");
    } catch (e: unknown) {
      const msg = e instanceof Error ? e.message : "Something went wrong";
      toast.error(msg);
      // Status may have saved even if a side effect failed — resync UI.
      await fetchEvent();
    } finally {
      setStatusBusy(null);
    }
  };

  const handleTabChange = (tab: EventDetailTabId) => {
    setActiveTab(tab);
    if (workspaceId && id) {
      const query: Record<string, string> = {};
      if (tab !== "overview") query.tab = tab;
      void router.replace(
        {
          pathname: workspacePath(workspaceId, `/${id}`),
          query,
        },
        undefined,
        { shallow: true },
      );
    }
  };

  const openCampaignHub = (hub: "landing" | "form" | "emails" = "landing") => {
    setActiveTab("landing");
    if (workspaceId && id) {
      void router.replace(
        {
          pathname: workspacePath(workspaceId, `/${id}`),
          query: { tab: "landing", hub },
        },
        undefined,
        { shallow: true },
      );
    }
  };

  return (
    <>
      <div className="flex h-full min-h-0 flex-col bg-white dark:bg-background">
        {loading ? (
          <div
            className={cn(
              "flex flex-1 items-center justify-center p-8",
              recordDetailBgClass,
            )}
          >
            <SectionLoader />
          </div>
        ) : !event ? (
          <div
            className={cn(
              "flex flex-1 items-center justify-center p-8",
              recordDetailBgClass,
            )}
          >
            <div className="text-center">
              <p className="mb-4 text-gray-600 dark:text-gray-400">
                Event not found or failed to load
              </p>
              <button
                onClick={() =>
                  workspaceId &&
                  router.push(workspacePath(workspaceId, "/events"))
                }
                className="rounded-lg bg-primary px-4 py-2 text-primary-foreground hover:bg-primary/90"
              >
                Go Back to Events
              </button>
            </div>
          </div>
        ) : (
          <>
            <EventDetailTabs
              activeTab={activeTab}
              onChange={handleTabChange}
              visibleTabIds={visibleTabIds}
            />

            <div
              className={cn(
                "flex min-h-0 min-w-0 flex-1 flex-col",
                recordDetailBgClass,
                activeTab === "overview" && "lg:flex-row",
              )}
            >
              {activeTab === "overview" ? (
                <EventRecordSidebar
                  event={event}
                  workspaceId={workspaceId!}
                  eventId={event.id}
                  canEdit={canEditEvent}
                  onEventUpdate={setEvent}
                />
              ) : null}

              <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                <div
                  className={cn(
                    "flex-1 overflow-y-auto",
                    activeTab === "overview" ? "px-6 py-6" : "px-4 py-6",
                  )}
                >
                {activeTab === "overview" && (
                  <EventOverview
                    event={event}
                    workspaceId={workspaceId}
                    onEventUpdated={fetchEvent}
                    canEdit={canEditEvent}
                    onViewAllTasks={() => handleTabChange("tasks")}
                    onViewAllLeads={() => handleTabChange("leads")}
                    onViewAllExpenses={() => handleTabChange("expenses")}
                    onOpenCampaignHub={openCampaignHub}
                  />
                )}
                {activeTab === "landing" && (
                  <EventCampaignHub
                    event={event}
                    workspaceId={workspaceId}
                    workspaceSlug={userData?.active_workspace?.slug}
                    subdomainEnabled={
                      userData?.active_workspace?.subdomain_enabled !== false
                    }
                    onEventUpdated={fetchEvent}
                  />
                )}
                {activeTab === "pre-event-signals" && (
                  <EventPreEventSignals
                    eventId={event.id}
                    workspaceId={workspaceId}
                    eventStatus={event.status}
                    eventName={event.name}
                  />
                )}
                {activeTab === "prospects" && (
                  <EventProspects
                    event={event}
                    workspaceId={workspaceId}
                    canEdit={canEditEvent}
                    onEventUpdated={fetchEvent}
                  />
                )}
                {activeTab === "leads" && (
                  <EventLeads
                    eventId={event.id}
                    workspaceId={workspaceId}
                    event={event}
                    permissions={eventLeadsPermissions}
                  />
                )}
                {activeTab === "expenses" && (
                  <EventExpenses
                    eventId={event.id}
                    workspaceId={workspaceId}
                    event={event}
                    permissions={eventExpensesPermissions}
                  />
                )}
                {activeTab === "activations" && (
                  <EventActivations
                    eventId={event.id}
                    workspaceId={workspaceId}
                    event={event}
                    workspaceSlug={userData?.active_workspace?.slug}
                    subdomainEnabled={
                      userData?.active_workspace?.subdomain_enabled !== false
                    }
                    permissions={{
                      canCreate: canEditEvent,
                      canView: canViewEvent,
                      canEdit: canEditEvent,
                      canDelete: canEditEvent,
                    }}
                  />
                )}
                {activeTab === "tasks" && (
                  <EventTasks
                    eventId={event.id}
                    workspaceId={workspaceId}
                    permissions={eventTasksPermissions}
                  />
                )}
                {activeTab === "assets" && (
                  <EventAssets
                    eventId={event.id}
                    workspaceId={workspaceId}
                    permissions={eventAssetsPermissions}
                  />
                )}
                {activeTab === "activity" && (
                  <EventActivityLog
                    eventId={event.id}
                    workspaceId={workspaceId!}
                  />
                )}
                {activeTab === "attendees" && (
                  <EventAttendeeList
                    event={event}
                    workspaceId={workspaceId!}
                    canEdit={canEditEvent}
                    onOpenRegistrationSettings={() => handleTabChange("registration")}
                  />
                )}
                {activeTab === "registration" && (
                  <EventRegistrationSettings
                    event={event}
                    workspaceId={workspaceId!}
                    canEdit={canEditEvent}
                  />
                )}
                {activeTab === "tickets" && (
                  <EventTickets event={event} workspaceId={workspaceId!} canEdit={canEditEvent} />
                )}
                {activeTab === "exhibitors" && (
                  <EventExhibitors event={event} workspaceId={workspaceId!} canEdit={canEditEvent} />
                )}
                {activeTab === "qr" && (
                  <EventQrGeneration
                    event={event}
                    workspaceId={workspaceId!}
                    workspaceSlug={userData?.active_workspace?.slug}
                    subdomainEnabled={
                      userData?.active_workspace?.subdomain_enabled !== false
                    }
                    permissions={eventAssetsPermissions}
                    leadsPermissions={eventLeadsPermissions}
                  />
                )}
                </div>
              </div>
            </div>
          </>
        )}
      </div>

      <AlertDialog open={completeDialogOpen} onOpenChange={setCompleteDialogOpen}>
        <AlertDialogContent className="sm:rounded-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>Mark event as completed?</AlertDialogTitle>
            <AlertDialogDescription>
              This event will move to the Completed list. You can reopen it
              later if needed.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={statusBusy === "complete"}>
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              disabled={statusBusy === "complete"}
              onClick={() => {
                void runStatusAction("complete", () =>
                  completeEvent(workspaceId!, event!.id),
                );
                setCompleteDialogOpen(false);
              }}
            >
              {statusBusy === "complete" ? "Updating…" : "Mark as completed"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
}

EventDetailPage.getLayout = function getLayout(page: React.ReactElement) {
  return <MainLayout>{page}</MainLayout>;
};
