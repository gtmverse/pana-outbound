// @ts-nocheck
import { useMemo, useState } from "react";
import useSWR from "swr";
import { Plus, Pencil, Trash2, Clock, MapPin, User } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import { TimePicker } from "@/components/ui/time-picker";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  EventTabEmptyState,
  EventTabSection,
  EventTabToolbar,
} from "@/components/events/event-tab-ui";
import { DEFAULT_TIME_SUGGESTION_INTERVAL } from "@/lib/timePickerUtils";
import {
  assignSessionSpeaker,
  createAgendaDay,
  createAgendaSession,
  createEventSpeaker,
  deleteAgendaDay,
  deleteAgendaSession,
  deleteEventSpeaker,
  getEventAgenda,
  removeSessionSpeaker,
  updateAgendaDay,
  updateAgendaSession,
  updateEventSpeaker,
  updateSessionSpeaker,
} from "@/lib/eventAgendaService";
import { cn } from "@/lib/utils";
import { SpeakerImageField } from "@/components/events/speaker-image-field";

const EMPTY_SPEAKER = {
  name: "",
  company: "",
  position: "",
  image_url: "",
  bio: "",
};

const EMPTY_DAY = {
  label: "",
  date: "",
};

const EMPTY_SESSION = {
  title: "",
  description: "",
  start_time: "",
  end_time: "",
  location: "",
  day: "",
};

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

function agendaKey(workspaceId, eventId) {
  return workspaceId && eventId
    ? ["event-agenda", workspaceId, eventId]
    : null;
}

