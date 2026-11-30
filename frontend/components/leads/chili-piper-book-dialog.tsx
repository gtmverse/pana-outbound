import { useEffect, useMemo, useState } from "react";
import { format } from "date-fns";
import toast from "react-hot-toast";
import { HiOutlineArrowTopRightOnSquare, HiOutlineClipboard } from "react-icons/hi2";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { copyTextToClipboard } from "@/lib/copyToClipboard";
import {
  chiliPiperClient,
  missingFieldsFromError,
  type ChiliPiperMissingField,
  type ChiliPiperRouter,
  type ChiliPiperRouting,
} from "@/lib/integrations/chiliPiper";

type Mode = "link" | "slots";
type Step = "form" | "link" | "slots";

const WINDOWS = [
  { value: "1 day", label: "That day" },
  { value: "3 days", label: "3 days" },
  { value: "7 days", label: "7 days" },
  { value: "14 days", label: "14 days" },
];

type Props = {
  isOpen: boolean;
  onClose: () => void;
  lead: { id: string; first_name?: string; last_name?: string; email?: string | null };
  workspaceId: string;
  /** Called after a meeting is booked so the Demos list refreshes. */
  onBooked?: () => void;
};

function todayInput(): string {
  return format(new Date(), "yyyy-MM-dd");
}

/** Start of the chosen day in the browser's zone — or now, if that day is today. */
function intervalStart(dateInput: string): string {
  if (dateInput === todayInput()) return new Date().toISOString();
  const [y, m, d] = dateInput.split("-").map(Number);
  return new Date(y, m - 1, d).toISOString();
}

function browserTimezone(): string {
  try {
    return Intl.DateTimeFormat().resolvedOptions().timeZone || "";
  } catch {
    return "";
  }
}

