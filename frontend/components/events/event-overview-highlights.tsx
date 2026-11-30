import type { IconType } from "react-icons";
import {
  HiOutlineCalendarDays,
  HiOutlineChartBar,
  HiOutlineCurrencyDollar,
  HiOutlineUserGroup,
} from "react-icons/hi2";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import { formatMoneyCompact } from "@/lib/formatMoney";
import { recordDetailCardClass } from "@/lib/record-detail-ui";
import { isOwnedEvent } from "@/lib/eventCreateFlow";

function HighlightTile({
  label,
  value,
  subtitle,
  icon: Icon,
}: {
  label: string;
  value: string;
  subtitle?: string;
  icon: IconType;
}) {
  return (
    <div className={cn(recordDetailCardClass, "px-3.5 py-3")}>
      <div className="flex items-start justify-between gap-2">
        <p className="text-xs font-medium text-gray-500 dark:text-gray-400">{label}</p>
        <Icon className="h-3.5 w-3.5 shrink-0 text-gray-400 dark:text-gray-500" aria-hidden />
      </div>
      <p className="mt-1.5 text-lg font-semibold tabular-nums text-gray-900 dark:text-gray-100">
        {value}
      </p>
      {subtitle ? (
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">{subtitle}</p>
      ) : null}
    </div>
  );
}

interface EventOverviewHighlightsProps {
  event: any;
  workspaceId: string;
}

export default function EventOverviewHighlights({
  event,
  workspaceId,
}: EventOverviewHighlightsProps) {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceCurrency = userData?.active_workspace?.currency || "USD";

  const showCheckinStats = isOwnedEvent(event);

  const { data: audienceStats } = useSWR(
    workspaceId && event?.id
      ? ["event-lead-audience-stats", workspaceId, event.id]
      : null,
    () =>
      apiClient.get(
        `/v1/${workspaceId}/events/${event.id}/lead-audience-stats/`,
      ),
  );

  const { data: checkinStats } = useSWR(
    showCheckinStats && workspaceId && event?.id
      ? ["event-checkin-stats", workspaceId, event.id]
      : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/events/${event.id}/checkin-stats/`),
  );

  const audienceSubtitle =
    audienceStats &&
    (audienceStats.new_attendees > 0 || audienceStats.returning_attendees > 0)
      ? `${audienceStats.new_attendees} new · ${audienceStats.returning_attendees} returning`
      : undefined;

  const checkinSubtitle =
    showCheckinStats &&
    checkinStats &&
    checkinStats.registered_count > 0
      ? `${checkinStats.registered_checked_in_count} / ${checkinStats.registered_count} checked in`
      : undefined;

  const duplicateLeads = audienceStats?.duplicate_leads ?? 0;
  const duplicateSubtitle =
    duplicateLeads > 0
      ? `${duplicateLeads} duplicate${duplicateLeads === 1 ? "" : "s"} not counted`
      : undefined;

  const leadsSubtitle = [checkinSubtitle || audienceSubtitle, duplicateSubtitle]
    .filter(Boolean)
    .join(" · ") || undefined;

  const leadsValue =
    audienceStats?.total_attendees != null
      ? String(audienceStats.total_attendees)
      : String(event?.actual_leads ?? 0);

  return (
    <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
      <HighlightTile
        label="Leads captured"
        value={leadsValue}
        subtitle={leadsSubtitle}
        icon={HiOutlineUserGroup}
      />
      <HighlightTile
        label="Demo bookings"
        value={String(event?.actual_demo_bookings ?? 0)}
        icon={HiOutlineCalendarDays}
      />
      <HighlightTile
        label="Revenue influenced"
        value={formatMoneyCompact(
          event?.actual_revenue || 0,
          workspaceCurrency,
        )}
        icon={HiOutlineCurrencyDollar}
      />
      <HighlightTile
        label="ROI"
        value={`${event?.roi_percentage ?? event?.roi ?? 0}%`}
        icon={HiOutlineChartBar}
      />
    </div>
  );
}