export default function EventAgenda({
  workspaceId,
  eventId,
  canEdit = false,
}) {
  const { data, isLoading, mutate } = useSWR(
    agendaKey(workspaceId, eventId),
    () => getEventAgenda(workspaceId, eventId),
  );

  const speakers = data?.speakers || [];
  const days = data?.days || [];
  const unassignedSessions = data?.unassigned_sessions || [];

  const [activeDayId, setActiveDayId] = useState(null);
  const [speakerSheet, setSpeakerSheet] = useState(null);
  const [daySheet, setDaySheet] = useState(null);
  const [sessionSheet, setSessionSheet] = useState(null);
  const [saving, setSaving] = useState(false);

  const resolvedDayId = useMemo(() => {
    if (activeDayId && days.some((d) => d.id === activeDayId)) {
      return activeDayId;
    }
    return days[0]?.id || null;
  }, [activeDayId, days]);

  const activeDay = days.find((d) => d.id === resolvedDayId);
  const daySessions = activeDay?.sessions || [];

  const refresh = () => mutate();

  const runSave = async (fn, successMessage) => {
    try {
      setSaving(true);
      await fn();
      await refresh();
      if (successMessage) toast.success(successMessage);
    } catch (e) {
      toast.error(e?.message || "Something went wrong");
    } finally {
      setSaving(false);
    }
  };

  const openNewSpeaker = () =>
    setSpeakerSheet({ mode: "create", form: { ...EMPTY_SPEAKER } });
  const openEditSpeaker = (speaker) =>
    setSpeakerSheet({
      mode: "edit",
      id: speaker.id,
      form: {
        name: speaker.name || "",
        company: speaker.company || "",
        position: speaker.position || "",
        image_url: speaker.image_url || "",
        bio: speaker.bio || "",
      },
    });

  const saveSpeaker = () =>
    runSave(async () => {
      const payload = speakerSheet.form;
      if (!payload.name?.trim()) throw new Error("Speaker name is required");
      if (speakerSheet.mode === "create") {
        await createEventSpeaker(workspaceId, eventId, payload);
      } else {
        await updateEventSpeaker(
          workspaceId,
          eventId,
          speakerSheet.id,
          payload,
        );
      }
      setSpeakerSheet(null);
    }, speakerSheet?.mode === "create" ? "Speaker added" : "Speaker updated");

  const openNewDay = () =>
    setDaySheet({
      mode: "create",
      form: { ...EMPTY_DAY, label: `Day ${days.length + 1}` },
    });
  const openEditDay = (day) =>
    setDaySheet({
      mode: "edit",
      id: day.id,
      form: {
        label: day.label || "",
        date: day.date || "",
      },
    });

  const saveDay = () =>
    runSave(async () => {
      const payload = {
        label: daySheet.form.label,
        date: daySheet.form.date || null,
      };
      if (!payload.label?.trim()) throw new Error("Day label is required");
      if (daySheet.mode === "create") {
        await createAgendaDay(workspaceId, eventId, payload);
      } else {
        await updateAgendaDay(workspaceId, eventId, daySheet.id, payload);
      }
      setDaySheet(null);
    }, daySheet?.mode === "create" ? "Day added" : "Day updated");

  const openNewSession = (dayId = resolvedDayId) =>
    setSessionSheet({
      mode: "create",
      form: { ...EMPTY_SESSION, day: dayId || "" },
      speakerAssignments: [],
    });
  const openEditSession = (session) =>
    setSessionSheet({
      mode: "edit",
      id: session.id,
      form: {
        title: session.title || "",
        description: session.description || "",
        start_time: session.start_time?.slice(0, 5) || "",
        end_time: session.end_time?.slice(0, 5) || "",
        location: session.location || "",
        day: session.day || "",
      },
      speakerAssignments: (session.speakers || []).map((s) => ({
        assignment_id: s.id,
        speaker_id: s.speaker_id,
        talk_title: s.talk_title || "",
      })),
    });

  const saveSession = () =>
    runSave(async () => {
      const f = sessionSheet.form;
      if (!f.title?.trim()) throw new Error("Session title is required");
      const payload = {
        title: f.title,
        description: f.description,
        start_time: f.start_time || null,
        end_time: f.end_time || null,
        location: f.location,
        day: f.day || null,
      };
      let sessionId = sessionSheet.id;
      if (sessionSheet.mode === "create") {
        const created = await createAgendaSession(
          workspaceId,
          eventId,
          payload,
        );
        sessionId = created.id;
      } else {
        await updateAgendaSession(workspaceId, eventId, sessionId, payload);
      }

      const existingIds = new Set(
        (sessionSheet.speakerAssignments || [])
          .filter((a) => a.assignment_id)
          .map((a) => a.assignment_id),
      );

      const allSessions = [
        ...days.flatMap((d) => d.sessions || []),
        ...unassignedSessions,
      ];
      const original =
        sessionSheet.mode === "edit"
          ? allSessions.find((s) => s.id === sessionSheet.id)?.speakers || []
          : [];

      for (const orig of original) {
        if (!existingIds.has(orig.id)) {
          await removeSessionSpeaker(
            workspaceId,
            eventId,
            sessionId,
            orig.id,
          );
        }
      }

      for (const assignment of sessionSheet.speakerAssignments || []) {
        if (!assignment.speaker_id) continue;
        if (assignment.assignment_id) {
          await updateSessionSpeaker(
            workspaceId,
            eventId,
            sessionId,
            assignment.assignment_id,
            { talk_title: assignment.talk_title || "" },
          );
          continue;
        }
        await assignSessionSpeaker(workspaceId, eventId, sessionId, {
          speaker: assignment.speaker_id,
          talk_title: assignment.talk_title || "",
        });
      }

      setSessionSheet(null);
    }, sessionSheet?.mode === "create" ? "Session added" : "Session updated");

  if (isLoading) {
    return (
      <EventTabEmptyState
        title="Loading agenda…"
        description="Fetching speakers and schedule."
      />
    );
  }

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-6">
      <EventTabToolbar title="Agenda & speakers" />

      <EventTabSection
        title="Speakers"
        action={
          canEdit ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              onClick={openNewSpeaker}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Add
            </Button>
          ) : null
        }
      >
        {speakers.length === 0 ? (
          <EventTabEmptyState
            title="No speakers yet"
            description="Add speakers, then assign them to sessions in the schedule."
            action={
              canEdit ? (
                <Button type="button" size="sm" onClick={openNewSpeaker}>
                  Add speaker
                </Button>
              ) : null
            }
            className="py-8"
          />
        ) : (
          <div className="grid gap-3 sm:grid-cols-2">
            {speakers.map((speaker) => (
              <div
                key={speaker.id}
                className="flex gap-3 rounded-lg border border-gray-100 bg-gray-50/40 p-3"
              >
                <div className="flex h-12 w-12 shrink-0 items-center justify-center overflow-hidden rounded-full bg-gray-200 text-gray-500">
                  {speaker.image_url ? (
                    <img
                      src={speaker.image_url}
                      alt=""
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <User className="h-5 w-5" aria-hidden />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-gray-900">
                    {speaker.name}
                  </p>
                  {(speaker.position || speaker.company) && (
                    <p className="mt-0.5 truncate text-xs text-gray-500">
                      {[speaker.position, speaker.company]
                        .filter(Boolean)
                        .join(" · ")}
                    </p>
                  )}
                  {speaker.bio ? (
                    <p className="mt-1 line-clamp-2 text-xs text-gray-600">
                      {speaker.bio}
                    </p>
                  ) : null}
                </div>
                {canEdit ? (
                  <div className="flex shrink-0 flex-col gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7"
                      onClick={() => openEditSpeaker(speaker)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="h-7 w-7 text-red-600 hover:text-red-700"
                      onClick={() =>
                        runSave(
                          () =>
                            deleteEventSpeaker(
                              workspaceId,
                              eventId,
                              speaker.id,
                            ),
                          "Speaker removed",
                        )
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                ) : null}
              </div>
            ))}
          </div>
        )}
      </EventTabSection>

      <EventTabSection
        title="Schedule"
        action={
          canEdit ? (
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 text-xs"
              onClick={() => openNewSession()}
              disabled={!days.length}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Add session
            </Button>
          ) : null
        }
      >
        {days.length === 0 ? (
          <EventTabEmptyState
            title="No schedule days"
            description="Add event days, then create sessions. Multiple sessions can run at the same time in different rooms."
            action={
              canEdit ? (
                <Button type="button" size="sm" onClick={openNewDay}>
                  Add day
                </Button>
              ) : null
            }
            className="py-8"
          />
        ) : (
          <>
            <div className="mb-4 flex flex-wrap items-end gap-1 border-b border-gray-200">
              {days.map((day) => {
                const isActive = resolvedDayId === day.id;
                return (
                  <div
                    key={day.id}
                    className={cn(
                      "mb-[-1px] rounded-t-md border border-b-0 transition-colors",
                      isActive
                        ? "border-gray-200 bg-white text-gray-900"
                        : "border-transparent bg-transparent text-gray-600",
                    )}
                  >
                    <button
                      type="button"
                      onClick={() => setActiveDayId(day.id)}
                      className={cn(
                        "rounded-t-md px-3 py-1.5 text-left text-sm font-medium transition-colors",
                        isActive
                          ? "text-gray-900"
                          : "text-gray-600 hover:bg-gray-100 hover:text-gray-900",
                      )}
                    >
                      {day.label}
                    </button>
                  </div>
                );
              })}
              {canEdit ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-8 shrink-0 text-xs text-gray-600"
                  onClick={openNewDay}
                >
                  <Plus className="mr-1 h-3.5 w-3.5" />
                  Add day
                </Button>
              ) : null}
            </div>

            {activeDay ? (
              <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
                <h3 className="text-sm font-semibold text-gray-900">
                  {activeDay.date
                    ? formatAgendaDate(activeDay.date)
                    : activeDay.label}
                </h3>
                {canEdit ? (
                  <div className="flex items-center gap-1">
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-1.5 px-2 text-xs text-gray-600 hover:text-gray-900"
                      onClick={() => openEditDay(activeDay)}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </Button>
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="h-8 gap-1.5 px-2 text-xs text-red-600 hover:text-red-700"
                      onClick={() =>
                        runSave(
                          () =>
                            deleteAgendaDay(
                              workspaceId,
                              eventId,
                              activeDay.id,
                            ),
                          "Day removed",
                        )
                      }
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </Button>
                  </div>
                ) : null}
              </div>
            ) : null}

            {daySessions.length === 0 && !canEdit ? (
              <EventTabEmptyState
                title="No sessions for this day"
                description="Add sessions with times and locations. Parallel sessions are supported."
                className="py-6"
              />
            ) : (
              <div className="space-y-3">
                {daySessions.map((session) => (
                  <SessionCard
                    key={session.id}
                    session={session}
                    canEdit={canEdit}
                    onEdit={() => openEditSession(session)}
                    onDelete={() =>
                      runSave(
                        () =>
                          deleteAgendaSession(
                            workspaceId,
                            eventId,
                            session.id,
                          ),
                        "Session removed",
                      )
                    }
                  />
                ))}
                {canEdit ? (
                  <AddSessionCard
                    onClick={() => openNewSession(resolvedDayId)}
                  />
                ) : null}
              </div>
            )}
          </>
        )}
      </EventTabSection>

      <SpeakerSheet
        open={Boolean(speakerSheet)}
        onOpenChange={(open) => !open && setSpeakerSheet(null)}
        form={speakerSheet?.form}
        onChange={(form) =>
          setSpeakerSheet((prev) => (prev ? { ...prev, form } : null))
        }
        onSave={saveSpeaker}
        saving={saving}
        workspaceId={workspaceId}
        eventId={eventId}
        title={
          speakerSheet?.mode === "create" ? "Add speaker" : "Edit speaker"
        }
      />

      <DaySheet
        open={Boolean(daySheet)}
        onOpenChange={(open) => !open && setDaySheet(null)}
        form={daySheet?.form}
        onChange={(form) =>
          setDaySheet((prev) => (prev ? { ...prev, form } : null))
        }
        onSave={saveDay}
        saving={saving}
        title={daySheet?.mode === "create" ? "Add day" : "Edit day"}
      />

      <SessionSheet
        open={Boolean(sessionSheet)}
        onOpenChange={(open) => !open && setSessionSheet(null)}
        form={sessionSheet?.form}
        days={days}
        speakers={speakers}
        speakerAssignments={sessionSheet?.speakerAssignments || []}
        onFormChange={(form) =>
          setSessionSheet((prev) => (prev ? { ...prev, form } : null))
        }
        onAssignmentsChange={(speakerAssignments) =>
          setSessionSheet((prev) =>
            prev ? { ...prev, speakerAssignments } : null,
          )
        }
        onSave={saveSession}
        saving={saving}
        title={
          sessionSheet?.mode === "create" ? "Add session" : "Edit session"
        }
      />
    </div>
  );
}

function AddSessionCard({ onClick }) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex w-full items-center justify-center gap-2 rounded-lg border border-dashed border-gray-200 bg-gray-50/60 p-4 text-sm font-medium text-gray-500 transition-colors hover:border-gray-300 hover:bg-gray-50 hover:text-gray-800"
    >
      <Plus className="h-4 w-4" />
      Add session
    </button>
  );
}

