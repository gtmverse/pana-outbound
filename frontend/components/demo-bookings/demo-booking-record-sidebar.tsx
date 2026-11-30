// @ts-nocheck
import type { ReactNode } from "react";
import { useMemo } from "react";
import type { IconType } from "react-icons";
import {
  HiOutlineAtSymbol,
  HiOutlineBriefcase,
  HiOutlineBuildingOffice2,
  HiOutlineCalendarDays,
  HiOutlineLink,
  HiOutlineDocumentText,
  HiOutlineMapPin,
  HiOutlinePhone,
  HiOutlineTag,
  HiOutlineUser,
  HiOutlineVideoCamera,
} from "react-icons/hi2";
import Link from "next/link";
import useSWR from "swr";
import { UserAvatar } from "@/components/ui/user-avatar";
import EditableRecordValue from "@/components/leads/editable-record-value";
import EventRecordMultiline from "@/components/events/event-record-multiline";
import EventRecordSelect from "@/components/events/event-record-select";
import SalesRepRecordSelect from "@/components/demo-bookings/sales-rep-record-select";
import DemoStatusRecordSelect from "@/components/demo-bookings/demo-status-record-select";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { getDemoModeLabel } from "@/lib/demo-meeting-modes";
import { updateDemoBooking, toastExternalSyncWarnings } from "@/lib/demoBookingsService";
import { demoBookingLinkedEventName } from "@/lib/demo-booking-detail-ui";
import {
  mergeLeadFieldAliases,
  normalizeLeadApiResponse,
} from "@/lib/normalizeLeadApi";
import { leadSourceLabel } from "@/lib/leadSource";
import { statusLabel, statusPillClass } from "@/lib/lead-statuses";
import { useLeadStatuses } from "@/hooks/useLeadStatuses";
import {
  demoMeetingStatusLabel,
  demoMeetingStatusPillClass,
} from "@/lib/demoMeetingStatus";
import {
  RecordSidebarDetailsTitle,
  RecordSidebarShell,
} from "@/components/record-sidebar-shell";
import { cn } from "@/lib/utils";
import { format, parseISO } from "date-fns";
import toast from "react-hot-toast";

function RecordDetailText({
  value,
  empty = "—",
  className,
  asLink,
  href,
}: {
  value?: string | null;
  empty?: string;
  className?: string;
  asLink?: boolean;
  href?: string;
}) {
  const text = typeof value === "string" ? value.trim() : "";
  if (!text) {
    return <span className="text-gray-400">{empty}</span>;
  }

  if (asLink && href) {
    return (
      <a
        href={href}
        className={cn(
          "block min-w-0 truncate text-sm text-[#8061FF] hover:underline",
          className,
        )}
        title={text}
      >
        {text}
      </a>
    );
  }

  return (
    <span
      className={cn("block min-w-0 truncate text-sm text-gray-900", className)}
      title={text}
    >
      {text}
    </span>
  );
}

function normalizeJobTitle(value: unknown): string {
  if (typeof value !== "string") return "";
  const trimmed = value.trim().replace(/\s+/g, " ");
  if (!trimmed) return "";
  const words = trimmed.split(" ");
  if (words.length >= 4 && words.length % 2 === 0) {
    const mid = words.length / 2;
    const first = words.slice(0, mid).join(" ");
    const second = words.slice(mid).join(" ");
    if (first === second) return first;
  }
  return trimmed;
}

function normalizeTelHref(phone: string) {
  const trimmed = phone.trim();
  if (!trimmed) return "";
  return `tel:${trimmed.replace(/\s/g, "")}`;
}

function RecordDetailRow({
  icon: Icon,
  label,
  children,
  valueClassName,
}: {
  icon: IconType;
  label: string;
  children: ReactNode;
  valueClassName?: string;
}) {
  return (
    <div className="grid grid-cols-[1rem_6.75rem_minmax(0,1fr)] items-start gap-x-2 py-1">
      <Icon className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
      <span className="truncate pt-0.5 text-sm text-gray-500" title={label}>
        {label}
      </span>
      <div className={cn("min-w-0 text-sm text-gray-900", valueClassName)}>
        {children}
      </div>
    </div>
  );
}

function DemoStatusBadge({ status }: { status?: string }) {
  return (
    <span className={demoMeetingStatusPillClass(status)}>
      {demoMeetingStatusLabel(status)}
    </span>
  );
}

