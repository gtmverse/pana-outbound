/** Shared attendee pieces (row actions, add dialog, detail sheet) used by the Attendees screen. */
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Ban,
  Check,
  Download,
  Link2,
  Mail,
  MoreHorizontal,
  Search,
  Trash2,
  UserCheck,
  UserPlus,
  Users,
  X,
  Clock,
  Hourglass,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Textarea } from "@/components/ui/textarea";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { SectionLoader } from "@/components/ui/loader";
import { TableListPagination } from "@/components/ui/table-list-pagination";
import {
  EventMetricGrid,
  EventMetricTile,
  EventTabEmptyState,
} from "@/components/events/event-tab-ui";
import { QRCodeSVG } from "qrcode.react";
import { copyTextToClipboard } from "@/lib/copyToClipboard";
import { cn } from "@/lib/utils";
import {
  ROLE_OPTIONS,
  SOURCE_LABELS,
  STATUS_OPTIONS,
  addParticipant,
  bulkParticipants,
  downloadParticipantsCsv,
  getHostingStats,
  listParticipants,
  roleLabel,
  statusLabel,
  statusTone,
  updateParticipant,
  type BulkAction,
  type NewParticipant,
  type Participant,
  type ParticipantRole,
  type ParticipantStatus,
} from "@/lib/eventHosting";

export function formatDateTime(value: string | null): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return "—";
  return d.toLocaleString(undefined, {
    day: "numeric",
    month: "short",
    hour: "numeric",
    minute: "2-digit",
  });
}

export function StatusPill({ status }: { status: string }) {
  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset",
        statusTone(status),
      )}
    >
      {statusLabel(status)}
    </span>
  );
}

