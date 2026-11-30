// @ts-nocheck
import Link from "next/link";
import useSWR from "swr";
import type { ReactNode } from "react";
import type { IconType } from "react-icons";
import {
  HiOutlineBriefcase,
  HiOutlineBuildingOffice2,
  HiOutlineCalendarDays,
  HiOutlineClock,
  HiOutlineGlobeAlt,
  HiOutlinePhone,
  HiOutlineUser,
  HiOutlineVideoCamera,
} from "react-icons/hi2";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  EventMetricGrid,
  EventMetricTile,
} from "@/components/events/event-tab-ui";
import { DEMO_BOOKING_DETAIL_SECTION, demoBookingLinkedEventName } from "@/lib/demo-booking-detail-ui";
import { getDemoModeLabel } from "@/lib/demo-meeting-modes";
import { workspacePath } from "@/lib/workspacePath";
import apiClient from "@/lib/apiClient";
import {
  mergeLeadFieldAliases,
  normalizeLeadApiResponse,
} from "@/lib/normalizeLeadApi";
import { cn } from "@/lib/utils";
import { format, parseISO } from "date-fns";
import {
  HiOutlineClock as DurationIcon,
  HiOutlineLink,
  HiOutlineTag,
} from "react-icons/hi2";
import { ExternalLink } from "lucide-react";
import DemoBookingOverviewNotesPreview from "@/components/demo-bookings/demo-booking-overview-notes-preview";
import DemoStatusRecordSelect from "@/components/demo-bookings/demo-status-record-select";
import { updateDemoBooking, toastExternalSyncWarnings } from "@/lib/demoBookingsService";
import toast from "react-hot-toast";

function OverviewCard({
  title,
  children,
  className,
}: {
  title: string;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div className={cn(DEMO_BOOKING_DETAIL_SECTION, "flex flex-col", className)}>
      <div className="border-b border-[#e5e7eb] px-4 py-3">
        <h3 className="text-sm font-semibold text-gray-900">{title}</h3>
      </div>
      <div className="flex flex-1 flex-col">{children}</div>
    </div>
  );
}

function InfoRow({
  icon: Icon,
  label,
  value,
  href,
  valueClassName,
}: {
  icon: IconType;
  label: string;
  value?: ReactNode;
  href?: string;
  valueClassName?: string;
}) {
  const empty = value === null || value === undefined || value === "";
  const display = empty ? "—" : value;

  return (
    <div className="flex items-start gap-3 border-b border-[#e5e7eb] px-4 py-3 last:border-b-0">
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-gray-50">
        <Icon className="h-4 w-4 text-gray-400" aria-hidden />
      </div>
      <div className="min-w-0 flex-1">
        <p className="text-[11px] font-medium uppercase tracking-wide text-gray-400">
          {label}
        </p>
        {href && !empty ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className={cn(
              "mt-0.5 inline-flex items-center gap-1 text-sm font-medium text-[#8061FF] hover:underline",
              valueClassName,
            )}
          >
            {display}
            <ExternalLink className="h-3.5 w-3.5 shrink-0" />
          </a>
        ) : (
          <p
            className={cn(
              "mt-0.5 truncate text-sm text-gray-900",
              empty && "text-gray-400",
              valueClassName,
            )}
          >
            {display}
          </p>
        )}
      </div>
    </div>
  );
}


