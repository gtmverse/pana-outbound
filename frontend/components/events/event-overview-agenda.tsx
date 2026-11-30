// @ts-nocheck
import Link from "next/link";
import { useState } from "react";
import useSWR from "swr";
import { Clock, MapPin, User } from "lucide-react";
import { HiOutlineQueueList } from "react-icons/hi2";
import { getEventAgenda } from "@/lib/eventAgendaService";
import { isOwnedEvent } from "@/lib/eventCreateFlow";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import {
  recordDetailCardClass,
  recordDetailCardHeaderClass,
} from "@/lib/record-detail-ui";

const SPEAKER_COLLAPSE_LIMIT = 3;
const SESSION_COLLAPSE_LIMIT = 3;

function ExpandToggle({ expanded, hiddenCount, onToggle }) {
  if (hiddenCount <= 0) return null;
  return (
    <button
      type="button"
      onClick={onToggle}
      className="mt-2 text-xs font-medium text-[#8061FF] hover:underline"
    >
      {expanded ? "Show less" : `Read more (${hiddenCount})`}
    </button>
  );
}

function countTotalSessions(days) {
  return days.reduce((sum, day) => sum + (day.sessions?.length || 0), 0);
}

function formatTime(value) {
  if (!value) return "";
  const parts = String(value).slice(0, 5).split(":");
  const hour = parseInt(parts[0], 10);
  if (Number.isNaN(hour)) return value;
  const minute = parts[1] || "00";
  const ampm = hour >= 12 ? "PM" : "AM";
  const h12 = hour % 12 || 12;
  return `${h12}:${minute} ${ampm}`;
}

