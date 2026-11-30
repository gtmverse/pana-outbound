import { useEffect, useState, type FormEvent } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";
import {
  Sheet,
  SheetContent,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Textarea } from "@/components/ui/textarea";
import apiClient from "@/lib/apiClient";
import {
  FOLLOW_UP_STATUSES,
  createIndividualFollowUp,
  deleteIndividualFollowUp,
  updateIndividualFollowUp,
  type FollowUpStatus,
  type IndividualFollowUp,
} from "@/lib/individualFollowUps";

type ContactOption = {
  id: string;
  name: string;
  company?: string;
};

type Props = {
  open: boolean;
  workspaceId: string;
  followUp: IndividualFollowUp | null;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
};

function contactName(row: {
  display_name?: string;
  first_name?: string;
  last_name?: string;
  email?: string;
}) {
  const display = String(row.display_name || "").trim();
  if (display) return display;
  const combined = [row.first_name, row.last_name].filter(Boolean).join(" ").trim();
  return combined || row.email || "Untitled contact";
}

export function toLocalInput(iso?: string) {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  const pad = (value: number) => String(value).padStart(2, "0");
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}T${pad(date.getHours())}:${pad(date.getMinutes())}`;
}

export function IndividualFollowUpForm({
  open,
  workspaceId,
  followUp,
  onOpenChange,
  onSaved,
}: Props) {
  const [contactId, setContactId] = useState("");
  const [contactLabel, setContactLabel] = useState("");
  const [when, setWhen] = useState("");
  const [status, setStatus] = useState<FollowUpStatus>("todo");
  const [notes, setNotes] = useState("");
  const [query, setQuery] = useState("");
  const [listOpen, setListOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  const { data: contactsData } = useSWR(
    open && !followUp ? ["follow-up-contacts", workspaceId, query] : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/leads/`, {
        params: { page: 1, page_size: 50, search: query || undefined },
      }),
  );

  const contacts: ContactOption[] = (
    Array.isArray(contactsData?.results) ? contactsData.results : []
  ).map((row: { id: string; company?: string }) => ({
    id: String(row.id),
    name: contactName(row),
    company: row.company,
  }));
  const needle = query.trim().toLowerCase();
  const visibleContacts = needle
    ? contacts.filter((contact) =>
        `${contact.name} ${contact.company || ""}`.toLowerCase().includes(needle),
      )
    : contacts;

  useEffect(() => {
    if (!open) return;
    setContactId(followUp?.contact_id || "");
    setContactLabel(followUp?.contact_name || "");
    setWhen(toLocalInput(followUp?.next_follow_up_at) || toLocalInput(new Date().toISOString()));
    setStatus(followUp?.status || "todo");
    setNotes(followUp?.notes || "");
    setQuery("");
    setListOpen(false);
  }, [open, followUp]);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (!followUp && !contactId) {
      toast.error("Choose a contact");
      return;
    }
    if (!when) {
      toast.error("Choose a follow-up date");
      return;
    }
    const body = {
      contact_id: followUp?.contact_id || contactId,
      next_follow_up_at: new Date(when).toISOString(),
      status,
      notes,
    };
    setSaving(true);
    try {
      if (followUp) {
        await updateIndividualFollowUp(workspaceId, followUp.id, body);
        toast.success("Follow-up updated");
      } else {
        await createIndividualFollowUp(workspaceId, body);
        toast.success("Follow-up saved");
      }
      onOpenChange(false);
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save follow-up");
    } finally {
      setSaving(false);
    }
  }

  async function onDelete() {
    if (!followUp) return;
    if (!window.confirm(`Delete the follow-up for ${followUp.contact_name}?`)) return;
    setSaving(true);
    try {
      await deleteIndividualFollowUp(workspaceId, followUp.id);
      toast.success("Follow-up deleted");
      onOpenChange(false);
      onSaved();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete follow-up");
    } finally {
      setSaving(false);
    }
  }

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent
        side="right"
        className="flex h-full w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md"
      >
        <SheetHeader className="shrink-0 space-y-0 border-b px-5 py-4 pr-12 text-left">
          <SheetTitle className="text-base">{followUp ? "Edit follow-up" : "Add follow-up"}</SheetTitle>
        </SheetHeader>
        <form className="flex min-h-0 flex-1 flex-col" onSubmit={onSubmit}>
          <div className="min-h-0 flex-1 space-y-5 overflow-y-auto px-5 py-5">
            {followUp ? (
              <div className="space-y-1.5">
                <Label>Contact</Label>
                <p className="rounded-md border border-input bg-gray-50 px-3 py-2 text-sm text-gray-900">
                  {followUp.contact_name}
                </p>
              </div>
            ) : (
              <div className="space-y-1.5">
                <Label htmlFor="follow-up-contact-search">Contact</Label>
                <div className="overflow-hidden rounded-md border border-input bg-white">
                  <Input
                    id="follow-up-contact-search"
                    value={listOpen ? query : contactLabel}
                    placeholder="Search contacts"
                    autoComplete="off"
                    className="border-0 shadow-none focus-visible:ring-0"
                    onFocus={() => {
                      setQuery("");
                      setListOpen(true);
                    }}
                    onChange={(event) => {
                      setQuery(event.target.value);
                      setContactId("");
                      setContactLabel("");
                      setListOpen(true);
                    }}
                  />
                  {listOpen ? (
                    <div className="max-h-44 overflow-y-auto border-t border-input">
                      {visibleContacts.length === 0 ? (
                        <p className="px-3 py-2.5 text-sm text-gray-500">No contacts</p>
                      ) : (
                        visibleContacts.map((contact) => (
                          <button
                            key={contact.id}
                            type="button"
                            className="flex w-full items-center justify-between gap-3 px-3 py-2.5 text-left text-sm hover:bg-gray-50"
                            onClick={() => {
                              setContactId(contact.id);
                              setContactLabel(contact.name);
                              setQuery("");
                              setListOpen(false);
                            }}
                          >
                            <span className="font-medium text-gray-900">{contact.name}</span>
                            {contact.company ? (
                              <span className="truncate text-xs text-gray-500">{contact.company}</span>
                            ) : null}
                          </button>
                        ))
                      )}
                    </div>
                  ) : null}
                </div>
              </div>
            )}
            <div className="space-y-1.5">
              <Label htmlFor="follow-up-when">Next follow-up</Label>
              <Input
                id="follow-up-when"
                type="datetime-local"
                value={when}
                onChange={(event) => setWhen(event.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select value={status} onValueChange={(value) => setStatus(value as FollowUpStatus)}>
                <SelectTrigger aria-label="Status">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent className="z-[200]">
                  {FOLLOW_UP_STATUSES.map((item) => (
                    <SelectItem key={item.value} value={item.value}>
                      {item.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="follow-up-notes">Notes</Label>
              <Textarea
                id="follow-up-notes"
                value={notes}
                rows={5}
                onChange={(event) => setNotes(event.target.value)}
              />
            </div>
          </div>
          <SheetFooter className="shrink-0 border-t bg-white px-5 py-4 sm:justify-end">
            {followUp ? (
              <Button type="button" variant="outline" disabled={saving} onClick={() => void onDelete()}>
                Delete
              </Button>
            ) : null}
            <Button type="submit" disabled={saving}>
              {saving ? "Saving..." : "Save"}
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  );
}
