"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import apiClient from "@/lib/apiClient";
import toast from "react-hot-toast";
import {
  CheckCircle2,
  CircleAlert,
  IdCard,
  Loader2,
  ScanLine,
  Trash2,
  Upload,
  XCircle,
} from "lucide-react";
import {
  LEAD_CARD_SCAN_ACCEPT,
  LEAD_CARD_SCAN_MAX_IMAGES,
  filterLeadCardScanFiles,
  getLeadCardScanBatch,
  leadCardScanBatchIsTerminal,
  runLeadCardScanViaPresign,
  type LeadCardScanBatch,
  type LeadCardScanItem,
} from "@/lib/leadCardScanService";
import { useWorkspaceBilling } from "@/lib/useWorkspaceBilling";
import { formatUsagePair } from "@/lib/planUsage";
import { PlanQuotaBanner } from "@/components/billing/PlanUpgradePanel";

type Step = "upload" | "uploading" | "processing" | "result";

type WorkspaceEvent = {
  id: string;
  name: string;
  start_date?: string | null;
};

const NO_EVENT_VALUE = "__none__";

interface BulkCardScanModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  /** Prefills the event selector (e.g. event leads tab or filtered leads page). */
  eventId?: string | null;
  /**
   * When true, event is fixed to `eventId` and the selector is hidden
   * (event leads context). Default false shows an optional event picker.
   */
  lockEvent?: boolean;
  onSuccess?: () => void;
  maxImages?: number;
}

function itemDisplayName(item: LeadCardScanItem): string {
  const extracted = item.extracted || {};
  const name =
    (extracted.display_name as string) ||
    [extracted.first_name, extracted.last_name].filter(Boolean).join(" ") ||
    (extracted.email as string) ||
    item.original_filename ||
    "Card";
  return String(name);
}

function itemExtraSummary(item: LeadCardScanItem): string {
  const extracted = item.extracted || {};
  const bits: string[] = [];
  const emails = Array.isArray(extracted.emails) ? extracted.emails : [];
  const phones = Array.isArray(extracted.phones) ? extracted.phones : [];
  if (emails.length > 1) bits.push(`${emails.length} emails`);
  if (phones.length > 1) bits.push(`${phones.length} phones`);
  const address = extracted.address as { raw?: string; city?: string } | string | undefined;
  const addressText =
    typeof address === "string"
      ? address
      : address?.raw || address?.city || "";
  if (addressText) bits.push("address");
  return bits.length ? ` · ${bits.join(" · ")}` : "";
}