function formatAgendaDate(value) {
  if (!value) return "";
  const parsed = new Date(`${String(value).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return String(value);
  return parsed.toLocaleDateString(undefined, {
    weekday: "long",
    month: "long",
    day: "numeric",
    year: "numeric",
  });
}

function OverviewSessionRow({ session }) {
  const timeLabel = [formatTime(session.start_time), formatTime(session.end_time)]
    .filter(Boolean)
    .join(" – ");

  return (
    <div className="rounded-lg border border-gray-100 bg-gray-50/40 px-3 py-2.5">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <p className="text-sm font-medium text-gray-900">{session.title}</p>
        {timeLabel ? (
          <span className="inline-flex items-center gap-1 text-xs text-gray-500">
            <Clock className="h-3 w-3 shrink-0" />
            {timeLabel}
          </span>
        ) : null}
      </div>
      {session.location ? (
        <p className="mt-1 inline-flex items-center gap-1 text-xs text-gray-500">
          <MapPin className="h-3 w-3 shrink-0" />
          {session.location}
        </p>
      ) : null}
      {session.speakers?.length > 0 ? (
        <ul className="mt-2 space-y-1 border-t border-gray-100 pt-2">
          {session.speakers.map((sp) => (
            <li key={sp.id} className="text-xs text-gray-600">
              <span className="font-medium text-gray-800">{sp.speaker_name}</span>
              {sp.talk_title ? (
                <span className="text-gray-500"> — {sp.talk_title}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function OverviewSpeakerCard({ speaker }) {
  return (
    <div className="flex gap-3 rounded-lg border border-gray-100 bg-gray-50/40 p-3">
      <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-200 text-gray-500">
        {speaker.image_url ? (
          <img
            src={speaker.image_url}
            alt=""
            className="h-full w-full object-cover"
          />
        ) : (
          <User className="h-4 w-4" aria-hidden />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-gray-900">
          {speaker.name}
        </p>
        {(speaker.position || speaker.company) && (
          <p className="mt-0.5 truncate text-xs text-gray-500">
            {[speaker.position, speaker.company].filter(Boolean).join(" · ")}
          </p>
        )}
      </div>
    </div>
  );
}

function OverviewSchedule({
  days,
  expanded,
  onToggleExpand,
  sessionLimit = SESSION_COLLAPSE_LIMIT,
}) {
  const totalSessions = countTotalSessions(days);
  const shouldCollapse = totalSessions > sessionLimit;
  let sessionsShown = 0;

  return (
    <div>
      <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">
        Schedule
      </p>
      <div className="space-y-4">
        {days.map((day) => {
          const sessions = day.sessions || [];
          if (
            !expanded &&
            shouldCollapse &&
            sessionsShown >= sessionLimit
          ) {
            return null;
          }

          const visibleSessions = [];
          for (const session of sessions) {
            if (
              !expanded &&
              shouldCollapse &&
              sessionsShown >= sessionLimit
            ) {
              break;
            }
            visibleSessions.push(session);
            sessionsShown += 1;
          }

          if (sessions.length === 0) {
            return (
              <div key={day.id}>
                <p className="text-sm font-semibold text-gray-900">
                  {day.label}
                  {day.date ? (
                    <span className="font-normal text-gray-500">
                      {" "}
                      · {formatAgendaDate(day.date)}
                    </span>
                  ) : null}
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  No sessions for this day
                </p>
              </div>
            );
          }

          if (visibleSessions.length === 0) return null;

          return (
            <div key={day.id}>
              <p className="text-sm font-semibold text-gray-900">
                {day.label}
                {day.date ? (
                  <span className="font-normal text-gray-500">
                    {" "}
                    · {formatAgendaDate(day.date)}
                  </span>
                ) : null}
              </p>
              <div className="mt-2 space-y-2">
                {visibleSessions.map((session) => (
                  <OverviewSessionRow key={session.id} session={session} />
                ))}
              </div>
            </div>
          );
        })}
      </div>
      <ExpandToggle
        expanded={expanded}
        hiddenCount={
          shouldCollapse ? totalSessions - sessionLimit : 0
        }
        onToggle={onToggleExpand}
      />
    </div>
  );
}

export default function EventOverviewAgenda({
  event,
  workspaceId,
  canEdit = false,
  variant = "card",
}) {
  const isSidebar = variant === "sidebar";
  const sectionClass = isSidebar
    ? "border-t border-[rgb(242,239,237)]"
    : recordDetailCardClass;
  const headerClass = isSidebar
    ? "flex items-center justify-between"
    : cn("flex items-center justify-between px-4 py-3", recordDetailCardHeaderClass);
  const bodyClass = isSidebar ? "space-y-5" : "space-y-5 px-4 py-3";
  const speakerGridClass = isSidebar ? "grid gap-3 grid-cols-1" : "grid gap-3 sm:grid-cols-2";
  const isOwned = isOwnedEvent(event);
  const eventId = event?.id;
  const [speakersExpanded, setSpeakersExpanded] = useState(false);
  const [scheduleExpanded, setScheduleExpanded] = useState(false);

  const { data, isLoading } = useSWR(
    isOwned && workspaceId && eventId
      ? ["event-overview-agenda", workspaceId, eventId]
      : null,
    () => getEventAgenda(workspaceId, eventId),
  );

  if (!isOwned) return null;

  const speakers = data?.speakers || [];
  const days = data?.days || [];
  const hasContent = speakers.length > 0 || days.length > 0;
  const visibleSpeakers =
    speakersExpanded || speakers.length <= SPEAKER_COLLAPSE_LIMIT
      ? speakers
      : speakers.slice(0, SPEAKER_COLLAPSE_LIMIT);
  const hiddenSpeakerCount = Math.max(
    0,
    speakers.length - SPEAKER_COLLAPSE_LIMIT,
  );

  const titleClass = isSidebar
    ? "text-sm font-medium text-gray-900 dark:text-gray-100"
    : "flex items-center gap-2 text-sm font-semibold text-gray-900 dark:text-gray-100";

  if (!isLoading && !hasContent) {
    if (!canEdit) return null;
    return (
      <section className={sectionClass}>
        <div className={cn(headerClass, isSidebar && "px-4 py-3")}>
          <h3 className={titleClass}>
            {!isSidebar ? (
              <HiOutlineQueueList className="mr-2 inline h-4 w-4 text-gray-400 dark:text-gray-500" aria-hidden />
            ) : null}
            Agenda & speakers
          </h3>
          <Link
            href={workspacePath(workspaceId, `/${eventId}/edit`)}
            className="text-xs font-medium text-[#8061FF] hover:underline"
          >
            Add in editor
          </Link>
        </div>
        <div className={cn(isSidebar && "px-4 pb-3")}>
          <p className="text-sm text-gray-500 dark:text-gray-400">
            No speakers or schedule yet. Edit the event to build your agenda.
          </p>
        </div>
      </section>
    );
  }

  if (isLoading) {
    return (
      <section className={sectionClass}>
        <div className={cn(headerClass, isSidebar && "px-4 py-3")}>
          <h3 className={titleClass}>
            {!isSidebar ? (
              <HiOutlineQueueList className="mr-2 inline h-4 w-4 text-gray-400" aria-hidden />
            ) : null}
            Agenda & speakers
          </h3>
        </div>
        <div className={cn("space-y-3", isSidebar ? "px-4 pb-3" : "px-4 py-3")}>
          <div className="h-16 animate-pulse rounded-lg bg-gray-100" />
          <div className="h-24 animate-pulse rounded-lg bg-gray-100" />
        </div>
      </section>
    );
  }

  return (
    <section className={sectionClass}>
      <div className={cn(headerClass, isSidebar && "px-4 py-3")}>
        <h3 className={titleClass}>
          {!isSidebar ? (
            <HiOutlineQueueList className="mr-2 inline h-4 w-4 text-gray-400" aria-hidden />
          ) : null}
          Agenda & speakers
        </h3>
        {canEdit ? (
          <Link
            href={workspacePath(workspaceId, `/${eventId}/edit`)}
            className="text-xs font-medium text-[#8061FF] hover:underline"
          >
            Edit
          </Link>
        ) : null}
      </div>
      <div className={cn(bodyClass, isSidebar && "px-4 pb-3")}>
        {speakers.length > 0 ? (
          <div>
            <p className="mb-2 text-xs font-medium uppercase tracking-wide text-gray-500">
              Speakers
            </p>
            <div className={speakerGridClass}>
              {visibleSpeakers.map((speaker) => (
                <OverviewSpeakerCard key={speaker.id} speaker={speaker} />
              ))}
            </div>
            <ExpandToggle
              expanded={speakersExpanded}
              hiddenCount={hiddenSpeakerCount}
              onToggle={() => setSpeakersExpanded((open) => !open)}
            />
          </div>
        ) : null}

        {days.length > 0 ? (
          <OverviewSchedule
            days={days}
            expanded={scheduleExpanded}
            onToggleExpand={() => setScheduleExpanded((open) => !open)}
          />
        ) : null}
      </div>
    </section>
  );
}
