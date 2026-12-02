// @ts-nocheck
import { useState, useEffect } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { ArrowRight, Pencil, Trash2 } from "lucide-react";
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
  recordDetailTabContentClass,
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
      toast.error("Failed to load demo booking");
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
      setTitle(loading ? "Loading…" : "Demo booking");
      setSubtitle(null);
      setActions(null);
      return;
    }

    setTitle(booking.lead_name || booking.lead_email || "Demo booking");
    setSubtitle(
      <span className="text-sm font-medium uppercase tracking-wider text-gray-500">
        {demoBookingDetailTabLabel(activeTab)}
      </span>,
    );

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
            Convert to lead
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
            aria-label="Delete demo booking"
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
    toast.success("Demo booking deleted");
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
        <p className="text-sm text-gray-500">Demo booking not found.</p>
        <Button
          variant="outline"
          onClick={() => navigateToRecordList(router)}
        >
          Back to bookings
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
        title="Delete this demo booking?"
        description={`"${booking.lead_name || booking.event_name || "This booking"}" will be permanently removed.`}
        confirmText="Delete booking"
      />

      <div className="flex h-full min-h-0 flex-col bg-white">
        <DemoBookingDetailTabs
          activeTab={activeTab}
          workspaceId={workspaceId}
          booking={booking}
          onChange={setActiveTab}
        />

        <div
          className={cn(
            "flex min-h-0 min-w-0 flex-1 flex-col",
            recordDetailBgClass,
            activeTab === "overview" && "lg:flex-row",
          )}
          style={{ backgroundColor: RECORD_DETAIL_BG }}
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

          <div className="flex min-h-0 min-w-0 flex-1 flex-col">
            <div className={recordDetailTabContentClass(activeTab)}>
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
