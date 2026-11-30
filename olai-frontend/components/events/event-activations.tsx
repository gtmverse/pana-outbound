// @ts-nocheck
import Link from "next/link";
import { useCallback, useEffect, useMemo, useState } from "react";
import toast from "react-hot-toast";
import { HiOutlinePlus, HiOutlineQrCode, HiOutlineUsers } from "react-icons/hi2";

import {
  EventMetricGrid,
  EventMetricTile,
  EventTabEmptyState,
  EventTabSection,
} from "@/components/events/event-tab-ui";
import CreateQRModal from "@/components/qr/CreateQRModal";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { SectionLoader } from "@/components/ui/loader";
import { Textarea } from "@/components/ui/textarea";
import {
  createEventActivation,
  createTouchpointType,
  deleteEventActivation,
  listActivationAttendees,
  listEventActivations,
  listTouchpointTypes,
  updateEventActivation,
  type ActivationAttendee,
  type EventActivation,
  type TouchpointType,
} from "@/lib/eventActivationsService";
import { formatMoney } from "@/lib/formatMoney";
import {
  appendLandingShareUtmParams,
  resolveEventShareUtm,
} from "@/lib/landingShareUrl";
import {
  getPublicShareUrl,
  normalizeShareUrlOrigin,
} from "@/lib/publicShareUrl";
import { leadSourceLabel } from "@/lib/leadSource";
import { workspacePath } from "@/lib/workspacePath";