export default function ChiliPiperBookDialog({ isOpen, onClose, lead, workspaceId, onBooked }: Props) {
  const [routers, setRouters] = useState<ChiliPiperRouter[]>([]);
  const [loadingRouters, setLoadingRouters] = useState(false);
  const [routerSlug, setRouterSlug] = useState("");
  const [mode, setMode] = useState<Mode>("link");
  const [day, setDay] = useState(todayInput());
  const [windowSize, setWindowSize] = useState("7 days");
  const [missingFields, setMissingFields] = useState<ChiliPiperMissingField[]>([]);
  const [overrides, setOverrides] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [step, setStep] = useState<Step>("form");
  const [routing, setRouting] = useState<ChiliPiperRouting | null>(null);
  const [selectedSlot, setSelectedSlot] = useState("");
  const [confirming, setConfirming] = useState(false);

  const loadRouters = async (refresh = false) => {
    setLoadingRouters(true);
    try {
      const result = await chiliPiperClient.getRouters(workspaceId, refresh);
      const active = result.routers.filter((r) => r.accepts_routing);
      setRouters(active);
      // Keep the user's pick on refresh; otherwise the admin's default routing link.
      const preferred = result.default_router_slug;
      setRouterSlug((current) =>
        active.some((r) => r.slug === current)
          ? current
          : active.find((r) => r.slug === preferred)?.slug || active[0]?.slug || "",
      );
      result.warnings?.forEach((w) => toast.error(w));
    } catch (error: any) {
      toast.error(error?.message || "Failed to load Chili Piper routers");
    } finally {
      setLoadingRouters(false);
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    setStep("form");
    setRouterSlug("");
    setRouting(null);
    setSelectedSlot("");
    setMissingFields([]);
    setOverrides({});
    void loadRouters();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, workspaceId]);

  // Router-specific fields don't carry over to a different router.
  useEffect(() => {
    setMissingFields([]);
    setOverrides({});
  }, [routerSlug]);

  const slotsByDay = useMemo(() => {
    const groups: { day: string; slots: string[] }[] = [];
    for (const slot of routing?.start_times ?? []) {
      const date = new Date(slot);
      if (Number.isNaN(date.getTime())) continue;
      const label = format(date, "EEE d MMM");
      const last = groups[groups.length - 1];
      if (last && last.day === label) last.slots.push(slot);
      else groups.push({ day: label, slots: [slot] });
    }
    return groups;
  }, [routing]);

  const handleSubmit = async () => {
    if (!routerSlug) {
      toast.error("Choose a router");
      return;
    }
    const unfilled = missingFields.filter((f) => !overrides[f.reference]?.trim());
    if (unfilled.length > 0) {
      toast.error(`Fill in: ${unfilled.map((f) => f.label).join(", ")}`);
      return;
    }
    setSubmitting(true);
    try {
      const result = await chiliPiperClient.book(workspaceId, {
        lead_id: lead.id,
        router_slug: routerSlug,
        timezone: browserTimezone() || undefined,
        form_overrides: Object.keys(overrides).length ? overrides : undefined,
        interval:
          mode === "slots" ? { starts_at: intervalStart(day), duration: windowSize } : undefined,
      });
      setRouting(result);
      setStep(result.status === "slots_offered" ? "slots" : "link");
    } catch (error: any) {
      const missing = missingFieldsFromError(error);
      if (missing.length > 0) {
        setMissingFields(missing);
        toast.error("This router needs a few more fields for this lead");
      } else {
        toast.error(error?.message || "Chili Piper could not route this lead");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleConfirm = async () => {
    if (!routing || !selectedSlot) return;
    setConfirming(true);
    try {
      await chiliPiperClient.confirm(workspaceId, {
        route_id: routing.route_id,
        start_time: selectedSlot,
      });
      toast.success(`Meeting booked for ${format(new Date(selectedSlot), "EEE d MMM, HH:mm")}`);
      onBooked?.();
      onClose();
    } catch (error: any) {
      toast.error(error?.message || "Chili Piper could not book that time");
    } finally {
      setConfirming(false);
    }
  };

  const leadName = [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.email || "this lead";
  const noSlotsReturned = step === "link" && mode === "slots";
  const assignmentNote = routing?.assignment_note ? (
    <p
      className={cn(
        "text-xs",
        routing.assigned_user_slug ? "text-gray-500" : "text-amber-700",
      )}
    >
      {routing.assignment_note}
    </p>
  ) : null;

  return (
    <Dialog open={isOpen} onOpenChange={(open) => (!open ? onClose() : undefined)}>
      <DialogContent className="sm:max-w-lg" {...({} as any)}>
        <DialogHeader className="space-y-2">
          <DialogTitle className="text-lg" {...({} as any)}>
            Book with Chili Piper
          </DialogTitle>
          <DialogDescription className="text-sm text-gray-500" {...({} as any)}>
            Route {leadName} through a Concierge router to the right rep.
          </DialogDescription>
        </DialogHeader>

        {step === "form" ? (
          <div className="space-y-4 py-2">
            <div>
              <div className="flex items-center justify-between">
                <Label>Router</Label>
                <button
                  type="button"
                  onClick={() => void loadRouters(true)}
                  disabled={loadingRouters}
                  className="text-xs text-primary hover:underline disabled:opacity-50"
                >
                  {loadingRouters ? "Loading…" : "Refresh"}
                </button>
              </div>
              {routers.length === 0 && !loadingRouters ? (
                <p className="mt-1 rounded-md border border-dashed border-gray-200 px-3 py-2 text-sm text-gray-500">
                  No active Concierge routers. Create one in Chili Piper, then refresh.
                </p>
              ) : (
                <Select value={routerSlug} onValueChange={setRouterSlug}>
                  <SelectTrigger className="mt-1">
                    <SelectValue placeholder={loadingRouters ? "Loading routers…" : "Choose a router"} />
                  </SelectTrigger>
                  <SelectContent>
                    {routers.map((r) => (
                      <SelectItem key={r.slug} value={r.slug}>
                        {r.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              )}
            </div>

            <div>
              <Label>How to book</Label>
              <div className="mt-1 grid grid-cols-2 gap-2">
                {(
                  [
                    { value: "link", title: "Send a booking link", hint: "The lead picks a time" },
                    { value: "slots", title: "Pick a time now", hint: "You book on their behalf" },
                  ] as const
                ).map((option) => (
                  <button
                    key={option.value}
                    type="button"
                    onClick={() => setMode(option.value)}
                    className={cn(
                      "rounded-lg border px-3 py-2 text-left transition-colors",
                      mode === option.value
                        ? "border-primary bg-primary/5"
                        : "border-gray-200 hover:bg-gray-50",
                    )}
                  >
                    <span className="block text-sm font-medium text-gray-900">{option.title}</span>
                    <span className="block text-xs text-gray-500">{option.hint}</span>
                  </button>
                ))}
              </div>
            </div>

            {mode === "slots" ? (
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label htmlFor="cp-from-day">From</Label>
                  <Input
                    id="cp-from-day"
                    type="date"
                    min={todayInput()}
                    value={day}
                    onChange={(e) => setDay(e.target.value || todayInput())}
                    className="mt-1"
                  />
                </div>
                <div>
                  <Label>Look ahead</Label>
                  <Select value={windowSize} onValueChange={setWindowSize}>
                    <SelectTrigger className="mt-1">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {WINDOWS.map((w) => (
                        <SelectItem key={w.value} value={w.value}>
                          {w.label}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            ) : null}

            {missingFields.length > 0 ? (
              <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50/60 p-3">
                <p className="text-xs text-amber-800">
                  This router requires fields the lead doesn&apos;t have. Fill them in for this booking:
                </p>
                {missingFields.map((field) => (
                  <div key={field.reference}>
                    <Label htmlFor={`cp-field-${field.reference}`}>{field.label}</Label>
                    <Input
                      id={`cp-field-${field.reference}`}
                      value={overrides[field.reference] ?? ""}
                      onChange={(e) =>
                        setOverrides((prev) => ({ ...prev, [field.reference]: e.target.value }))
                      }
                      className="mt-1 bg-white"
                    />
                  </div>
                ))}
              </div>
            ) : null}
          </div>
        ) : null}

        {step === "link" && routing ? (
          <div className="space-y-3 py-2">
            {noSlotsReturned ? (
              <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
                {routing.scheduling_allowed
                  ? "No open times in that window. Send the lead this booking link instead, or go back and widen the window."
                  : "This router doesn't allow booking on the lead's behalf. Send them the booking link instead."}
              </p>
            ) : (
              <p className="text-sm text-gray-600">
                Send this link to {leadName}. Chili Piper will book the meeting when they pick a time.
              </p>
            )}
            {routing.routing_link ? (
              <div className="flex items-center gap-2">
                <Input readOnly value={routing.routing_link} className="font-mono text-xs" />
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => void copyTextToClipboard(routing.routing_link, "Booking link copied")}
                  aria-label="Copy booking link"
                >
                  <HiOutlineClipboard className="h-4 w-4" />
                </Button>
                <Button size="sm" variant="outline" asChild>
                  <a href={routing.routing_link} target="_blank" rel="noopener noreferrer" aria-label="Open booking link">
                    <HiOutlineArrowTopRightOnSquare className="h-4 w-4" />
                  </a>
                </Button>
              </div>
            ) : (
              <p className="text-sm text-red-600">Chili Piper did not return a booking link.</p>
            )}
            <p className="text-xs text-gray-400">The link expires after a while — send it promptly.</p>
            {assignmentNote}
          </div>
        ) : null}

        {step === "slots" && routing ? (
          <div className="space-y-3 py-2">
            <p className="text-sm text-gray-600">
              Open times{routing.duration ? ` for a ${routing.duration} meeting` : ""} (your local time):
            </p>
            {assignmentNote}
            <div className="max-h-72 space-y-3 overflow-y-auto pr-1">
              {slotsByDay.map((group) => (
                <div key={group.day}>
                  <p className="mb-1.5 text-xs font-medium uppercase tracking-wide text-gray-500">
                    {group.day}
                  </p>
                  <div className="flex flex-wrap gap-1.5">
                    {group.slots.map((slot) => (
                      <button
                        key={slot}
                        type="button"
                        onClick={() => setSelectedSlot(slot)}
                        className={cn(
                          "rounded-md border px-2.5 py-1 text-sm tabular-nums transition-colors",
                          selectedSlot === slot
                            ? "border-primary bg-primary text-primary-foreground"
                            : "border-gray-200 text-gray-700 hover:bg-gray-50",
                        )}
                      >
                        {format(new Date(slot), "HH:mm")}
                      </button>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          </div>
        ) : null}

        <DialogFooter className="flex justify-end gap-2">
          {step === "form" ? (
            <>
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button
                onClick={() => void handleSubmit()}
                disabled={submitting || !routerSlug}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {submitting
                  ? "Routing…"
                  : mode === "slots"
                    ? "Find times"
                    : "Get booking link"}
              </Button>
            </>
          ) : null}
          {step === "link" ? (
            <>
              {noSlotsReturned ? (
                <Button variant="outline" onClick={() => setStep("form")}>
                  Back
                </Button>
              ) : null}
              <Button onClick={onClose}>Done</Button>
            </>
          ) : null}
          {step === "slots" ? (
            <>
              <Button variant="outline" onClick={() => setStep("form")} disabled={confirming}>
                Back
              </Button>
              <Button
                onClick={() => void handleConfirm()}
                disabled={!selectedSlot || confirming}
                className="bg-primary text-primary-foreground hover:bg-primary/90"
              >
                {confirming
                  ? "Booking…"
                  : selectedSlot
                    ? `Book ${format(new Date(selectedSlot), "EEE d MMM, HH:mm")}`
                    : "Pick a time"}
              </Button>
            </>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
