import { useEffect, useState, type FormEvent } from "react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  createIndividualMeeting,
  deleteIndividualMeeting,
  updateIndividualMeeting,
  type IndividualMeeting,
} from "@/lib/individualMeetings";

type Props = {
  open: boolean;
  workspaceId: string;
  meeting: IndividualMeeting | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
};

function toLocalInput(value?: string) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

function toIso(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  return date.toISOString();
}

export function IndividualMeetingForm({
  open,
  workspaceId,
  meeting,
  onOpenChange,
  onSaved,
}: Props) {
  const [title, setTitle] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [location, setLocation] = useState("");
  const [attendees, setAttendees] = useState("");
  const [description, setDescription] = useState("");
  const [addMeetLink, setAddMeetLink] = useState(false);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!open) return;
    setTitle(meeting?.title || "");
    setStart(toLocalInput(meeting?.start));
    setEnd(toLocalInput(meeting?.end));
    setLocation(meeting?.location || "");
    setAttendees((meeting?.attendees || []).join(", "));
    setDescription(meeting?.description || "");
    setAddMeetLink(Boolean(meeting?.meet_link));
  }, [open, meeting]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    const startIso = toIso(start);
    const endIso = toIso(end);
    if (!title.trim() || !startIso || !endIso) {
      toast.error("Title, start, and end are required");
      return;
    }
    if (new Date(endIso) <= new Date(startIso)) {
      toast.error("End must be after start");
      return;
    }
    const body = {
      title: title.trim(),
      start: startIso,
      end: endIso,
      location: location.trim(),
      description: description.trim(),
      attendees: attendees
        .split(",")
        .map((email) => email.trim())
        .filter(Boolean),
      add_meet_link: addMeetLink,
    };
    setSaving(true);
    try {
      if (meeting) {
        await updateIndividualMeeting(workspaceId, meeting.id, body);
        toast.success("Meeting updated");
      } else {
        await createIndividualMeeting(workspaceId, body);
        toast.success("Meeting added to Google Calendar");
      }
      onOpenChange(false);
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save meeting");
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!meeting) return;
    setSaving(true);
    try {
      await deleteIndividualMeeting(workspaceId, meeting.id);
      toast.success("Meeting deleted");
      onOpenChange(false);
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete meeting");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        aria-describedby={undefined}
        className="flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-lg"
      >
        <SheetHeader className="border-b px-6 py-4 pr-12 text-left">
          <SheetTitle>{meeting ? "Edit meeting" : "New meeting"}</SheetTitle>
        </SheetHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>
          <div className="grid flex-1 gap-4 overflow-y-auto px-6 py-4">
          <div className="grid gap-2">
            <Label htmlFor="meeting-title">Title</Label>
            <Input
              id="meeting-title"
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              required
            />
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="grid gap-2">
              <Label htmlFor="meeting-start">Start</Label>
              <Input
                id="meeting-start"
                type="datetime-local"
                value={start}
                onChange={(event) => setStart(event.target.value)}
                required
              />
            </div>
            <div className="grid gap-2">
              <Label htmlFor="meeting-end">End</Label>
              <Input
                id="meeting-end"
                type="datetime-local"
                value={end}
                onChange={(event) => setEnd(event.target.value)}
                required
              />
            </div>
          </div>
          <div className="grid gap-2">
            <Label htmlFor="meeting-location">Location</Label>
            <Input
              id="meeting-location"
              value={location}
              onChange={(event) => setLocation(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="meeting-attendees">Attendees</Label>
            <Input
              id="meeting-attendees"
              value={attendees}
              placeholder="name@company.com, other@company.com"
              onChange={(event) => setAttendees(event.target.value)}
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="meeting-description">Description</Label>
            <Textarea
              id="meeting-description"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              rows={3}
            />
          </div>
          <label className="flex items-center gap-2 text-sm text-gray-700">
            <Checkbox
              checked={addMeetLink}
              onCheckedChange={(checked) => setAddMeetLink(checked === true)}
            />
            Add a Google Meet link
          </label>
          </div>
          <SheetFooter className="gap-2 border-t px-6 py-4 sm:justify-between">
            {meeting ? (
              <Button type="button" variant="outline" onClick={onDelete} disabled={saving}>
                Delete
              </Button>
            ) : (
              <span />
            )}
            <Button type="submit" disabled={saving}>
              {saving ? "Saving…" : meeting ? "Save changes" : "Create meeting"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