export default function DemoBookingDetailOverview({
  booking,
  workspaceId,
  canEdit = false,
  onBookingUpdate,
  hideSalesRep = false,
}) {
  const { data: leadData } = useSWR(
    workspaceId && booking?.lead_id
      ? `demo-overview-lead-${workspaceId}-${booking.lead_id}`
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

  if (!booking) return null;

  const patchStatus = async (next) => {
    try {
      const res = await updateDemoBooking(
        booking.id,
        { status: next },
        workspaceId,
      );
      onBookingUpdate?.({ ...booking, status: next });
      toast.success("Saved");
      toastExternalSyncWarnings(toast, res);
    } catch (err) {
      toast.error(err?.message || "Failed to save");
      throw err;
    }
  };

  let durationMins = 0;
  let demoDateLabel = "—";
  let demoTimeRange = "—";

  if (booking.start_time) {
    try {
      const start = parseISO(booking.start_time);
      demoDateLabel = format(start, "EEEE, d MMM yyyy");
      const startTime = format(start, "h:mm a");
      if (booking.end_time) {
        const end = parseISO(booking.end_time);
        demoTimeRange = `${startTime} – ${format(end, "h:mm a")}`;
        const ms = end.getTime() - start.getTime();
        if (ms > 0) durationMins = Math.round(ms / 60000);
      } else {
        demoTimeRange = startTime;
      }
    } catch {
      /* ignore */
    }
  }

  const leadName =
    leadData?.display_name ||
    booking.lead_name ||
    [leadData?.first_name, leadData?.last_name].filter(Boolean).join(" ") ||
    "—";

  const leadEmail = leadData?.email || booking.lead_email;
  const company = leadData?.company || booking.company;
  const phone = leadData?.phone;
  const jobTitle =
    typeof leadData?.job_title === "string"
      ? leadData.job_title.trim()
      : "";

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <EventMetricGrid columns={4}>
        <EventMetricTile
          label="Status"
          icon={HiOutlineTag}
          valueClassName="text-sm font-medium leading-snug"
          value={
            <DemoStatusRecordSelect
              status={booking.status}
              canEdit={canEdit}
              onSave={patchStatus}
            />
          }
        />
        <EventMetricTile
          label="Duration"
          icon={DurationIcon}
          valueClassName="text-sm font-semibold leading-snug"
          value={durationMins ? `${durationMins} min` : "—"}
        />
        <EventMetricTile
          label="Source"
          icon={HiOutlineUser}
          valueClassName="text-sm font-semibold capitalize leading-snug"
          value={booking.source || "—"}
        />
        <EventMetricTile
          label="Conversion"
          icon={HiOutlineLink}
          valueClassName="text-sm font-semibold leading-snug"
          value={
            booking.converted_to_lead || booking.lead_id
              ? "Converted to lead"
              : "Not converted"
          }
        />
      </EventMetricGrid>

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2 lg:items-stretch">
        <OverviewCard title="Lead">
          <div className="flex items-center gap-3 border-b border-[#e5e7eb] bg-gray-50/50 px-4 py-4">
            <UserAvatar
              name={leadName}
              email={leadEmail}
              src={leadData?.avatar_url}
              size="lg"
              className="shrink-0"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-gray-900">
                {leadName}
              </p>
              {leadEmail ? (
                <p className="truncate text-xs text-gray-500">{leadEmail}</p>
              ) : null}
              {booking.lead_id ? (
                <Link
                  href={workspacePath(workspaceId, `/leads/${booking.lead_id}`)}
                  className="mt-1.5 inline-flex text-xs font-medium text-[#8061FF] hover:underline"
                >
                  Open lead profile →
                </Link>
              ) : null}
            </div>
          </div>
          <InfoRow icon={HiOutlineBuildingOffice2} label="Company" value={company} />
          <InfoRow icon={HiOutlinePhone} label="Phone" value={phone} />
          {jobTitle ? (
            <InfoRow icon={HiOutlineBriefcase} label="Job title" value={jobTitle} />
          ) : null}
        </OverviewCard>

        <OverviewCard title="Schedule">
          <div className="flex items-center gap-3 border-b border-[#e5e7eb] bg-gray-50/50 px-4 py-4">
            <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#8061FF]/10">
              <HiOutlineCalendarDays className="h-5 w-5 text-[#8061FF]" />
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-gray-900">
                {demoDateLabel}
              </p>
              <p className="mt-0.5 truncate text-xs text-gray-500">
                {demoTimeRange}
                {durationMins ? ` · ${durationMins} min` : ""}
                {booking.timezone ? ` · ${booking.timezone}` : ""}
              </p>
            </div>
            {durationMins > 0 ? (
              <span className="shrink-0 rounded-full border border-[#e5e7eb] bg-white px-2.5 py-1 text-xs font-medium tabular-nums text-gray-700">
                {durationMins}m
              </span>
            ) : null}
          </div>
          <InfoRow
            icon={HiOutlineClock}
            label="Demo time"
            value={
              booking.start_time
                ? format(parseISO(booking.start_time), "d MMM yyyy · h:mm a")
                : null
            }
          />
          <InfoRow icon={HiOutlineGlobeAlt} label="Timezone" value={booking.timezone} />
          <InfoRow
            icon={HiOutlineVideoCamera}
            label="Mode"
            value={getDemoModeLabel(booking.mode)}
          />
          {hideSalesRep ? null : (
            <InfoRow icon={HiOutlineUser} label="Sales rep" value={booking.sales_rep} />
          )}
        </OverviewCard>
      </div>

      <OverviewCard title="Booking details">
        <InfoRow
          icon={HiOutlineTag}
          label="Event"
          value={demoBookingLinkedEventName(booking)}
        />
        <InfoRow
          icon={HiOutlineLink}
          label="Meeting link"
          value={booking.meeting_link ? "Join meeting" : null}
          href={booking.meeting_link || undefined}
        />
        <InfoRow
          icon={HiOutlineCalendarDays}
          label="Created"
          value={
            booking.created_at
              ? format(parseISO(booking.created_at), "d MMM yyyy · h:mm a")
              : null
          }
        />
        <InfoRow
          icon={HiOutlineClock}
          label="Last updated"
          value={
            booking.updated_at
              ? format(parseISO(booking.updated_at), "d MMM yyyy · h:mm a")
              : null
          }
        />
      </OverviewCard>

      <DemoBookingOverviewNotesPreview
        workspaceId={workspaceId}
        bookingId={booking.id}
        canEdit={canEdit}
      />
    </div>
  );
}