function formatWhen(start?: string, end?: string) {
  if (!start) return "—";
  try {
    const s = parseISO(start);
    const startStr = format(s, "d MMM yyyy · h:mm a");
    if (!end) return startStr;
    const e = parseISO(end);
    return `${startStr} – ${format(e, "h:mm a")}`;
  } catch {
    return start;
  }
}

export default function DemoBookingRecordSidebar({
  booking,
  workspaceId,
  canEdit = false,
  onBookingUpdate,
  hideSalesRep = false,
}) {
  const { statusMap } = useLeadStatuses(workspaceId);

  const { data: leadData } = useSWR(
    workspaceId && booking?.lead_id
      ? `demo-booking-lead-${workspaceId}-${booking.lead_id}`
      : null,
    async () => {
      const resp = await apiClient.get(
        `/v1/${workspaceId}/leads/${booking.lead_id}/`,
      );
      const raw = normalizeLeadApiResponse(resp) ?? resp;
      return mergeLeadFieldAliases(
        (raw && typeof raw === "object" ? raw : {}) as Record<string, unknown>,
      );
    },
  );

  const { data: eventsData, isLoading: eventsLoading } = useSWR(
    workspaceId ? `demo-booking-events-${workspaceId}` : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/events/`, {
        params: { page_size: 500 },
      }),
  );

  const eventOptions = useMemo(() => {
    const rows = Array.isArray(eventsData)
      ? eventsData
      : eventsData?.results || [];
    return rows.map((ev: { id: string; name?: string }) => ({
      value: String(ev.id),
      label: ev.name || "Event",
    }));
  }, [eventsData]);

  if (!booking) return null;

  const displayName = booking.lead_name || booking.lead_email || "Demo booking";
  const leadPill = leadData?.status
    ? statusPillClass(leadData.status, statusMap)
    : null;

  const patchBooking = async (payload: Record<string, unknown>) => {
    try {
      const res = await updateDemoBooking(booking.id, payload, workspaceId);
      onBookingUpdate?.({ ...booking, ...payload });
      toast.success("Saved");
      toastExternalSyncWarnings(toast, res);
    } catch (err: any) {
      toast.error(err?.message || "Failed to save");
      throw err;
    }
  };

  const eventDisplay = demoBookingLinkedEventName(booking);
  const workspaceEventId = booking.workspace_event?.id
    ? String(booking.workspace_event.id)
    : null;
  const jobTitle = normalizeJobTitle(leadData?.job_title);
  const leadEmail = leadData?.email || booking.lead_email;
  const leadPhone = leadData?.phone;
  const leadName =
    leadData?.first_name || leadData?.last_name
      ? `${leadData.first_name || ""} ${leadData.last_name || ""}`.trim()
      : leadData?.display_name || booking.lead_name || "—";

  return (
    <RecordSidebarShell className="lg:overflow-y-auto">
      <div className="flex min-h-10 items-center gap-3 border-b border-[rgb(242,239,237)] px-4 pb-2 pt-[7px]">
        <UserAvatar
          name={displayName}
          email={booking.lead_email}
          toneSeed={`${booking.lead_name || ""}|${booking.lead_email || ""}`}
          size="lg"
          className="shrink-0"
        />
        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h2 className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-900">
              {displayName}
            </h2>
            <DemoStatusBadge status={booking.status} />
          </div>
          {booking.lead_email ? (
            <p className="mt-0.5 truncate text-xs text-gray-500">
              {booking.lead_email}
            </p>
          ) : null}
        </div>
      </div>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-3">
        <RecordSidebarDetailsTitle />
        <div>
          <RecordDetailRow icon={HiOutlineTag} label="Status">
            <DemoStatusRecordSelect
              status={booking.status}
              canEdit={canEdit}
              onSave={(next) => patchBooking({ status: next })}
            />
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineCalendarDays} label="Demo time">
            <RecordDetailText
              value={formatWhen(booking.start_time, booking.end_time)}
              empty="—"
              className="text-xs leading-snug"
            />
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineMapPin} label="Event">
            {canEdit ? (
              <EventRecordSelect
                value={workspaceEventId}
                displayLabel={eventDisplay}
                options={eventOptions}
                canEdit={canEdit}
                isLoading={eventsLoading}
                emptyLabel="No event"
                onSave={(next) =>
                  patchBooking({ workspace_event_id: next })
                }
              />
            ) : workspaceEventId ? (
              <Link
                href={workspacePath(workspaceId, `/${workspaceEventId}`)}
                className="block min-w-0 truncate text-sm text-[#8061FF] hover:underline"
                title={eventDisplay}
              >
                {eventDisplay}
              </Link>
            ) : eventDisplay ? (
              <RecordDetailText value={eventDisplay} />
            ) : (
              <span className="text-gray-400">—</span>
            )}
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineUser} label="Source">
            <RecordDetailText
              value={booking.source}
              className="capitalize"
            />
          </RecordDetailRow>

          <RecordDetailRow icon={HiOutlineVideoCamera} label="Mode">
            <RecordDetailText value={getDemoModeLabel(booking.mode)} />
          </RecordDetailRow>

          {hideSalesRep ? null : (
            <RecordDetailRow icon={HiOutlineUser} label="Sales rep">
              <SalesRepRecordSelect
                workspaceId={workspaceId}
                value={booking.sales_rep}
                canEdit={canEdit}
                onSave={(email) =>
                  patchBooking({ sales_rep: email ?? "" })
                }
              />
            </RecordDetailRow>
          )}

          {booking.meeting_link ? (
            <RecordDetailRow icon={HiOutlineLink} label="Meeting">
              <a
                href={booking.meeting_link}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[#8061FF] hover:underline"
              >
                Join meeting
              </a>
            </RecordDetailRow>
          ) : null}

          <RecordDetailRow icon={HiOutlineDocumentText} label="Notes">
            <EventRecordMultiline
              value={booking.notes || ""}
              canEdit={canEdit}
              isEmpty={!booking.notes}
              emptyLabel="Add notes…"
              onSave={(next) => patchBooking({ notes: next })}
            />
          </RecordDetailRow>
        </div>

        {(booking.lead_id || leadData) && (
          <>
            <div className="mb-1 mt-5 flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-gray-900">Lead</p>
              {booking.lead_id ? (
                <Link
                  href={workspacePath(workspaceId, `/leads/${booking.lead_id}`)}
                  className="text-xs font-medium text-[#8061FF] hover:underline"
                >
                  View lead →
                </Link>
              ) : null}
            </div>
            <div>
              {leadData ? (
                <>
                  <RecordDetailRow icon={HiOutlineUser} label="Name">
                    <RecordDetailText value={leadName} />
                  </RecordDetailRow>
                  <RecordDetailRow icon={HiOutlineAtSymbol} label="Email">
                    <RecordDetailText
                      value={leadEmail}
                      asLink={!!leadEmail}
                      href={leadEmail ? `mailto:${leadEmail}` : undefined}
                    />
                  </RecordDetailRow>
                  <RecordDetailRow icon={HiOutlinePhone} label="Phone">
                    <RecordDetailText
                      value={leadPhone}
                      asLink={!!leadPhone}
                      href={leadPhone ? normalizeTelHref(leadPhone) : undefined}
                    />
                  </RecordDetailRow>
                  <RecordDetailRow icon={HiOutlineBuildingOffice2} label="Company">
                    <RecordDetailText
                      value={leadData.company || booking.company}
                    />
                  </RecordDetailRow>
                  <RecordDetailRow icon={HiOutlineBriefcase} label="Job title">
                    <RecordDetailText value={jobTitle} />
                  </RecordDetailRow>
                  <RecordDetailRow icon={HiOutlineTag} label="Lead status">
                    {leadPill ? (
                      <span
                        className={cn(
                          "inline-flex rounded-full border px-2 py-0.5 text-xs font-medium",
                          leadPill.className,
                        )}
                        style={leadPill.style}
                      >
                        {statusLabel(leadData.status, statusMap)}
                      </span>
                    ) : (
                      "—"
                    )}
                  </RecordDetailRow>
                  <RecordDetailRow icon={HiOutlineUser} label="Source">
                    {leadSourceLabel(leadData.source, leadData.raw_payload) ||
                      "—"}
                  </RecordDetailRow>
                </>
              ) : (
                <>
                  <RecordDetailRow icon={HiOutlineAtSymbol} label="Email">
                    <RecordDetailText
                      value={booking.lead_email}
                      asLink={!!booking.lead_email}
                      href={
                        booking.lead_email
                          ? `mailto:${booking.lead_email}`
                          : undefined
                      }
                    />
                  </RecordDetailRow>
                  <RecordDetailRow icon={HiOutlineBuildingOffice2} label="Company">
                    <RecordDetailText value={booking.company} />
                  </RecordDetailRow>
                </>
              )}
            </div>
          </>
        )}
      </div>
    </RecordSidebarShell>
  );
}