export default function EventActivations({
  eventId,
  workspaceId,
  event,
  permissions,
  workspaceSlug,
  subdomainEnabled,
}) {
  const canCreate = !permissions || permissions.canCreate;
  const canEdit = !permissions || permissions.canEdit;
  const canDelete = !permissions || permissions.canDelete;

  const [loading, setLoading] = useState(true);
  const [items, setItems] = useState([]);
  const [types, setTypes] = useState([]);
  const [dialogOpen, setDialogOpen] = useState(false);
  const [editing, setEditing] = useState(null);
  const [saving, setSaving] = useState(false);
  const [customTypeOpen, setCustomTypeOpen] = useState(false);

  const [name, setName] = useState("");
  const [touchpointTypeId, setTouchpointTypeId] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");

  const [customTypeName, setCustomTypeName] = useState("");

  const [qrOpen, setQrOpen] = useState(false);
  const [qrActivationId, setQrActivationId] = useState("");
  const [qrLabel, setQrLabel] = useState("");

  const [attendeesOpen, setAttendeesOpen] = useState(false);
  const [attendeesLoading, setAttendeesLoading] = useState(false);
  const [attendeesFor, setAttendeesFor] = useState(null);
  const [attendees, setAttendees] = useState([]);

  const currency =
    event?.default_expense_currency ||
    event?.allocated_budget_currency ||
    "USD";

  const eventPublicUrl = useMemo(() => {
    if (!event?.id) return "";
    const canonical = getPublicShareUrl({
      workspaceSlug,
      subdomainEnabled,
      type: "event",
      id: event.id,
    });
    const rawBase = event.landing_page_url || canonical;
    const base = normalizeShareUrlOrigin(rawBase, canonical);
    return appendLandingShareUtmParams(base, {
      eventId: event.id,
      eventName: event.name,
      workspaceSlug,
      shareUtm: resolveEventShareUtm(event),
    });
  }, [event, workspaceSlug, subdomainEnabled]);

  const load = useCallback(async () => {
    if (!workspaceId || !eventId) return;
    setLoading(true);
    try {
      const [activations, touchpointTypes] = await Promise.all([
        listEventActivations(workspaceId, eventId),
        listTouchpointTypes(workspaceId),
      ]);
      setItems(activations);
      setTypes(touchpointTypes);
      setTouchpointTypeId((prev) => prev || touchpointTypes[0]?.id || "");
    } catch {
      toast.error("Failed to load activities");
    } finally {
      setLoading(false);
    }
  }, [workspaceId, eventId]);

  useEffect(() => {
    void load();
  }, [load]);

  const totals = useMemo(() => {
    let spent = 0;
    let leads = 0;
    for (const row of items) {
      const m = row.metrics || {};
      spent += Number(m.total_spent) || 0;
      leads += Number(m.lead_scan_count) || 0;
    }
    return { spent, leads, count: items.length };
  }, [items]);

  const selectableTypes = useMemo(() => {
    return types.filter(
      (t) =>
        t.is_active ||
        (editing && String(t.id) === String(editing.touchpoint_type)),
    );
  }, [types, editing]);

  const resetForm = () => {
    setName("");
    setLocation("");
    setDescription("");
    setTouchpointTypeId(types[0]?.id || "");
    setEditing(null);
  };

  const openCreate = () => {
    resetForm();
    setDialogOpen(true);
  };

  const openEdit = (row: EventActivation) => {
    setEditing(row);
    setName(row.name || "");
    setTouchpointTypeId(row.touchpoint_type || types[0]?.id || "");
    setLocation(row.location || "");
    setDescription(row.description || "");
    setDialogOpen(true);
  };

  const openCreateQr = (row: EventActivation) => {
    setQrActivationId(row.id);
    setQrLabel(row.name || "");
    setQrOpen(true);
  };

  const openAttendees = async (row: EventActivation) => {
    setAttendeesFor(row);
    setAttendeesOpen(true);
    setAttendeesLoading(true);
    setAttendees([]);
    try {
      const data = await listActivationAttendees(
        workspaceId,
        eventId,
        row.id,
        { limit: 100 },
      );
      setAttendees(data?.results || []);
    } catch {
      toast.error("Failed to load people for this activity");
    } finally {
      setAttendeesLoading(false);
    }
  };

  const onSave = async () => {
    if (!name.trim() || !touchpointTypeId) {
      toast.error("Name and type are required");
      return;
    }
    setSaving(true);
    const payload = {
      name: name.trim(),
      touchpoint_type: touchpointTypeId,
      location: location.trim() || undefined,
      description: description.trim() || undefined,
    };
    try {
      if (editing?.id) {
        await updateEventActivation(workspaceId, eventId, editing.id, payload);
        toast.success("Activity updated");
      } else {
        await createEventActivation(workspaceId, eventId, payload);
        toast.success("Activity created");
      }
      setDialogOpen(false);
      resetForm();
      void load();
    } catch {
      toast.error(
        editing?.id ? "Failed to update activity" : "Failed to create activity",
      );
    } finally {
      setSaving(false);
    }
  };

  const onCreateCustomType = async () => {
    if (!customTypeName.trim()) {
      toast.error("Type name is required");
      return;
    }
    try {
      const created = await createTouchpointType(workspaceId, {
        name: customTypeName.trim(),
      });
      setTypes((prev) =>
        [...prev, created].sort((a, b) => a.sort_order - b.sort_order),
      );
      setTouchpointTypeId(created.id);
      setCustomTypeOpen(false);
      setCustomTypeName("");
      toast.success("Custom type added");
    } catch (err) {
      const msg =
        err?.response?.data?.name?.[0] ||
        err?.response?.data?.detail ||
        "Failed to create type";
      toast.error(String(msg));
    }
  };

  const onDelete = async (activation: EventActivation) => {
    if (!canDelete) return;
    if (!window.confirm(`Delete “${activation.name}”?`)) return;
    try {
      await deleteEventActivation(workspaceId, eventId, activation.id);
      setItems((prev) => prev.filter((x) => x.id !== activation.id));
      toast.success("Activity deleted");
    } catch {
      toast.error("Failed to delete activity");
    }
  };

  if (loading) {
    return <SectionLoader label="Loading activities…" />;
  }

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <EventMetricGrid>
        <EventMetricTile label="Activities" value={totals.count} />
        <EventMetricTile
          label="Spent"
          value={formatMoney(totals.spent, currency)}
        />
        <EventMetricTile label="People (leads)" value={totals.leads} />
      </EventMetricGrid>

      <EventTabSection
        title="Event activities"
        action={
          canCreate ? (
            <Button size="sm" onClick={openCreate}>
              <HiOutlinePlus className="mr-1.5 h-4 w-4" />
              Add activity
            </Button>
          ) : null
        }
      >
        {items.length === 0 ? (
          <EventTabEmptyState
            title="No activities yet"
            description="Add booth, demo room, branding, or hospitality activities to track spend and QR responses."
            action={
              canCreate ? (
                <Button size="sm" onClick={openCreate}>
                  Add activity
                </Button>
              ) : null
            }
          />
        ) : (
          <div className="divide-y divide-gray-100 overflow-hidden rounded-xl border border-gray-200 bg-white">
            {items.map((row) => {
              const metrics = row.metrics || {};
              return (
                <div
                  key={row.id}
                  className="flex flex-col gap-3 px-4 py-4 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className="inline-block h-2.5 w-2.5 rounded-full"
                        style={{
                          backgroundColor:
                            row.touchpoint_type_color || "#6B7280",
                        }}
                      />
                      <p className="truncate text-sm font-semibold text-gray-900">
                        {row.name}
                      </p>
                      <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">
                        {row.touchpoint_type_name || "Type"}
                      </span>
                    </div>
                    {row.location ? (
                      <p className="mt-1 text-xs text-gray-500">{row.location}</p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap items-center gap-3 text-xs text-gray-600 sm:gap-4">
                    <span>
                      Spent{" "}
                      <strong className="text-gray-900">
                        {formatMoney(metrics.total_spent || 0, currency)}
                      </strong>
                    </span>
                    <span>
                      QR{" "}
                      <strong className="text-gray-900">
                        {metrics.qr_count || 0}
                      </strong>
                    </span>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1 font-medium text-gray-700 hover:text-gray-900 hover:underline"
                      onClick={() => void openAttendees(row)}
                    >
                      <HiOutlineUsers className="h-3.5 w-3.5" />
                      People{" "}
                      <strong className="text-gray-900">
                        {metrics.lead_scan_count || 0}
                      </strong>
                    </button>
                    {canCreate ? (
                      <button
                        type="button"
                        className="inline-flex items-center gap-1 font-medium text-blue-600 hover:underline"
                        onClick={() => openCreateQr(row)}
                      >
                        <HiOutlineQrCode className="h-3.5 w-3.5" />
                        Create QR
                      </button>
                    ) : null}
                    {canEdit ? (
                      <button
                        type="button"
                        className="font-medium text-gray-700 hover:underline"
                        onClick={() => openEdit(row)}
                      >
                        Edit
                      </button>
                    ) : null}
                    {canDelete ? (
                      <button
                        type="button"
                        className="text-red-600 hover:underline"
                        onClick={() => void onDelete(row)}
                      >
                        Delete
                      </button>
                    ) : null}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </EventTabSection>

      <Dialog
        open={dialogOpen}
        onOpenChange={(open) => {
          setDialogOpen(open);
          if (!open) resetForm();
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              {editing ? "Edit activity" : "Add activity"}
            </DialogTitle>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-1.5">
              <Label>Name</Label>
              <Input
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Main exhibition booth"
              />
            </div>
            <div className="space-y-1.5">
              <div className="flex items-center justify-between">
                <Label>Activity type</Label>
                <button
                  type="button"
                  className="text-xs font-medium text-blue-600 hover:underline"
                  onClick={() => setCustomTypeOpen(true)}
                >
                  + Custom type
                </button>
              </div>
              <Select
                value={touchpointTypeId}
                onValueChange={setTouchpointTypeId}
              >
                <SelectTrigger>
                  <SelectValue placeholder="Select activity type" />
                </SelectTrigger>
                <SelectContent>
                  {selectableTypes.map((t: TouchpointType) => (
                    <SelectItem key={t.id} value={t.id}>
                      {t.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label>Location</Label>
              <Input
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Hall B · Booth 214"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Description</Label>
              <Textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                rows={3}
                placeholder="Optional notes"
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setDialogOpen(false);
                resetForm();
              }}
            >
              Cancel
            </Button>
            <Button disabled={saving} onClick={() => void onSave()}>
              {saving ? "Saving…" : editing ? "Save changes" : "Create"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog open={customTypeOpen} onOpenChange={setCustomTypeOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Custom activity type</DialogTitle>
          </DialogHeader>
          <div className="space-y-1.5 py-2">
            <Label>Name</Label>
            <Input
              value={customTypeName}
              onChange={(e) => setCustomTypeName(e.target.value)}
              placeholder="Photo Booth"
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setCustomTypeOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void onCreateCustomType()}>Add type</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={attendeesOpen}
        onOpenChange={(open) => {
          setAttendeesOpen(open);
          if (!open) {
            setAttendeesFor(null);
            setAttendees([]);
          }
        }}
      >
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>
              People — {attendeesFor?.name || "Activity"}
            </DialogTitle>
          </DialogHeader>
          <div className="max-h-[24rem] overflow-y-auto py-1">
            {attendeesLoading ? (
              <SectionLoader label="Loading people…" />
            ) : attendees.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500">
                No identified leads yet. Gate the QR or link a form so scans can
                attach to people.
              </p>
            ) : (
              <ul className="divide-y divide-gray-100 rounded-lg border border-gray-200">
                {attendees.map((person: ActivationAttendee) => {
                  const href = workspacePath(
                    workspaceId,
                    `/leads/${person.slug || person.id}`,
                  );
                  return (
                    <li key={person.id}>
                      <Link
                        href={href}
                        className="flex items-start justify-between gap-3 px-3 py-2.5 hover:bg-gray-50"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-sm font-medium text-gray-900">
                            {person.display_name || person.email || "Lead"}
                          </p>
                          <p className="truncate text-xs text-gray-500">
                            {[person.email, person.company]
                              .filter(Boolean)
                              .join(" · ") || "—"}
                          </p>
                        </div>
                        <span className="shrink-0 rounded bg-gray-100 px-1.5 py-0.5 text-[11px] text-gray-600">
                          {leadSourceLabel(person.source)}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setAttendeesOpen(false)}>
              Close
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {eventPublicUrl ? (
        <CreateQRModal
          open={qrOpen}
          onOpenChange={(open) => {
            setQrOpen(open);
            if (!open) {
              setQrActivationId("");
              setQrLabel("");
            }
          }}
          workspaceId={workspaceId}
          eventId={eventId}
          eventPublicUrl={eventPublicUrl}
          workspaceSlug={workspaceSlug}
          subdomainEnabled={subdomainEnabled}
          initialActivationId={qrActivationId}
          initialLabel={qrLabel}
          onCreated={() => {
            void load();
          }}
        />
      ) : null}
    </div>
  );
}
