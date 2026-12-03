// @ts-nocheck
import { useMemo, useState, useEffect } from "react";
import useSWR from "swr";
import { SectionLoader } from "@/components/ui/loader";
import { HiOutlineArrowRight } from "react-icons/hi2";
import { UserAvatar } from "@/components/ui/user-avatar";
import apiClient from "@/lib/apiClient";
import { getDemoBookingActivityLog } from "@/lib/demoBookingsService";
import {
  mergeLeadFieldAliases,
  normalizeLeadApiResponse,
} from "@/lib/normalizeLeadApi";
import {
  format,
  formatDistanceToNow,
  isToday,
  isYesterday,
  isThisWeek,
  isThisMonth,
} from "date-fns";
import { cn } from "@/lib/utils";

function getPeriodLabel(date: Date) {
  if (isToday(date)) return "Today";
  if (isYesterday(date)) return "Yesterday";
  if (isThisWeek(date, { weekStartsOn: 1 })) return "This week";
  if (isThisMonth(date)) return "This month";
  return format(date, "MMMM yyyy");
}

function groupActivitiesByPeriod(activities) {
  const grouped = new Map();
  for (const activity of activities) {
    const date = new Date(activity.created_at);
    const label = getPeriodLabel(date);
    const existing = grouped.get(label) ?? [];
    existing.push(activity);
    grouped.set(label, existing);
  }
  const order = ["Today", "Yesterday", "This week", "This month"];
  const result = [];
  for (const label of order) {
    const items = grouped.get(label);
    if (items?.length) {
      result.push({ label, items });
      grouped.delete(label);
    }
  }
  for (const [label, items] of grouped) {
    result.push({ label, items });
  }
  return result;
}

function getActivityLabel(action) {
  const map = {
    demo_booking_created: "Meeting scheduled",
    demo_booking_updated: "Meeting updated",
    demo_booking_deleted: "Meeting removed",
    demo_booking_converted: "Converted to lead",
    demo_scheduled: "Meeting scheduled",
    lead_created: "Lead created",
    lead_updated: "Lead updated",
  };
  return map[action] || action?.replace(/_/g, " ") || "Activity";
}

function formatRelativeTime(iso) {
  try {
    return formatDistanceToNow(new Date(iso), { addSuffix: true });
  } catch {
    return "";
  }
}

function ActivityAvatar({ name, email, avatarUrl }) {
  if (!name && !email) {
    return (
      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-gray-100 text-[11px] font-semibold text-gray-500 ring-4 ring-white">
        ·
      </div>
    );
  }

  return (
    <UserAvatar
      name={name}
      email={email}
      toneSeed={email || name}
      src={avatarUrl}
      size="sm"
      className="h-8 w-8 shrink-0 text-[11px] ring-4 ring-white"
    />
  );
}

function formatActivityDetails(text) {
  if (!text) return "";
  return text
    .replace(/\blead created via ocr\b/gi, "Lead created via scanning event badge")
    .replace(/\blead was created via ocr\b/gi, "Lead was created via scanning event badge")
    .replace(/\bcreated via ocr\b/gi, "created via scanning event badge")
    .replace(/\bvia ocr\b/gi, "via scanning event badge");
}

function ActivitySummary({ activity }) {
  const actor = activity.created_by?.trim() || null;
  const rawDetails = activity.details?.trim();
  const details = formatActivityDetails(rawDetails);
  const fallback = getActivityLabel(activity.action);

  if (!actor) {
    return (
      <p className="text-sm leading-snug text-gray-700">
        {details || fallback}
      </p>
    );
  }

  if (details) {
    const lowerDetails = details.toLowerCase();
    const lowerActor = actor.toLowerCase();
    const startsWithActor = lowerDetails.startsWith(lowerActor);

    return (
      <p className="text-sm leading-snug text-gray-700">
        <span className="font-semibold text-gray-900">{actor}</span>
        {startsWithActor ? (
          <span>{details.slice(actor.length)}</span>
        ) : (
          <>
            {" "}
            <span>{details.charAt(0).toLowerCase() + details.slice(1)}</span>
          </>
        )}
      </p>
    );
  }

  return (
    <p className="text-sm leading-snug text-gray-700">
      <span className="font-semibold text-gray-900">{actor}</span>{" "}
      <span>{fallback.charAt(0).toLowerCase() + fallback.slice(1)}</span>
    </p>
  );
}