export function RowActions({
  participant: p,
  busy,
  onAction,
  leadHref,
}: {
  participant: Participant;
  busy: boolean;
  /** Link to the CRM lead created from this registration, when there is one. */
  leadHref?: string | null;
  onAction: (
    ids: string[],
    action: BulkAction,
    extra?: { role?: ParticipantRole; status?: ParticipantStatus },
  ) => Promise<void>;
}) {
  const ids = [p.id];
  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button variant="ghost" size="icon" className="h-8 w-8" disabled={busy} aria-label={`Actions for ${p.display_name}`}>
          <MoreHorizontal className="h-4 w-4" />
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="min-w-[12rem]">
        {(p.status === "pending" || p.status === "declined" || p.status === "invited") && (
          <DropdownMenuItem onClick={() => onAction(ids, "approve")}>
            <Check className="mr-2 h-4 w-4" /> Approve
          </DropdownMenuItem>
        )}
        {p.status === "pending" && (
          <DropdownMenuItem onClick={() => onAction(ids, "decline")}>
            <X className="mr-2 h-4 w-4" /> Decline
          </DropdownMenuItem>
        )}
        {p.status === "invited" && p.email ? (
          <DropdownMenuItem onClick={() => onAction(ids, "send_invite")}>
            <Mail className="mr-2 h-4 w-4" /> Send invitation email
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuItem onClick={() => void copyTextToClipboard(p.portal_url, "Attendee link copied")}>
          <Link2 className="mr-2 h-4 w-4" /> Copy attendee link
        </DropdownMenuItem>
        {leadHref ? (
          <DropdownMenuItem asChild>
            <a href={leadHref}>
              <UserCheck className="mr-2 h-4 w-4" /> Open CRM lead
            </a>
          </DropdownMenuItem>
        ) : null}
        <DropdownMenuSeparator />
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Change role</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            {ROLE_OPTIONS.map((r) => (
              <DropdownMenuItem key={r.value} onClick={() => onAction(ids, "set_role", { role: r.value })}>
                {r.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSub>
          <DropdownMenuSubTrigger>Change status</DropdownMenuSubTrigger>
          <DropdownMenuSubContent>
            <DropdownMenuLabel className="text-[11px] font-normal text-gray-500">Overrides the usual rules</DropdownMenuLabel>
            {/* Check-in goes through the check-in flow (row button, scan or bulk). */}
            {STATUS_OPTIONS.filter((s) => s.value !== "checked_in").map((s) => (
              <DropdownMenuItem key={s.value} onClick={() => onAction(ids, "set_status", { status: s.value })}>
                {s.label}
              </DropdownMenuItem>
            ))}
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuSeparator />
        {p.status !== "cancelled" && p.status !== "checked_in" && (
          <DropdownMenuItem onClick={() => onAction(ids, "cancel")}>
            <Ban className="mr-2 h-4 w-4" /> Cancel registration
          </DropdownMenuItem>
        )}
        <DropdownMenuItem className="text-red-600 focus:text-red-600" onClick={() => onAction(ids, "remove")}>
          <Trash2 className="mr-2 h-4 w-4" /> Remove from event
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

const EMPTY_PERSON: NewParticipant = {
  first_name: "",
  last_name: "",
  email: "",
  company: "",
  job_title: "",
  role: "attendee",
  status: "registered",
};

export function AddParticipantDialog({
  open,
  onOpenChange,
  onSubmit,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSubmit: (data: NewParticipant) => Promise<void>;
}) {
  const [form, setForm] = useState<NewParticipant>(EMPTY_PERSON);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (open) setForm(EMPTY_PERSON);
  }, [open]);

  const set = (key: keyof NewParticipant) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!form.first_name?.trim()) {
      toast.error("Enter a first name");
      return;
    }
    setSaving(true);
    try {
      await onSubmit(form);
      onOpenChange(false);
    } catch (err: unknown) {
      toast.error(err instanceof Error ? err.message : "Could not add this person");
    } finally {
      setSaving(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <form onSubmit={submit} className="space-y-4">
          <DialogHeader>
            <DialogTitle>Add a person to this event</DialogTitle>
            <DialogDescription>
              They get their own ticket code and attendee link. If the event is full they join the waitlist.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-3 sm:grid-cols-2">
            <div className="space-y-1.5">
              <Label htmlFor="add-first">First name</Label>
              <Input id="add-first" value={form.first_name} onChange={set("first_name")} autoFocus />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-last">Last name</Label>
              <Input id="add-last" value={form.last_name} onChange={set("last_name")} />
            </div>
            <div className="space-y-1.5 sm:col-span-2">
              <Label htmlFor="add-email">Email</Label>
              <Input id="add-email" type="email" value={form.email} onChange={set("email")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-company">Company</Label>
              <Input id="add-company" value={form.company} onChange={set("company")} />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="add-title">Job title</Label>
              <Input id="add-title" value={form.job_title} onChange={set("job_title")} />
            </div>
            <div className="space-y-1.5">
              <Label>Role</Label>
              <Select
                value={form.role}
                onValueChange={(v) => setForm((f) => ({ ...f, role: v as ParticipantRole }))}
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {ROLE_OPTIONS.map((r) => (
                    <SelectItem key={r.value} value={r.value}>
                      {r.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Status</Label>
              <Select
                value={form.status}
                onValueChange={(v) =>
                  setForm((f) => ({ ...f, status: v as NewParticipant["status"] }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="registered">Registered</SelectItem>
                  <SelectItem value="pending">Pending approval</SelectItem>
                  <SelectItem value="invited">Invited</SelectItem>
                </SelectContent>
              </Select>
            </div>
          </div>
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => onOpenChange(false)}>
              Cancel
            </Button>
            <Button type="submit" disabled={saving}>
              {saving ? "Adding…" : "Add person"}
            </Button>
          </DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}

export function ParticipantSheet({
  participant: p,
  canEdit,
  onClose,
  onSaveNotes,
  actions,
}: {
  participant: Participant | null;
  canEdit: boolean;
  /** Primary actions (check in, print badge, open lead) shown under the header. */
  actions?: React.ReactNode;
  onClose: () => void;
  onSaveNotes: (notes: string) => Promise<void>;
}) {
  const [notes, setNotes] = useState("");
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    setNotes(p?.notes ?? "");
  }, [p?.id, p?.notes]);

  const answers = Object.entries(p?.answers ?? {}).filter(
    ([, v]) => v !== null && v !== undefined && v !== "",
  );

  return (
    <Sheet open={Boolean(p)} onOpenChange={(o) => !o && onClose()}>
      <SheetContent className="w-full overflow-y-auto sm:max-w-md">
        {p ? (
          <div className="space-y-6 pb-6">
            <SheetHeader className="text-left">
              <SheetTitle>{p.display_name}</SheetTitle>
              <SheetDescription>
                {[p.job_title, p.company].filter(Boolean).join(" · ") || p.email || "—"}
              </SheetDescription>
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <StatusPill status={p.status} />
                <span className="text-xs text-gray-500">{roleLabel(p.role)}</span>
              </div>
            </SheetHeader>

            {actions ? <div className="flex flex-wrap gap-2">{actions}</div> : null}

            <dl className="grid grid-cols-3 gap-x-3 gap-y-2 text-sm">
              <dt className="text-gray-500">Email</dt>
              <dd className="col-span-2 break-all text-gray-900">{p.email || "—"}</dd>
              <dt className="text-gray-500">Phone</dt>
              <dd className="col-span-2 text-gray-900">{p.phone || "—"}</dd>
              <dt className="text-gray-500">Source</dt>
              <dd className="col-span-2 text-gray-900">{SOURCE_LABELS[p.source] ?? p.source}</dd>
              <dt className="text-gray-500">Ticket code</dt>
              <dd className="col-span-2 font-mono text-xs text-gray-900">{p.ticket_code}</dd>
              <dt className="text-gray-500">Registered</dt>
              <dd className="col-span-2 text-gray-900">{formatDateTime(p.registered_at)}</dd>
              <dt className="text-gray-500">Checked in</dt>
              <dd className="col-span-2 text-gray-900">{formatDateTime(p.checked_in_at)}</dd>
            </dl>

            {(p.pass_code || p.ticket_code) && (p.status === "registered" || p.status === "checked_in") ? (
              <div className="flex flex-col items-center gap-2 rounded-xl border border-gray-200 bg-white p-4">
                {/* Same value as the attendee's badge QR (the bare pass code), so either one scans in. */}
                <QRCodeSVG value={p.pass_code || p.ticket_code} size={168} level="M" aria-label="Check-in QR code" />
                <p className="font-mono text-xs tracking-widest text-gray-700">{p.pass_code || p.ticket_code}</p>
                <p className="text-center text-xs text-gray-500">
                  {p.status === "checked_in" ? "Already checked in." : "Scan at the entrance to check in."}
                </p>
              </div>
            ) : null}

            <Button
              variant="outline"
              size="sm"
              className="gap-1.5 text-xs"
              onClick={() => void copyTextToClipboard(p.portal_url, "Attendee link copied")}
            >
              <Link2 className="h-3.5 w-3.5" /> Copy attendee link
            </Button>

            {answers.length ? (
              <div className="space-y-2">
                <h4 className="text-xs font-semibold uppercase tracking-wide text-gray-500">Answers</h4>
                <dl className="space-y-2 text-sm">
                  {answers.map(([key, value]) => (
                    <div key={key}>
                      <dt className="text-xs text-gray-500">{key.replace(/^f_/, "").replace(/_/g, " ")}</dt>
                      <dd className="text-gray-900">
                        {Array.isArray(value) ? value.join(", ") : String(value)}
                      </dd>
                    </div>
                  ))}
                </dl>
              </div>
            ) : null}

            <div className="space-y-2">
              <Label htmlFor="participant-notes" className="text-xs font-semibold uppercase tracking-wide text-gray-500">
                Notes
              </Label>
              <Textarea
                id="participant-notes"
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                rows={4}
                disabled={!canEdit}
                placeholder="Only your team sees these notes."
              />
              {canEdit ? (
                <Button
                  size="sm"
                  disabled={saving || notes === (p.notes ?? "")}
                  onClick={async () => {
                    setSaving(true);
                    try {
                      await onSaveNotes(notes);
                    } catch (err: unknown) {
                      toast.error(err instanceof Error ? err.message : "Could not save notes");
                    } finally {
                      setSaving(false);
                    }
                  }}
                >
                  {saving ? "Saving…" : "Save notes"}
                </Button>
              ) : null}
            </div>
          </div>
        ) : null}
      </SheetContent>
    </Sheet>
  );
}
