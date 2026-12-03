// @ts-nocheck
import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { ArrowLeft, ArrowRight, CalendarClock, Pencil, Trash2, Video } from "lucide-react";
import { AgentAvatar } from "@/components/outbound/agents";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import toast from "react-hot-toast";
import { useHeader } from "@/lib/HeaderContext";
import { usePermissions } from "@/lib/permissions";
import {
  getDemoBooking,
  deleteDemoBooking,
  toastExternalSyncWarnings,
} from "@/lib/demoBookingsService";
import {
  demoBookingDetailTabLabel,
  DEMO_BOOKING_HEADER_BTN_OUTLINE,
  DEMO_BOOKING_HEADER_BTN_ICON,
  DEMO_BOOKING_HEADER_ICON,
  type DemoBookingDetailTabId,
} from "@/lib/demo-booking-detail-ui";
import DemoBookingRecordSidebar from "@/components/demo-bookings/demo-booking-record-sidebar";
import DemoBookingDetailTabs from "@/components/demo-bookings/demo-booking-detail-tabs";
import DemoBookingDetailOverview from "@/components/demo-bookings/demo-booking-detail-overview";
import DemoBookingActivityLog from "@/components/demo-bookings/demo-booking-activity-log";
import ScheduleDemoModal from "@/components/leads/schedule-demo-modal";
import {
  RECORD_DETAIL_BG,
  navigateToRecordList,
  recordDetailBgClass,
} from "@/lib/record-detail-ui";
import { cn } from "@/lib/utils";
import { getPlanSegmentFromMe } from "@/lib/authConfig";

