import { useState, useEffect } from "react";
import { format } from "date-fns";
import {
  HiOutlineCalendar,
  HiOutlineLink,
  HiOutlinePencil,
  HiOutlinePlus,
  HiOutlineTrash,
} from "react-icons/hi2";
import { SectionLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import { SortDropdown } from "@/components/ui/sort-dropdown";
import { LEAD_DEMOS_SORT_OPTIONS } from "@/lib/demo-bookings-sort-options";
import apiClient from "@/lib/apiClient";
import { deleteDemoBooking, toastExternalSyncWarnings } from "@/lib/demoBookingsService";
import { getDemoModeLabel } from "@/lib/demo-meeting-modes";
import {
  demoMeetingStatusLabel,
  demoMeetingStatusPillClass,
} from "@/lib/demoMeetingStatus";
import ScheduleDemoModal from "./schedule-demo-modal";
import toast from "react-hot-toast";
import { mutate as mutateSWR } from "swr";

interface DemoBooking {
  id: string;
  event_name?: string;
  lead_name: string;
  lead_email: string;
  start_time: string;
  end_time: string;
  mode?: string;
  meeting_link?: string;
  status?: string;
  notes?: string;
  lead_id?: string | null;
  workspace_event?: { id: string; name?: string | null } | null;
}

interface LeadDemosProps {
  lead: any;
  workspaceId: string;
  permissions?: {
    canCreate?: boolean;
    canEdit?: boolean;
    canView?: boolean;
    canDelete?: boolean;
  };
  meetingsLabel?: boolean;
}

function statusBadgeClass(status?: string): string {
  return demoMeetingStatusPillClass(status);
}

function formatStatus(status?: string): string {
  return demoMeetingStatusLabel(status);
}

function formatDemoWhen(start: string, end?: string): string {
  const startDate = new Date(start);
  if (Number.isNaN(startDate.getTime())) return "";
  const datePart = format(startDate, "d MMM yyyy");
  const startTime = format(startDate, "HH:mm");
  if (!end) return `${datePart} · ${startTime}`;
  const endDate = new Date(end);
  if (Number.isNaN(endDate.getTime())) return `${datePart} · ${startTime}`;
  return `${datePart} · ${startTime} – ${format(endDate, "HH:mm")}`;
}

export default function LeadDemos({
  lead,
  workspaceId,
  permissions,
  meetingsLabel = false,
}: LeadDemosProps) {
  const [demos, setDemos] = useState<DemoBooking[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [ordering, setOrdering] = useState("-start_time");
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [editingDemo, setEditingDemo] = useState<DemoBooking | null>(null);

  const openScheduleNew = () => {
    setEditingDemo(null);
    setIsModalOpen(true);
  };

  const openEdit = (demo: DemoBooking) => {
    setEditingDemo(demo);
    setIsModalOpen(true);
  };

  const closeModal = () => {
    setIsModalOpen(false);
    setEditingDemo(null);
  };

  useEffect(() => {
    if (lead?.id && workspaceId) {
      fetchDemos();
    }
  }, [lead?.id, workspaceId, ordering]);

  const fetchDemos = async () => {
    try {
      setLoading(true);
      setError(null);
      const body = await apiClient.get(`/v1/demo-bookings/`, {
        params: {
          workspace_id: workspaceId,
          lead_id: lead.id,
          page_size: 100,
          ordering,
        },
      });
      const results = Array.isArray(body?.results) ? body.results : [];
      setDemos(results);
    } catch (err) {
      console.error("Failed to fetch demos:", err);
      setError("Failed to load demos");
      setDemos([]);
    } finally {
      setLoading(false);
    }
  };

  const deleteDemo = async (demoId: string) => {
    try {
      const res = await deleteDemoBooking(demoId, workspaceId);
      toastExternalSyncWarnings(toast, res);
      fetchDemos();
    } catch (err) {
      console.error("Failed to delete demo:", err);
    }
  };

  const modal = (
    <ScheduleDemoModal
      isOpen={isModalOpen}
      onClose={closeModal}
      lead={lead}
      workspaceId={workspaceId}
      onSuccess={() => {
        void fetchDemos();
        // The tab badge ("Demo 1") reads its own SWR key — refresh it too.
        void mutateSWR(`lead-tab-demos-${workspaceId}-${lead.id}`);
      }}
      editingBooking={editingDemo}
    />
  );

  if (loading) {
    return (
      <div className="flex min-h-[min(420px,50vh)] flex-1 items-center justify-center">
        <SectionLoader />
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-[min(420px,50vh)] flex-1 items-center justify-center px-4">
        <div className="w-full max-w-3xl rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-800">
          {error}
        </div>
      </div>
    );
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="mx-auto flex max-w-5xl w-full flex-1 flex-col">
      <div className="mb-4 flex items-center justify-between gap-3">
        <p className="text-sm text-gray-500">
          {demos.length === 0
            ? meetingsLabel
              ? "No meetings scheduled"
              : "No demos scheduled"
            : meetingsLabel
              ? `${demos.length} meeting${demos.length === 1 ? "" : "s"}`
              : `${demos.length} demo${demos.length === 1 ? "" : "s"}`}
        </p>
        <div className="flex items-center gap-2">
          {demos.length > 0 ? (
            <SortDropdown
              variant="outline"
              ordering={ordering}
              options={LEAD_DEMOS_SORT_OPTIONS}
              onOrderingChange={setOrdering}
              triggerClassName="h-8 gap-1.5 border-gray-200"
            />
          ) : null}
          {permissions?.canCreate ? (
            <Button size="sm" onClick={openScheduleNew} className="gap-1.5">
              <HiOutlinePlus className="h-4 w-4" />
              {meetingsLabel ? "Schedule meeting" : "Schedule demo"}
            </Button>
          ) : null}
        </div>
      </div>

      {modal}

      {demos.length === 0 ? (
        <div className="rounded-lg border border-dashed border-gray-200 bg-white py-12 text-center">
          <p className="text-sm text-gray-500">
            {meetingsLabel
              ? "Schedule a meeting with this contact."
              : "Schedule a product demo with this lead."}
          </p>
          {permissions?.canCreate ? (
            <div className="mt-4 flex items-center justify-center gap-2">
              <Button
                variant="outline"
                size="sm"
                onClick={openScheduleNew}
                className="gap-1.5 border-gray-200"
              >
                <HiOutlinePlus className="h-4 w-4" />
                {meetingsLabel ? "Schedule meeting" : "Schedule demo"}
              </Button>
            </div>
          ) : null}
        </div>
      ) : (
        <ul className="divide-y divide-gray-100 overflow-hidden rounded-lg border border-gray-200 bg-white">
          {demos.map((demo) => {
            const title = demo.event_name?.trim() || (meetingsLabel ? "Meeting" : "Demo session");
            const when = formatDemoWhen(demo.start_time, demo.end_time);
            const mode = getDemoModeLabel(demo.mode);

            return (
              <li
                key={demo.id}
                className="group flex items-start justify-between gap-4 px-4 py-4 transition-colors hover:bg-gray-50/80"
              >
                <div className="min-w-0 flex-1 space-y-1.5">
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h4 className="truncate text-sm font-medium text-gray-900">
                      {title}
                    </h4>
                    <span className={statusBadgeClass(demo.status)}>
                      {formatStatus(demo.status)}
                    </span>
                    <span className="text-xs text-gray-400">{mode}</span>
                  </div>

                  {when ? (
                    <p className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm text-gray-600">
                      <span className="inline-flex items-center gap-1.5">
                        <HiOutlineCalendar className="h-3.5 w-3.5 text-gray-400" />
                        {when}
                      </span>
                    </p>
                  ) : null}

                  {demo.meeting_link ? (
                    <a
                      href={demo.meeting_link}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1.5 text-sm text-blue-600 hover:underline"
                    >
                      <HiOutlineLink className="h-3.5 w-3.5 shrink-0" />
                      Join meeting
                    </a>
                  ) : null}

                  {demo.notes ? (
                    <p className="line-clamp-2 text-sm text-gray-500">{demo.notes}</p>
                  ) : null}
                </div>

                <div className="flex shrink-0 items-center gap-0.5 opacity-0 transition-opacity group-hover:opacity-100">
                  {permissions?.canEdit ? (
                    <button
                      type="button"
                      onClick={() => openEdit(demo)}
                      className="rounded p-1.5 text-gray-400 hover:bg-gray-100 hover:text-gray-700"
                      aria-label={meetingsLabel ? "Edit meeting" : "Edit demo"}
                    >
                      <HiOutlinePencil className="h-4 w-4" />
                    </button>
                  ) : null}
                  {permissions?.canDelete ? (
                    <button
                      type="button"
                      onClick={() => deleteDemo(demo.id)}
                      className="rounded p-1.5 text-gray-400 hover:bg-red-50 hover:text-red-600"
                      aria-label={meetingsLabel ? "Delete meeting" : "Delete demo"}
                    >
                      <HiOutlineTrash className="h-4 w-4" />
                    </button>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      )}
      </div>
    </div>
  );
}