function SessionCard({ session, canEdit, onEdit, onDelete }) {
  return (
    <div className="rounded-lg border border-gray-100 bg-white p-4 shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-gray-900">{session.title}</p>
          <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-xs text-gray-500">
            {(session.start_time || session.end_time) && (
              <span className="inline-flex items-center gap-1">
                <Clock className="h-3 w-3" />
                {[formatTime(session.start_time), formatTime(session.end_time)]
                  .filter(Boolean)
                  .join(" – ")}
              </span>
            )}
            {session.location ? (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" />
                {session.location}
              </span>
            ) : null}
          </div>
          {session.description ? (
            <p className="mt-2 text-xs text-gray-600">{session.description}</p>
          ) : null}
        </div>
        {canEdit ? (
          <div className="flex shrink-0 gap-1">
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7"
              onClick={onEdit}
            >
              <Pencil className="h-3.5 w-3.5" />
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="icon"
              className="h-7 w-7 text-red-600"
              onClick={onDelete}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </Button>
          </div>
        ) : null}
      </div>
      {session.speakers?.length > 0 ? (
        <ul className="mt-3 space-y-2 border-t border-gray-100 pt-3">
          {session.speakers.map((sp) => (
            <li key={sp.id} className="flex gap-2 text-xs">
              <span className="font-medium text-gray-900">{sp.speaker_name}</span>
              {sp.talk_title ? (
                <span className="text-gray-500">— {sp.talk_title}</span>
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function SpeakerSheet({
  open,
  onOpenChange,
  form,
  onChange,
  onSave,
  saving,
  workspaceId,
  eventId,
  title,
}) {
  if (!form) return null;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
        </SheetHeader>
        <div className="mt-6 space-y-4">
          <Field label="Name" required>
            <Input
              value={form.name}
              onChange={(e) => onChange({ ...form, name: e.target.value })}
            />
          </Field>
          <Field label="Company">
            <Input
              value={form.company}
              onChange={(e) => onChange({ ...form, company: e.target.value })}
            />
          </Field>
          <Field label="Position">
            <Input
              value={form.position}
              onChange={(e) => onChange({ ...form, position: e.target.value })}
            />
          </Field>
          <SpeakerImageField
            value={form.image_url}
            onChange={(image_url) => onChange({ ...form, image_url })}
            workspaceId={workspaceId}
            eventId={eventId}
            label="Photo"
          />
          <Field label="Bio">
            <Textarea
              value={form.bio}
              onChange={(e) => onChange({ ...form, bio: e.target.value })}
              rows={4}
            />
          </Field>
        </div>
        <SheetFooter className="mt-6">
          <Button type="button" onClick={onSave} disabled={saving}>
            Save
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function DaySheet({ open, onOpenChange, form, onChange, onSave, saving, title }) {
  if (!form) return null;
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="sm:max-w-md">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
        </SheetHeader>
        <div className="mt-6 space-y-4">
          <Field label="Label" required>
            <Input
              value={form.label}
              onChange={(e) => onChange({ ...form, label: e.target.value })}
              placeholder="Day 1"
            />
          </Field>
          <Field label="Date">
            <Input
              type="date"
              value={form.date || ""}
              onChange={(e) => onChange({ ...form, date: e.target.value })}
            />
          </Field>
        </div>
        <SheetFooter className="mt-6">
          <Button type="button" onClick={onSave} disabled={saving}>
            Save
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function SessionSheet({
  open,
  onOpenChange,
  form,
  days,
  speakers,
  speakerAssignments,
  onFormChange,
  onAssignmentsChange,
  onSave,
  saving,
  title,
}) {
  if (!form) return null;

  const addSpeakerRow = () => {
    onAssignmentsChange([
      ...speakerAssignments,
      { speaker_id: "", talk_title: "" },
    ]);
  };

  const updateAssignment = (index, patch) => {
    const next = speakerAssignments.map((row, i) =>
      i === index ? { ...row, ...patch } : row,
    );
    onAssignmentsChange(next);
  };

  const removeAssignment = (index) => {
    onAssignmentsChange(speakerAssignments.filter((_, i) => i !== index));
  };

  const usedSpeakerIds = new Set(
    speakerAssignments.map((a) => a.speaker_id).filter(Boolean),
  );

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="overflow-y-auto sm:max-w-lg">
        <SheetHeader>
          <SheetTitle>{title}</SheetTitle>
        </SheetHeader>
        <div className="mt-6 space-y-4">
          <Field label="Day">
            <Select
              value={form.day || "none"}
              onValueChange={(v) =>
                onFormChange({ ...form, day: v === "none" ? "" : v })
              }
            >
              <SelectTrigger>
                <SelectValue placeholder="Select day" />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">Unassigned</SelectItem>
                {days.map((day) => (
                  <SelectItem key={day.id} value={day.id}>
                    {day.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </Field>
          <Field label="Title" required>
            <Input
              value={form.title}
              onChange={(e) =>
                onFormChange({ ...form, title: e.target.value })
              }
            />
          </Field>
          <div className="grid grid-cols-2 gap-3">
            <Field label="Start">
              <TimePicker
                value={form.start_time}
                onChange={(value) =>
                  onFormChange({ ...form, start_time: value })
                }
                suggestionInterval={DEFAULT_TIME_SUGGESTION_INTERVAL}
              />
            </Field>
            <Field label="End">
              <TimePicker
                value={form.end_time}
                onChange={(value) =>
                  onFormChange({ ...form, end_time: value })
                }
                suggestionInterval={DEFAULT_TIME_SUGGESTION_INTERVAL}
              />
            </Field>
          </div>
          <Field label="Location / room">
            <Input
              value={form.location}
              onChange={(e) =>
                onFormChange({ ...form, location: e.target.value })
              }
              placeholder="Main Hall, Room B…"
            />
          </Field>
          <Field label="Description">
            <Textarea
              value={form.description}
              onChange={(e) =>
                onFormChange({ ...form, description: e.target.value })
              }
              rows={3}
            />
          </Field>

          <div className="space-y-2">
            <div className="flex items-center justify-between">
              <Label className="text-xs font-medium text-gray-600">
                Speakers
              </Label>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 text-xs"
                onClick={addSpeakerRow}
                disabled={!speakers.length}
              >
                <Plus className="mr-1 h-3 w-3" />
                Assign
              </Button>
            </div>
            {speakerAssignments.length === 0 ? (
              <p className="text-xs text-gray-500">
                Link speakers and what they will present in this session.
              </p>
            ) : (
              <div className="space-y-2">
                {speakerAssignments.map((row, index) => (
                  <div
                    key={row.assignment_id || `new-${index}`}
                    className="rounded-md border border-gray-100 p-2"
                  >
                    <Select
                      value={row.speaker_id || undefined}
                      onValueChange={(v) =>
                        updateAssignment(index, { speaker_id: v })
                      }
                      disabled={Boolean(row.assignment_id)}
                    >
                      <SelectTrigger className="h-8 text-sm">
                        <SelectValue placeholder="Select speaker" />
                      </SelectTrigger>
                      <SelectContent>
                        {speakers
                          .filter(
                            (s) =>
                              s.id === row.speaker_id ||
                              !usedSpeakerIds.has(s.id),
                          )
                          .map((s) => (
                            <SelectItem key={s.id} value={s.id}>
                              {s.name}
                            </SelectItem>
                          ))}
                      </SelectContent>
                    </Select>
                    <Input
                      className="mt-2 h-8 text-sm"
                      placeholder="Talk title"
                      value={row.talk_title}
                      onChange={(e) =>
                        updateAssignment(index, {
                          talk_title: e.target.value,
                        })
                      }
                    />
                    <Button
                      type="button"
                      variant="ghost"
                      size="sm"
                      className="mt-1 h-7 text-xs text-red-600"
                      onClick={() => removeAssignment(index)}
                    >
                      Remove
                    </Button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
        <SheetFooter className="mt-6">
          <Button type="button" onClick={onSave} disabled={saving}>
            Save
          </Button>
        </SheetFooter>
      </SheetContent>
    </Sheet>
  );
}

function Field({ label, required, children }) {
  return (
    <div className="space-y-1.5">
      <Label className="text-xs font-medium text-gray-600">
        {label}
        {required ? <span className="text-red-500"> *</span> : null}
      </Label>
      {children}
    </div>
  );
}
