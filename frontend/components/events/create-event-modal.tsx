// @ts-nocheck
import { useCallback, useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import type { IconType } from "react-icons";
import {
  HiOutlineBuildingOffice2,
  HiOutlineCalendarDays,
  HiOutlineHandRaised,
  HiOutlineMagnifyingGlass,
  HiOutlineMapPin,
  HiOutlineUserGroup,
  HiOutlineVideoCamera,
} from "react-icons/hi2";
import apiClient from "@/lib/apiClient";
import { listAiSuggestedEvents, suggestDirectoryEvents } from "@/lib/eventsService";
import {
  buildCreateEventHref,
  eventTypesApiUrl,
  filterDiscoveredEvents,
  filterUpcomingDiscoveredEvents,
  filterTypesForParticipation,
  getTypeDisplayName,
  isTypeComingSoon,
  subtypesForType,
  typesListFromResponse,
} from "@/lib/eventCreateFlow";
import { filterAiAgainstDirectory } from "@/lib/eventSourceDedupe";
import { Button } from "@/components/ui/button";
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

type Step = "participation" | "owned" | "sponsored";

const FORMAT_ICONS: Record<string, IconType> = {
  meetup: HiOutlineUserGroup,
  full_event: HiOutlineCalendarDays,
  webinar: HiOutlineVideoCamera,
  in_person: HiOutlineCalendarDays,
  virtual: HiOutlineVideoCamera,
  hybrid: HiOutlineCalendarDays,
};

function iconForType(type: { metadata?: { format_key?: string } } | null | undefined) {
  if (!type) return HiOutlineCalendarDays;
  const key = (type.metadata?.format_key || "").toLowerCase();
  return FORMAT_ICONS[key] ?? HiOutlineCalendarDays;
}

function formatDiscoveredDate(d) {
  if (!d) return null;
  try {
    return new Date(d).toLocaleDateString(undefined, {
      month: "short",
      day: "numeric",
      year: "numeric",
    });
  } catch {
    return String(d).slice(0, 10);
  }
}

function ModalStepIndicator({ step }: { step: Step }) {
  const labels = {
    participation: "Step 1 of 2",
    owned: "Step 2 of 2",
    sponsored: "Step 2 of 2",
  };
  return (
    <p className="text-xs font-medium text-gray-400">{labels[step]}</p>
  );
}

export function CreateEventModal({
  open,
  onOpenChange,
  workspaceId,
  extraParams = {},
}) {
  const router = useRouter();
  const [step, setStep] = useState<Step>("participation");
  const [participation, setParticipation] = useState(null);
  const [ownedTypeId, setOwnedTypeId] = useState("");
  const [ownedSubtypeId, setOwnedSubtypeId] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [selectedDiscoveredId, setSelectedDiscoveredId] = useState(null);
  const [selectedDirectoryId, setSelectedDirectoryId] = useState(null);
  const [directoryResults, setDirectoryResults] = useState([]);
  const [directoryLoading, setDirectoryLoading] = useState(false);

  const resetState = useCallback(() => {
    setStep("participation");
    setParticipation(null);
    setOwnedTypeId("");
    setOwnedSubtypeId("");
    setSearchQuery("");
    setSelectedDiscoveredId(null);
    setSelectedDirectoryId(null);
    setDirectoryResults([]);
  }, []);

  useEffect(() => {
    if (!open) resetState();
  }, [open, resetState]);

  const { data: types } = useSWR(
    open && workspaceId ? eventTypesApiUrl(workspaceId) : null,
    (url) => apiClient.fetch(url),
  );
  const typesArray = typesListFromResponse(types);
  const ownedTypes = filterTypesForParticipation(typesArray, "owned");
  const selectedOwnedType = ownedTypes.find((type) => type.type_id === ownedTypeId);
  const ownedSubtypeOptions = subtypesForType(selectedOwnedType);

  const { data: discoveredData, isLoading: discoveredLoading } = useSWR(
    open && workspaceId && step === "sponsored"
      ? ["create-modal-discovered", workspaceId]
      : null,
    () => listAiSuggestedEvents(workspaceId, { sort: "date" }),
    { revalidateOnFocus: false },
  );

  const discoveredResults = useMemo(() => {
    const available = filterUpcomingDiscoveredEvents(
      (discoveredData?.results || []).filter((row) => !row.is_converted),
    );
    const filtered = filterDiscoveredEvents(available, searchQuery);
    return filterAiAgainstDirectory(directoryResults, filtered);
  }, [discoveredData?.results, searchQuery, directoryResults]);

  useEffect(() => {
    if (!open || step !== "sponsored" || !workspaceId) return;
    const q = searchQuery.trim();
    if (q.length < 2) {
      setDirectoryResults([]);
      return;
    }
    let cancelled = false;
    const timer = setTimeout(async () => {
      setDirectoryLoading(true);
      try {
        const res = await suggestDirectoryEvents(workspaceId, q);
        if (!cancelled) setDirectoryResults(res.results || []);
      } catch {
        if (!cancelled) setDirectoryResults([]);
      } finally {
        if (!cancelled) setDirectoryLoading(false);
      }
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [open, step, workspaceId, searchQuery]);

  useEffect(() => {
    if (!ownedTypes.length) {
      setOwnedTypeId("");
      return;
    }
    const stillValid = ownedTypes.some((type) => type.type_id === ownedTypeId);
    if (!stillValid) {
      setOwnedTypeId(ownedTypes[0]?.type_id || "");
    }
  }, [ownedTypes, ownedTypeId]);

  useEffect(() => {
    if (
      ownedSubtypeId &&
      !ownedSubtypeOptions.some((subtype) => subtype.subtype_id === ownedSubtypeId)
    ) {
      setOwnedSubtypeId("");
    }
  }, [ownedTypeId, ownedSubtypeId, ownedSubtypeOptions]);

  const navigateToCreate = (params) => {
    if (!workspaceId) return;
    const href = buildCreateEventHref(workspaceId, {
      ...extraParams,
      ...params,
    });
    onOpenChange(false);
    router.push(href);
  };

  const handleOwnedProceed = () => {
    navigateToCreate({
      participation: "owned",
      ...(ownedTypeId ? { event_type: ownedTypeId } : {}),
      ...(ownedSubtypeId ? { event_subtype: ownedSubtypeId } : {}),
    });
  };

  const handleSponsoredProceed = () => {
    if (selectedDirectoryId) {
      navigateToCreate({
        participation: "sponsored",
        directory_entry_id: selectedDirectoryId,
      });
      return;
    }
    if (selectedDiscoveredId) {
      navigateToCreate({
        participation: "sponsored",
        discovered_id: selectedDiscoveredId,
      });
      return;
    }
    navigateToCreate({ participation: "sponsored" });
  };

  const hasSponsoredSelection = Boolean(
    selectedDirectoryId || selectedDiscoveredId,
  );

  const handleParticipationNext = () => {
    if (participation === "owned") setStep("owned");
    if (participation === "sponsored") setStep("sponsored");
  };

  const ownedCanProceed =
    Boolean(selectedOwnedType) &&
    !isTypeComingSoon(selectedOwnedType) &&
    Boolean(ownedSubtypeId);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex max-h-[85vh] max-w-lg flex-col gap-0 overflow-hidden rounded-lg border-[#e5e7eb] p-0 shadow-lg">
        <div className="shrink-0 border-b border-[#e5e7eb] px-6 py-4">
          <DialogHeader className="space-y-1 text-left">
            <ModalStepIndicator step={step} />
            <DialogTitle className="text-base font-semibold text-gray-900">
              {step === "participation" && "Create event"}
              {step === "owned" && "Choose event type"}
              {step === "sponsored" && "Find sponsored event"}
            </DialogTitle>
            <DialogDescription className="text-sm text-gray-500">
              {step === "participation" &&
                "Is this an event you run, or one you are sponsoring?"}
              {step === "owned" &&
                "Select the format and subtype — we will prefill the create form."}
              {step === "sponsored" &&
                "Search discovered events to prefill details, or create manually."}
            </DialogDescription>
          </DialogHeader>
        </div>

        <div
          className={cn(
            "overflow-y-auto px-6 py-5",
            step === "sponsored"
              ? "max-h-[min(52vh,440px)]"
              : "min-h-[11rem]",
          )}
        >
          {step === "participation" && (
            <div className="grid gap-3 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setParticipation("owned")}
                className={cn(
                  "flex flex-col items-start gap-3 rounded-lg border p-4 text-left transition-colors",
                  participation === "owned"
                    ? "border-gray-300 bg-gray-50 ring-1 ring-gray-200"
                    : "border-[#e5e7eb] bg-white hover:border-gray-300 hover:bg-gray-50/50",
                )}
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-md bg-gray-100 text-gray-600">
                  <HiOutlineBuildingOffice2 className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-900">Owned</p>
                  <p className="mt-1 text-xs leading-relaxed text-gray-500">
                    Events your company organizes and runs.
                  </p>
                </div>
              </button>

              <button
                type="button"
                onClick={() => setParticipation("sponsored")}
                className={cn(
                  "flex flex-col items-start gap-3 rounded-lg border p-4 text-left transition-colors",
                  participation === "sponsored"
                    ? "border-gray-300 bg-gray-50 ring-1 ring-gray-200"
                    : "border-[#e5e7eb] bg-white hover:border-gray-300 hover:bg-gray-50/50",
                )}
              >
                <div className="flex h-9 w-9 items-center justify-center rounded-md bg-gray-100 text-gray-600">
                  <HiOutlineHandRaised className="h-4 w-4" />
                </div>
                <div>
                  <p className="text-sm font-medium text-gray-900">Sponsored</p>
                  <p className="mt-1 text-xs leading-relaxed text-gray-500">
                    External events you participate in or sponsor.
                  </p>
                </div>
              </button>
            </div>
          )}

          {step === "owned" && (
            <div className="space-y-5">
              <div
                className={cn(
                  "grid gap-1 rounded-md bg-gray-100/80 p-1",
                  ownedTypes.length <= 3 ? "grid-cols-3" : "grid-cols-2 sm:grid-cols-3",
                )}
                role="tablist"
                aria-label="Event format"
              >
                {ownedTypes.map((type) => {
                  const selected = ownedTypeId === type.type_id;
                  const comingSoon = isTypeComingSoon(type);
                  const Icon = iconForType(type);
                  return (
                    <button
                      key={type.type_id}
                      type="button"
                      role="tab"
                      aria-selected={selected}
                      disabled={comingSoon}
                      onClick={() => setOwnedTypeId(type.type_id)}
                      className={cn(
                        "relative flex items-center justify-center gap-1.5 rounded-md px-2 py-2 text-sm font-medium transition-colors",
                        comingSoon && "cursor-not-allowed opacity-50",
                        selected
                          ? "bg-white text-gray-900 shadow-sm"
                          : "text-gray-500 hover:text-gray-800",
                      )}
                    >
                      <Icon className="h-4 w-4 shrink-0" aria-hidden />
                      {getTypeDisplayName(type)}
                      {comingSoon ? (
                        <span className="ml-1 rounded bg-gray-200 px-1 py-0.5 text-[10px] font-medium text-gray-600">
                          Soon
                        </span>
                      ) : null}
                    </button>
                  );
                })}
              </div>

              <div className="space-y-2">
                <Label
                  htmlFor="owned-subtype"
                  className="text-xs font-medium text-gray-600"
                >
                  Subtype
                </Label>
                <Select
                  value={ownedSubtypeId || undefined}
                  onValueChange={setOwnedSubtypeId}
                  disabled={
                    !ownedSubtypeOptions.length || isTypeComingSoon(selectedOwnedType)
                  }
                >
                  <SelectTrigger id="owned-subtype" className="h-9 text-sm">
                    <SelectValue
                      placeholder={
                        isTypeComingSoon(selectedOwnedType)
                          ? `${getTypeDisplayName(selectedOwnedType)} coming soon`
                          : "Select subtype"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    {ownedSubtypeOptions.map((subtype) => (
                      <SelectItem key={subtype.subtype_id} value={subtype.subtype_id}>
                        {subtype.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>
          )}

          {step === "sponsored" && (
            <div className="space-y-3">
              <button
                type="button"
                onClick={() => {
                  setSelectedDiscoveredId(null);
                  setSelectedDirectoryId(null);
                  handleSponsoredProceed();
                }}
                className="w-full rounded-lg border border-dashed border-[#e5e7eb] px-3 py-2.5 text-sm font-medium text-gray-500 transition-colors hover:border-gray-300 hover:bg-gray-50 hover:text-gray-800"
              >
                Create event manually without prefill
              </button>

              <div className="relative flex items-center">
                <div className="h-px flex-1 bg-[#e5e7eb]" />
                <span className="px-3 text-xs font-medium uppercase tracking-wide text-gray-400">
                  or
                </span>
                <div className="h-px flex-1 bg-[#e5e7eb]" />
              </div>

              <div className="relative">
                <HiOutlineMagnifyingGlass
                  className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                  aria-hidden
                />
                <input
                  type="search"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Search events e.g. SaaStr, AWS re:Invent…"
                  className="h-9 w-full rounded-md border border-[#e5e7eb] bg-white pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-300 focus:outline-none focus:ring-1 focus:ring-gray-200"
                  autoFocus
                />
              </div>

              {directoryLoading || discoveredLoading ? (
                <p className="py-8 text-center text-sm text-gray-500">
                  Searching events…
                </p>
              ) : directoryResults.length === 0 && discoveredResults.length === 0 ? (
                <div className="rounded-lg border border-dashed border-[#e5e7eb] bg-gray-50/50 px-4 py-8 text-center">
                  <HiOutlineCalendarDays className="mx-auto mb-2 h-7 w-7 text-gray-300" />
                  <p className="text-sm font-medium text-gray-900">
                    {searchQuery.trim().length < 2
                      ? "Type at least 2 characters to search"
                      : "No matching events"}
                  </p>
                  <p className="mt-1 text-xs text-gray-500">
                    Try another search or create the event manually.
                  </p>
                </div>
              ) : (
                <ul className="space-y-1.5">
                  {directoryResults.map((row) => {
                    const selected = selectedDirectoryId === row.id;
                    const location = [row.city || row.location, row.country]
                      .filter(Boolean)
                      .join(", ");
                    const dateLabel = formatDiscoveredDate(row.start_date);
                    return (
                      <li key={`dir-${row.id}`}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDirectoryId(row.id);
                            setSelectedDiscoveredId(null);
                          }}
                          className={cn(
                            "flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
                            selected
                              ? "border-violet-300 bg-violet-50"
                              : "border-[#e5e7eb] bg-white hover:border-gray-300 hover:bg-gray-50/50",
                          )}
                        >
                          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-violet-100 text-violet-600">
                            <HiOutlineBuildingOffice2 className="h-4 w-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-gray-900">
                              {row.name}
                            </p>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-gray-500">
                              <span className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-medium text-violet-700">
                                Curated
                              </span>
                              {dateLabel ? <span>{dateLabel}</span> : null}
                              {location ? (
                                <span className="inline-flex items-center gap-1">
                                  <HiOutlineMapPin className="h-3 w-3" />
                                  {location}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                  {discoveredResults.map((row) => {
                    const name =
                      row.event_name || row.payload?.event_name || "Untitled";
                    const selected = selectedDiscoveredId === row.id;
                    const location = [row.city, row.country]
                      .filter(Boolean)
                      .join(", ");
                    const dateLabel = formatDiscoveredDate(row.start_date);

                    return (
                      <li key={row.id}>
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedDiscoveredId(row.id);
                            setSelectedDirectoryId(null);
                          }}
                          className={cn(
                            "flex w-full items-start gap-3 rounded-lg border px-3 py-2.5 text-left transition-colors",
                            selected
                              ? "border-gray-300 bg-gray-50"
                              : "border-[#e5e7eb] bg-white hover:border-gray-300 hover:bg-gray-50/50",
                          )}
                        >
                          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-gray-100 text-gray-500">
                            <HiOutlineCalendarDays className="h-4 w-4" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-sm font-medium text-gray-900">
                              {name}
                            </p>
                            <div className="mt-0.5 flex flex-wrap gap-x-3 gap-y-0.5 text-xs text-gray-500">
                              {dateLabel ? <span>{dateLabel}</span> : null}
                              {location ? (
                                <span className="inline-flex items-center gap-1">
                                  <HiOutlineMapPin className="h-3 w-3" />
                                  {location}
                                </span>
                              ) : null}
                            </div>
                          </div>
                        </button>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>
          )}
        </div>

        <DialogFooter className="shrink-0 border-t border-[#e5e7eb] px-6 py-4 sm:justify-between">
          {step !== "participation" ? (
            <Button
              type="button"
              variant="ghost"
              onClick={() => setStep("participation")}
              className="h-9 px-3 text-sm text-gray-600"
            >
              Back
            </Button>
          ) : (
            <span />
          )}

          <div className="flex gap-2">
            <Button
              type="button"
              variant="outline"
              onClick={() => onOpenChange(false)}
              className="h-9 border-gray-200 px-3 text-sm"
            >
              Cancel
            </Button>

            {step === "participation" && (
              <Button
                type="button"
                disabled={!participation}
                onClick={handleParticipationNext}
                className="h-9 px-3 text-sm"
              >
                Next
              </Button>
            )}

            {step === "owned" && (
              <Button
                type="button"
                disabled={!ownedCanProceed}
                onClick={handleOwnedProceed}
                className="h-9 px-3 text-sm"
              >
                Create
              </Button>
            )}

            {step === "sponsored" && (
              <Button
                type="button"
                disabled={!hasSponsoredSelection}
                onClick={handleSponsoredProceed}
                className="h-9 px-3 text-sm"
              >
                {hasSponsoredSelection ? "Create with prefill" : "Create"}
              </Button>
            )}
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