function ChangesPreview({ changes }) {
  const fields = Object.keys(changes || {});
  if (!fields.length) return null;

  return (
    <div className="mt-2 space-y-1.5">
      {fields.map((field) => {
        const change = changes[field];
        if (!change) return null;
        const oldVal = change.old ?? "—";
        const newVal = change.new ?? "—";
        if (oldVal === newVal) return null;
        return (
          <div
            key={field}
            className="rounded-md border border-[#e5e7eb] bg-gray-50/60 px-2.5 py-1.5 text-xs text-gray-600"
          >
            <span className="font-medium capitalize text-gray-500">
              {field.replace(/_/g, " ")}:
            </span>{" "}
            <span className="text-gray-400 line-through">{String(oldVal)}</span>
            <HiOutlineArrowRight className="mx-1 inline h-3 w-3 text-gray-400" />
            <span className="text-gray-800">{String(newVal)}</span>
          </div>
        );
      })}
    </div>
  );
}

export default function DemoBookingActivityLog({
  workspaceId,
  booking,
}) {
  const [activities, setActivities] = useState([]);
  const [loading, setLoading] = useState(true);

  const { data: leadData } = useSWR(
    workspaceId && booking?.lead_id
      ? `demo-activity-lead-${workspaceId}-${booking.lead_id}`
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

  const leadAvatarUrl = leadData?.avatar_url;
  const leadEmail = leadData?.email || booking?.lead_email;
  const leadName =
    leadData?.display_name ||
    booking?.lead_name ||
    [leadData?.first_name, leadData?.last_name].filter(Boolean).join(" ");

  useEffect(() => {
    if (!booking?.id) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const rows = await getDemoBookingActivityLog(workspaceId, booking);
        if (!cancelled) setActivities(rows);
      } catch {
        if (!cancelled) setActivities([]);
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [workspaceId, booking?.id, booking?.updated_at, booking?.lead_id]);

  const enrichedActivities = useMemo(() => {
    return activities.map((activity) => {
      const actor =
        activity.created_by?.trim() ||
        activity.created_by_email?.trim() ||
        leadName ||
        "System";
      const email = activity.created_by_email || leadEmail;
      const avatarUrl =
        activity.created_by_avatar_url ||
        leadAvatarUrl ||
        null;

      return {
        ...activity,
        created_by: actor,
        created_by_email: email,
        created_by_avatar_url: avatarUrl,
      };
    });
  }, [activities, leadAvatarUrl, leadEmail, leadName]);

  const groups = useMemo(
    () => groupActivitiesByPeriod(enrichedActivities),
    [enrichedActivities],
  );

  if (loading) {
    return (
      <div className="flex min-h-[min(420px,50vh)] flex-1 items-center justify-center">
        <SectionLoader className="py-0" />
      </div>
    );
  }

  if (!enrichedActivities.length) {
    return (
      <div className="flex min-h-[min(420px,50vh)] flex-1 flex-col items-center justify-center px-4 py-16 text-center">
        <p className="text-sm font-medium text-gray-900">No activity yet</p>
        <p className="mt-1 text-sm text-gray-500">
          Updates to this meeting will appear here.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col">
      {groups.map((group) => (
        <section key={group.label} className="mb-6 last:mb-0">
          <h4 className="mb-3 text-sm font-semibold text-gray-900">
            {group.label}
          </h4>

          <ol className="space-y-3">
            {group.items.map((activity) => {
              const hasChanges =
                activity.changes && Object.keys(activity.changes).length > 0;

              return (
                <li
                  key={activity.id}
                  className="flex items-start gap-3 rounded-xl border border-[#e5e7eb] bg-white px-4 py-4 sm:px-5"
                >
                  <ActivityAvatar
                    name={activity.created_by}
                    email={activity.created_by_email}
                    avatarUrl={activity.created_by_avatar_url}
                  />

                  <div className="min-w-0 flex-1 pt-0.5">
                    <div className="flex items-start justify-between gap-4">
                      <div className="min-w-0 flex-1">
                        <ActivitySummary activity={activity} />
                      </div>
                      <time
                        className="shrink-0 whitespace-nowrap text-xs text-gray-400"
                        dateTime={activity.created_at}
                        title={
                          activity.created_at
                            ? format(new Date(activity.created_at), "PPpp")
                            : undefined
                        }
                      >
                        {formatRelativeTime(activity.created_at)}
                      </time>
                    </div>

                    {hasChanges ? (
                      <ChangesPreview changes={activity.changes} />
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ol>
        </section>
      ))}
    </div>
  );
}