export default function BulkCardScanModal({
  isOpen,
  onClose,
  workspaceId,
  eventId,
  lockEvent = false,
  onSuccess,
  maxImages = LEAD_CARD_SCAN_MAX_IMAGES,
}: BulkCardScanModalProps) {
  const [step, setStep] = useState<Step>("upload");
  const [files, setFiles] = useState<File[]>([]);
  const [enrich, setEnrich] = useState(false);
  const [selectedEventId, setSelectedEventId] = useState<string>(NO_EVENT_VALUE);
  const [submitting, setSubmitting] = useState(false);
  const [uploadDone, setUploadDone] = useState(0);
  const [batch, setBatch] = useState<LeadCardScanBatch | null>(null);
  const [dragOver, setDragOver] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const { quotaRemaining, usage, billingLoaded } = useWorkspaceBilling(
    isOpen ? workspaceId : null,
  );
  const scansRemaining = billingLoaded
    ? quotaRemaining("badge_scans")
    : null;
  const scanQuotaBlocked =
    scansRemaining !== null &&
    (scansRemaining <= 0 ||
      (files.length > 0 && files.length > scansRemaining));

  const previewUrls = useMemo(
    () => files.map((f) => URL.createObjectURL(f)),
    [files],
  );

  const showEventPicker = !lockEvent;

  const { data: eventsData, isLoading: eventsLoading } = useSWR(
    isOpen && workspaceId && showEventPicker
      ? `events-lead-card-scan-${workspaceId}`
      : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/events/`, { params: { page_size: 500 } }),
  );

  const workspaceEvents = useMemo((): WorkspaceEvent[] => {
    const raw = Array.isArray(eventsData)
      ? eventsData
      : eventsData?.results || eventsData?.data || [];
    return Array.isArray(raw) ? raw : [];
  }, [eventsData]);

  const effectiveEventId = lockEvent
    ? eventId || null
    : selectedEventId !== NO_EVENT_VALUE
      ? selectedEventId
      : null;

  useEffect(() => {
    return () => {
      previewUrls.forEach((url) => URL.revokeObjectURL(url));
    };
  }, [previewUrls]);

  const reset = useCallback(() => {
    setStep("upload");
    setFiles([]);
    setEnrich(false);
    setSelectedEventId(NO_EVENT_VALUE);
    setSubmitting(false);
    setUploadDone(0);
    setBatch(null);
    setDragOver(false);
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!isOpen) {
      reset();
      return;
    }
    setSelectedEventId(eventId || NO_EVENT_VALUE);
  }, [isOpen, eventId, reset]);

  useEffect(() => {
    return () => {
      if (pollRef.current) clearInterval(pollRef.current);
    };
  }, []);

  const addFiles = (incoming: FileList | File[]) => {
    const list = Array.from(incoming || []);
    if (!list.length) return;
    const { files: next, rejected } = filterLeadCardScanFiles(
      list,
      files,
      maxImages,
    );
    setFiles(next);
    if (rejected.length) {
      const first = rejected[0];
      toast.error(
        rejected.length === 1
          ? `${first.file.name}: ${first.reason}`
          : `${rejected.length} files skipped (JPEG/PNG, max ${maxImages}, 5 MB each)`,
      );
    }
  };

  const removeFile = (index: number) => {
    setFiles((prev) => prev.filter((_, i) => i !== index));
  };

  const stopPolling = () => {
    if (pollRef.current) {
      clearInterval(pollRef.current);
      pollRef.current = null;
    }
  };

  const startPolling = (batchId: string) => {
    stopPolling();
    const tick = async () => {
      try {
        const latest = await getLeadCardScanBatch(
          apiClient,
          workspaceId,
          batchId,
        );
        setBatch(latest);
        if (leadCardScanBatchIsTerminal(latest.status)) {
          stopPolling();
          setStep("result");
          const created = latest.stats?.created || 0;
          const recaptured = latest.stats?.recaptured || 0;
          if (created + recaptured > 0) {
            onSuccess?.();
          }
        }
      } catch {
        // Keep polling; transient blips are common during OCR.
      }
    };
    void tick();
    pollRef.current = setInterval(tick, 1500);
  };

  const handleStart = async () => {
    if (!files.length || submitting || scanQuotaBlocked) return;
    if (scansRemaining !== null && files.length > scansRemaining) {
      toast.error(
        `Only ${scansRemaining} scan${scansRemaining === 1 ? "" : "s"} remaining on your plan this month.`,
      );
      return;
    }
    setSubmitting(true);
    setUploadDone(0);
    setStep("uploading");
    try {
      const created = await runLeadCardScanViaPresign(apiClient, workspaceId, {
        files,
        eventId: effectiveEventId,
        enrich,
        onUploadProgress: (done) => setUploadDone(done),
      });
      setBatch(created);
      setStep("processing");
      startPolling(created.id);
    } catch (error: unknown) {
      setStep("upload");
      const err = error as {
        response?: { data?: { error?: string } };
        message?: string;
      };
      toast.error(
        err.response?.data?.error || err.message || "Failed to start card scan",
      );
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = () => {
    if (step === "processing" || step === "uploading") {
      toast("Scan continues in the background. Refresh leads shortly.");
    }
    stopPolling();
    onClose();
  };

  const stats = batch?.stats || {};
  const total = stats.total || files.length || 0;
  const done =
    (stats.completed || 0) + (stats.failed || 0) + (stats.skipped || 0);
  const progressPct = total ? Math.min(100, Math.round((done / total) * 100)) : 0;
  const items = batch?.items || [];

  return (
    <Dialog open={isOpen} onOpenChange={(open) => !open && handleClose()}>
      <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto sm:max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <ScanLine className="h-5 w-5 text-gray-700" />
            Scan cards & badges
          </DialogTitle>
          <DialogDescription>
            Upload business cards or event badge photos. We OCR each image,
            create or update leads
            {lockEvent && eventId ? " for this event" : ""}, and save the card
            image on the lead&apos;s assets.
          </DialogDescription>
        </DialogHeader>

        {step === "upload" ? (
          <div className="space-y-4 py-1">
            {billingLoaded && scansRemaining !== null ? (
              <PlanQuotaBanner
                workspaceId={workspaceId}
                showUpgrade={scanQuotaBlocked}
                message={
                  scansRemaining <= 0
                    ? `Badge scan limit reached (${formatUsagePair(usage?.badge_scans)} this month). Upgrade to scan more cards.`
                    : files.length > scansRemaining
                      ? `Only ${scansRemaining} scan${scansRemaining === 1 ? "" : "s"} left this month (${formatUsagePair(usage?.badge_scans)}). Remove some images or upgrade.`
                      : `${formatUsagePair(usage?.badge_scans)} scans used this month · ${scansRemaining} remaining.`
                }
                className={
                  scanQuotaBlocked
                    ? undefined
                    : "border-gray-200 bg-gray-50 text-gray-800"
                }
              />
            ) : null}
            <input
              ref={inputRef}
              type="file"
              accept={LEAD_CARD_SCAN_ACCEPT}
              multiple
              className="hidden"
              onChange={(e) => {
                if (e.target.files) addFiles(e.target.files);
                e.target.value = "";
              }}
            />
            <button
              type="button"
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={() => setDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                if (e.dataTransfer.files?.length) addFiles(e.dataTransfer.files);
              }}
              onClick={() => inputRef.current?.click()}
              className={cn(
                "flex w-full flex-col items-center justify-center rounded-lg border border-dashed px-4 py-10 text-center transition-colors",
                dragOver
                  ? "border-gray-900 bg-gray-50"
                  : "border-gray-300 bg-white hover:border-gray-400 hover:bg-gray-50",
              )}
            >
              <Upload className="mb-2 h-8 w-8 text-gray-400" />
              <p className="text-sm font-medium text-gray-900">
                Drop images here or click to browse
              </p>
              <p className="mt-1 text-xs text-gray-500">
                JPEG or PNG · up to {maxImages} images · 5 MB each
              </p>
            </button>

            {files.length > 0 ? (
              <div className="space-y-2">
                <div className="flex items-center justify-between text-sm">
                  <span className="font-medium text-gray-900">
                    {files.length} / {maxImages} selected
                  </span>
                  <button
                    type="button"
                    className="text-xs text-gray-500 hover:text-gray-800"
                    onClick={() => setFiles([])}
                  >
                    Clear all
                  </button>
                </div>
                <ul className="max-h-48 space-y-2 overflow-y-auto rounded-md border border-gray-200 p-2">
                  {files.map((file, index) => (
                    <li
                      key={`${file.name}-${file.size}-${file.lastModified}`}
                      className="flex items-center gap-3 rounded-md px-1 py-1 hover:bg-gray-50"
                    >
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={previewUrls[index]}
                        alt=""
                        className="h-10 w-10 rounded object-cover"
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm text-gray-900">
                          {file.name}
                        </p>
                        <p className="text-xs text-gray-500">
                          {(file.size / 1024).toFixed(0)} KB
                        </p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon"
                        className="h-8 w-8 shrink-0 text-gray-500"
                        onClick={() => removeFile(index)}
                        aria-label={`Remove ${file.name}`}
                      >
                        <Trash2 className="h-4 w-4" />
                      </Button>
                    </li>
                  ))}
                </ul>
              </div>
            ) : null}

            {showEventPicker ? (
              <div className="space-y-2 rounded-lg border border-gray-200 px-3 py-3">
                <Label htmlFor="card-scan-event" className="text-sm font-medium">
                  Event{" "}
                  <span className="font-normal text-gray-500">(optional)</span>
                </Label>
                <Select
                  value={selectedEventId}
                  onValueChange={setSelectedEventId}
                  disabled={eventsLoading}
                >
                  <SelectTrigger
                    id="card-scan-event"
                    className="h-9 border-gray-200 bg-white text-sm"
                  >
                    <SelectValue
                      placeholder={
                        eventsLoading ? "Loading events…" : "No event"
                      }
                    />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={NO_EVENT_VALUE}>No event</SelectItem>
                    {workspaceEvents.map((ev) => (
                      <SelectItem key={ev.id} value={String(ev.id)}>
                        {ev.name}
                        {ev.start_date ? ` · ${ev.start_date}` : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-gray-500">
                  Associate created leads with an event. Prefills from the
                  current leads filter when set.
                </p>
              </div>
            ) : null}

            <div className="flex items-start justify-between gap-4 rounded-lg border border-gray-200 px-3 py-3">
              <div className="space-y-0.5">
                <Label htmlFor="card-scan-enrich" className="text-sm font-medium">
                  Enrich contacts
                </Label>
                <p className="text-xs text-gray-500">
                  Off by default. When on, fill firmographics after OCR creates
                  each lead.
                </p>
              </div>
              <Switch
                id="card-scan-enrich"
                checked={enrich}
                onCheckedChange={setEnrich}
              />
            </div>
          </div>
        ) : null}

        {step === "uploading" ? (
          <div className="space-y-4 py-4">
            <div className="flex items-center gap-3">
              <Loader2 className="h-5 w-5 animate-spin text-gray-700" />
              <div>
                <p className="text-sm font-medium text-gray-900">
                  Uploading {uploadDone} of {files.length} to storage…
                </p>
                <p className="text-xs text-gray-500">
                  Images go directly to S3, then OCR starts automatically.
                </p>
              </div>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-gray-100">
              <div
                className="h-full rounded-full bg-gray-900 transition-all duration-300"
                style={{
                  width: `${
                    files.length
                      ? Math.min(
                          100,
                          Math.round((uploadDone / files.length) * 100),
                        )
                      : 0
                  }%`,
                }}
              />
            </div>
          </div>
        ) : null}

        {step === "processing" ? (
          <div className="space-y-4 py-4">
            <div className="flex items-center gap-3">
              <Loader2 className="h-5 w-5 animate-spin text-gray-700" />
              <div>
                <p className="text-sm font-medium text-gray-900">
                  Scanning {done} of {total}…
                </p>
                <p className="text-xs text-gray-500">
                  You can close this dialog; processing continues in the
                  background.
                </p>
              </div>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-gray-100">
              <div
                className="h-full rounded-full bg-gray-900 transition-all duration-300"
                style={{ width: `${progressPct}%` }}
              />
            </div>
            <div className="grid grid-cols-2 gap-2 text-xs text-gray-600 sm:grid-cols-4">
              <div>Created: {stats.created || 0}</div>
              <div>Updated: {stats.recaptured || 0}</div>
              <div>Skipped: {stats.skipped || 0}</div>
              <div>Failed: {stats.failed || 0}</div>
            </div>
          </div>
        ) : null}

        {step === "result" && batch ? (
          <div className="space-y-4 py-2">
            <div
              className={cn(
                "flex items-start gap-3 rounded-lg border px-3 py-3",
                batch.status === "failed"
                  ? "border-red-200 bg-red-50"
                  : batch.status === "partial"
                    ? "border-amber-200 bg-amber-50"
                    : "border-emerald-200 bg-emerald-50",
              )}
            >
              {batch.status === "failed" ? (
                <XCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-600" />
              ) : batch.status === "partial" ? (
                <CircleAlert className="mt-0.5 h-5 w-5 shrink-0 text-amber-600" />
              ) : (
                <CheckCircle2 className="mt-0.5 h-5 w-5 shrink-0 text-emerald-600" />
              )}
              <div className="text-sm">
                <p className="font-medium text-gray-900">
                  {stats.created || 0} created · {stats.recaptured || 0} updated
                  · {stats.skipped || 0} skipped · {stats.failed || 0} failed
                </p>
                <p className="mt-0.5 text-xs text-gray-600">
                  Card images are saved under each lead&apos;s Assets → Business
                  cards. Extra emails/phones and address are stored on the lead;
                  primary email/phone are used for identity.
                </p>
              </div>
            </div>

            {items.length > 0 ? (
              <ul className="max-h-56 space-y-1.5 overflow-y-auto rounded-md border border-gray-200 p-2">
                {items.map((item) => (
                  <li
                    key={item.id}
                    className="flex items-start gap-2 rounded px-1 py-1.5 text-sm"
                  >
                    <IdCard className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-medium text-gray-900">
                        {itemDisplayName(item)}
                      </p>
                      <p className="text-xs text-gray-500">
                        {item.outcome || item.status}
                        {itemExtraSummary(item)}
                        {item.error_message ? ` — ${item.error_message}` : ""}
                      </p>
                    </div>
                  </li>
                ))}
              </ul>
            ) : null}
          </div>
        ) : null}

        <DialogFooter className="gap-2 sm:gap-0">
          {step === "upload" ? (
            <>
              <Button type="button" variant="outline" onClick={handleClose}>
                Cancel
              </Button>
              <Button
                type="button"
                disabled={!files.length || submitting || scanQuotaBlocked}
                onClick={handleStart}
              >
                {submitting ? (
                  <>
                    <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                    Starting…
                  </>
                ) : (
                  <>Scan {files.length || ""} card{files.length === 1 ? "" : "s"}</>
                )}
              </Button>
            </>
          ) : null}
          {step === "uploading" || step === "processing" ? (
            <Button type="button" variant="outline" onClick={handleClose}>
              Close
            </Button>
          ) : null}
          {step === "result" ? (
            <Button type="button" onClick={handleClose}>
              Done
            </Button>
          ) : null}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