export default function DemoBookingDetailPage() {
  const router = useRouter();
  const { id, tab } = router.query;
  const bookingId = Array.isArray(id) ? id[0] : id;

  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const isIndividualPlan = getPlanSegmentFromMe(userData) === "individual";
  const rawRouteWs = router.query.workspaceId;
  const pathWorkspaceId =
    typeof rawRouteWs === "string"
      ? rawRouteWs
      : Array.isArray(rawRouteWs)
        ? rawRouteWs[0]
        : undefined;
  const workspaceId = pathWorkspaceId || userData?.active_workspace?.id;

  const { canEdit, canDelete } = usePermissions(workspaceId);
  const canEditDemo = canEdit("demo");
  const canDeleteDemo = canDelete("demo");

  const [booking, setBooking] = useState(null);
  const [loading, setLoading] = useState(true);
  const [editOpen, setEditOpen] = useState(false);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [converting, setConverting] = useState(false);
  const [activeTab, setActiveTab] = useState<DemoBookingDetailTabId>(
    tab === "activity" ? "activity" : "overview",
  );

  const { setTitle, setSubtitle, setActions, clearHeader } = useHeader();

  const fetchBooking = async () => {
    if (!bookingId) return;
    setLoading(true);
    try {
      const data = await getDemoBooking(bookingId, workspaceId);
      setBooking(data);
    } catch {
      toast.error("Failed to load the meeting");
      setBooking(null);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (bookingId) fetchBooking();
  }, [bookingId]);

  useEffect(() => {
    if (tab === "activity") setActiveTab("activity");
    else if (tab === "overview") setActiveTab("overview");
  }, [tab]);

  useEffect(() => {
    if (loading || !booking) {
      setTitle(loading ? "Loading…" : "Meeting");
      setSubtitle(null);
      setActions(null);
      return;
    }

    // The page itself shows the name; keep the top bar short.
    setTitle("Meetings");
    setSubtitle(null);

    setActions(
      <div className="flex flex-wrap items-center gap-1.5">
        {!booking.converted_to_lead && !booking.lead_id && canEditDemo && (
          <Button
            size="sm"
            className="h-8 gap-1.5 rounded-lg px-3 text-xs font-medium"
            disabled={converting}
            onClick={handleConvertToLead}
          >
            <ArrowRight className={DEMO_BOOKING_HEADER_ICON} />
            Add to prospects
          </Button>
        )}
        {canEditDemo && (
          <Button
            variant="outline"
            size="sm"
            className={DEMO_BOOKING_HEADER_BTN_OUTLINE}
            onClick={() => setEditOpen(true)}
          >
            <Pencil className={DEMO_BOOKING_HEADER_ICON} />
            Edit
          </Button>
        )}
        {canDeleteDemo && (
          <Button
            type="button"
            variant="outline"
            className={DEMO_BOOKING_HEADER_BTN_ICON}
            onClick={() => setDeleteOpen(true)}
            aria-label="Delete meeting"
          >
            <Trash2 className={DEMO_BOOKING_HEADER_ICON} />
          </Button>
        )}
      </div>,
    );
  }, [
    loading,
    booking,
    activeTab,
    canEditDemo,
    canDeleteDemo,
    converting,
    setTitle,
    setSubtitle,
    setActions,
  ]);

  useEffect(() => () => clearHeader(), [clearHeader]);

  async function handleConvertToLead() {
    if (!workspaceId || !booking?.id) return;
    setConverting(true);
    try {
      const resp = await apiClient.post(
        `/v1/demo-bookings/${booking.id}/convert-to-lead/`,
        { workspace_id: workspaceId },
      );
      toast.success(resp?.message || "Converted to lead");
      await fetchBooking();
    } catch (e) {
      toast.error(e?.error || e?.message || "Failed to convert");
    } finally {
      setConverting(false);
    }
  }

  async function confirmDelete() {
    if (!booking?.id || !workspaceId) return;
    const res = await deleteDemoBooking(booking.id, workspaceId);
    toast.success("Meeting deleted");
    toastExternalSyncWarnings(toast, res);
    navigateToRecordList(router);
  }

  if (!workspaceId) return null;

  if (loading) {
    return (
      <div className="flex h-full min-h-0 flex-col bg-white">
        <div
          className={cn(
            "flex flex-1 items-center justify-center p-8",
            recordDetailBgClass,
          )}
          style={{ backgroundColor: RECORD_DETAIL_BG }}
        >
          <SectionLoader />
        </div>
      </div>
    );
  }

  if (!booking) {
    return (
      <div
        className={cn(
          "flex h-full flex-col items-center justify-center gap-3 p-8",
          recordDetailBgClass,
        )}
        style={{ backgroundColor: RECORD_DETAIL_BG }}
      >
        <p className="text-sm text-gray-500">Meeting not found.</p>
        <Button
          variant="outline"
          onClick={() => navigateToRecordList(router)}
        >
          Back to meetings
        </Button>
      </div>
    );
  }

  return (
    <>
      <DeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onConfirm={confirmDelete}
        title="Delete this meeting?"
        description={`"${booking.lead_name || booking.event_name || "This booking"}" will be permanently removed.`}
        confirmText="Delete meeting"
      />

      <div className="min-h-full bg-[#fbfbfc] pb-10 dark:bg-background">
        <div className="mx-auto w-full max-w-7xl px-4 pt-6 sm:px-8">
          <button
            type="button"
            onClick={() => navigateToRecordList(router)}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground transition-colors hover:text-gray-900 dark:hover:text-foreground"
          >
            <ArrowLeft className="h-3.5 w-3.5" /> Meetings
          </button>
          <div className="mt-3 flex flex-wrap items-center gap-4 rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm dark:border-border dark:bg-card">
            <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-indigo-500 via-violet-500 to-fuchsia-500 text-lg font-semibold text-white shadow-sm">
              {(booking.lead_name || booking.lead_email || "?").trim().charAt(0).toUpperCase()}
            </span>
            <div className="min-w-0 flex-1">
              <h1 className="truncate text-xl font-semibold tracking-tight text-gray-950 dark:text-foreground sm:text-2xl">
                {booking.lead_name || booking.lead_email || "Meeting"}
              </h1>
              <p className="mt-0.5 truncate text-sm text-muted-foreground">
                {[booking.company, booking.lead_name ? booking.lead_email : null].filter(Boolean).join(" · ") || "Prospect"}
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              {booking.start_time ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-indigo-50 px-3 py-1 text-xs font-medium text-indigo-700 dark:bg-indigo-950/40 dark:text-indigo-300">
                  <CalendarClock className="h-3.5 w-3.5" />
                  {new Date(booking.start_time).toLocaleString(undefined, {
                    weekday: "short",
                    month: "short",
                    day: "numeric",
                    hour: "numeric",
                    minute: "2-digit",
                  })}
                </span>
              ) : null}
              {booking.status ? (
                <span className="inline-flex items-center gap-1.5 rounded-full bg-gray-100 px-3 py-1 text-xs font-medium capitalize text-gray-700 dark:bg-muted dark:text-foreground">
                  <span
                    className={cn(
                      "h-1.5 w-1.5 rounded-full",
                      /cancel|no.?show/i.test(String(booking.status)) ? "bg-red-500" : /complete|done|held/i.test(String(booking.status)) ? "bg-sky-500" : "bg-emerald-500",
                    )}
                  />
                  {String(booking.status).replace(/_/g, " ")}
                </span>
              ) : null}
              {booking.meeting_link ? (
                <a
                  href={booking.meeting_link}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1.5 rounded-full bg-gray-900 px-3 py-1 text-xs font-medium text-white hover:bg-gray-700 dark:bg-white dark:text-gray-900"
                >
                  <Video className="h-3.5 w-3.5" /> Join
                </a>
              ) : null}
              <span className="inline-flex items-center gap-1.5 rounded-full bg-pink-50 px-2.5 py-1 text-xs font-medium text-pink-700 dark:bg-pink-950/30 dark:text-pink-300">
                <AgentAvatar id="echo" size="xs" /> Echo keeps this in sync
              </span>
            </div>
          </div>
        </div>
        <div className="mx-auto mt-4 w-full max-w-7xl px-4 sm:px-8">
        <div className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm dark:border-border dark:bg-card">
        <DemoBookingDetailTabs
          activeTab={activeTab}
          workspaceId={workspaceId}
          booking={booking}
          onChange={setActiveTab}
        />

        <div
          className={cn(
            "flex min-w-0 flex-col",
            recordDetailBgClass,
            activeTab === "overview" && "lg:flex-row lg:items-start",
          )}
        >
          {activeTab === "overview" ? (
            <DemoBookingRecordSidebar
              booking={booking}
              workspaceId={workspaceId}
              canEdit={canEditDemo}
              hideSalesRep={isIndividualPlan}
              onBookingUpdate={() => void fetchBooking()}
            />
          ) : null}

          <div className="min-w-0 flex-1">
            <div className={cn("py-6", activeTab === "overview" ? "px-6 lg:px-8" : "px-4")}>
              {activeTab === "overview" && (
                <DemoBookingDetailOverview
                  booking={booking}
                  workspaceId={workspaceId}
                  canEdit={canEditDemo}
                  hideSalesRep={isIndividualPlan}
                  onBookingUpdate={() => void fetchBooking()}
                />
              )}
              {activeTab === "activity" && (
                <DemoBookingActivityLog
                  workspaceId={workspaceId}
                  booking={booking}
                />
              )}
            </div>
          </div>
        </div>
        </div>
        </div>
      </div>

      <ScheduleDemoModal
        isOpen={editOpen}
        onClose={() => setEditOpen(false)}
        workspaceId={workspaceId}
        editingBooking={booking}
        onSuccess={() => {
          setEditOpen(false);
          fetchBooking();
        }}
      />
    </>
  );
}

DemoBookingDetailPage.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
