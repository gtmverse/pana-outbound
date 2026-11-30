import { useState, useMemo, useEffect } from "react";
import useSWR, { useSWRConfig } from "swr";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Loader2 } from "lucide-react";
import apiClient from "@/lib/apiClient";
import toast from "react-hot-toast";
import { isContactsQuotaError } from "@/components/leads/IndividualContactsLimitDialog";
import LeadImportColumnMapping, {
  validateColumnMapping,
} from "@/components/leads/LeadImportColumnMapping";
import {
  isIgnoredImportHeader,
  mappingFromSuggestion,
  mappingToPayload,
  type LeadImportCustomFieldDefinition,
  type LeadImportEnrichmentStatus,
  type LeadImportFieldValue,
  type LeadImportPreviewResponse,
  type LeadImportWarning,
} from "@/lib/lead-import-fields";
import { cn } from "@/lib/utils";

interface BulkImportModalProps {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  onSuccess: () => void;
  eventId?: string | null;
  onContactLimit?: () => void;
}

type Step = "upload" | "mapping" | "importing" | "result";

type WorkspaceEvent = {
  id: string;
  name: string;
  start_date?: string | null;
};

const NO_EVENT_VALUE = "__none__";

/** Whole credits for display, e.g. "1,250" (matches the sidebar balance). */
function formatCredits(raw: string | number | undefined | null): string {
  const n = typeof raw === "number" ? raw : Number.parseFloat(String(raw ?? ""));
  if (!Number.isFinite(n)) return "0";
  return Math.max(0, Math.round(n)).toLocaleString();
}

function creditsLabel(raw: string | number | undefined | null): string {
  const text = formatCredits(raw);
  return `${text} ${text === "1" ? "credit" : "credits"}`;
}

// First name + company are required; email is optional (David has none).
const SAMPLE_CSV_CONTENT = `first_name,last_name,email,company,job_title,phone
John,Doe,john.doe@example.com,Acme Corp,Manager,+123456789
Jane,Smith,jane.smith@globex.com,Globex Corp,Director,+987654321
David,Peter,,XYZ Corporation,Engineer,`;

export default function BulkImportModal({
  isOpen,
  onClose,
  workspaceId,
  onSuccess,
  eventId,
  onContactLimit,
}: BulkImportModalProps) {
  const [step, setStep] = useState<Step>("upload");
  const [file, setFile] = useState<File | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [preview, setPreview] = useState<LeadImportPreviewResponse | null>(null);
  const [columnMapping, setColumnMapping] = useState<
    Record<string, LeadImportFieldValue | "__none__">
  >({});
  const [selectedEventId, setSelectedEventId] = useState<string>(NO_EVENT_VALUE);
  // Rows without an email get a background lookup from First Name + Company.
  const [enrichMissingEmails, setEnrichMissingEmails] = useState(true);
  const [result, setResult] = useState<{
    success: boolean;
    message: string;
    created_count?: number;
    recaptured_count?: number;
    enrichment_queued_count?: number;
    enrichment_lead_ids?: string[];
    enrichment_started_at?: string | null;
    errors?: { row: number; error: string }[];
    duplicate_email_rows?: { row: number; email: string; existing_lead_id: string; existing_lead: string }[];
    warnings?: LeadImportWarning[];
  } | null>(null);
  const { mutate } = useSWRConfig();

  // Product credit balance (same cache key as the sidebar's credit count).
  const { data: creditBalance } = useSWR(
    isOpen && workspaceId ? ["workspace-credits", workspaceId] : null,
    () => apiClient.getWorkspaceCreditBalance(workspaceId),
  );

  // After import: poll the background email lookups for net credits consumed.
  const enrichmentLeadIds = result?.enrichment_lead_ids ?? [];
  const { data: enrichmentStatus } = useSWR<LeadImportEnrichmentStatus>(
    isOpen && step === "result" && enrichmentLeadIds.length > 0
      ? ["lead-import-enrichment", workspaceId, result?.enrichment_started_at]
      : null,
    () =>
      apiClient.post(`/v1/${workspaceId}/leads/bulk-import/enrichment-status/`, {
        lead_ids: enrichmentLeadIds,
        since: result?.enrichment_started_at,
      }),
    { refreshInterval: (latest) => (latest && latest.pending === 0 ? 0 : 3000) },
  );
  const enrichmentDone = Boolean(enrichmentStatus && enrichmentStatus.pending === 0);

  // Refresh the sidebar balance once the lookups have all been charged.
  useEffect(() => {
    if (enrichmentDone && workspaceId) mutate(["workspace-credits", workspaceId]);
  }, [enrichmentDone, workspaceId, mutate]);

  const { data: customFieldData } = useSWR(
    isOpen && workspaceId ? `custom-fields-lead-import-${workspaceId}` : null,
    () =>
      apiClient.get(`/v1/${workspaceId}/custom-fields/`, {
        params: { category: "lead" },
      }),
  );

  const customFieldDefinitions = useMemo((): LeadImportCustomFieldDefinition[] => {
    const raw = Array.isArray(customFieldData)
      ? customFieldData
      : customFieldData?.results || [];
    return raw.filter((f: LeadImportCustomFieldDefinition) => f.is_active !== false);
  }, [customFieldData]);

  const { data: eventsData, isLoading: eventsLoading } = useSWR(
    isOpen && workspaceId ? `events-lead-import-${workspaceId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/events/`, { params: { page_size: 500 } }),
  );

  const workspaceEvents = useMemo((): WorkspaceEvent[] => {
    const raw = Array.isArray(eventsData)
      ? eventsData
      : eventsData?.results || eventsData?.data || [];
    return Array.isArray(raw) ? raw : [];
  }, [eventsData]);

  const hasEventColumnMapping = useMemo(
    () => Object.values(columnMapping).includes("event_name"),
    [columnMapping],
  );

  useEffect(() => {
    if (!isOpen) return;
    setSelectedEventId(eventId || NO_EVENT_VALUE);
  }, [isOpen, eventId]);

  const mappingValid = useMemo(
    () => validateColumnMapping(columnMapping) === null,
    [columnMapping],
  );

  // Apply late-loaded custom field suggestions without overwriting user choices.
  useEffect(() => {
    if (!preview || customFieldDefinitions.length === 0) return;
    setColumnMapping((prev) => {
      const suggested = mappingFromSuggestion(
        preview.headers,
        preview.suggested_mapping,
        customFieldDefinitions,
        preview.fields,
      );
      let changed = false;
      const next = { ...prev };
      for (const header of preview.headers) {
        if (prev[header] === "__none__" && suggested[header] !== "__none__") {
          next[header] = suggested[header];
          changed = true;
        }
      }
      return changed ? next : prev;
    });
  }, [preview, customFieldDefinitions]);

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (e.target.files?.[0]) {
      setFile(e.target.files[0]);
      setPreview(null);
      setResult(null);
      setStep("upload");
    }
  };

  const handleDownloadSample = () => {
    const blob = new Blob([SAMPLE_CSV_CONTENT], { type: "text/csv" });
    const url = window.URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "lead_import_sample.csv";
    document.body.appendChild(a);
    a.click();
    window.URL.revokeObjectURL(url);
    document.body.removeChild(a);
  };

  const buildFormData = (includeMapping = false) => {
    const formData = new FormData();
    if (file) formData.append("file", file);
    const effectiveEventId =
      selectedEventId !== NO_EVENT_VALUE ? selectedEventId : null;
    if (effectiveEventId) formData.append("event_id", String(effectiveEventId));
    if (includeMapping) {
      formData.append("mapping", JSON.stringify(mappingToPayload(columnMapping)));
      formData.append("enrich_missing_emails", String(enrichMissingEmails));
    }
    return formData;
  };

  const handleContinueToMapping = async () => {
    if (!file) return;

    setPreviewLoading(true);
    try {
      const response = (await apiClient.post(
        `/v1/${workspaceId}/leads/bulk-import/preview/`,
        buildFormData(),
      )) as LeadImportPreviewResponse;

      if (!response.headers?.length) {
        toast.error("CSV has no column headers");
        return;
      }
      if (response.row_count < 1) {
        toast.error("CSV has headers but no data rows");
        return;
      }

      setPreview(response);
      setColumnMapping(
        mappingFromSuggestion(
          response.headers,
          response.suggested_mapping,
          customFieldDefinitions,
          response.fields,
        ),
      );
      setStep("mapping");
    } catch (error: unknown) {
      const err = error as { response?: { data?: { error?: string } } };
      toast.error(err.response?.data?.error || "Failed to read CSV file");
    } finally {
      setPreviewLoading(false);
    }
  };

  const handleImport = async () => {
    if (!file || !mappingValid) return;

    setStep("importing");
    try {
      const response = (await apiClient.post(
        `/v1/${workspaceId}/leads/bulk-import/`,
        buildFormData(true),
      )) as {
        message?: string;
        created_count?: number;
        recaptured_count?: number;
        enrichment_queued_count?: number;
        enrichment_lead_ids?: string[];
        enrichment_started_at?: string | null;
        errors?: { row: number; error: string }[];
        duplicate_email_rows?: { row: number; email: string; existing_lead_id: string; existing_lead: string }[];
        warnings?: LeadImportWarning[];
      };

      const createdCount = response.created_count ?? 0;
      const recapturedCount = response.recaptured_count ?? 0;
      const enrichmentQueuedCount = response.enrichment_queued_count ?? 0;
      const isSuccess =
        createdCount > 0 || recapturedCount > 0 || !response.errors?.length;

      setResult({
        success: isSuccess,
        message: response.message || "Import completed",
        created_count: createdCount,
        recaptured_count: recapturedCount,
        enrichment_queued_count: enrichmentQueuedCount,
        enrichment_lead_ids: response.enrichment_lead_ids,
        enrichment_started_at: response.enrichment_started_at,
        errors: response.errors,
        duplicate_email_rows: response.duplicate_email_rows,
        warnings: response.warnings,
      });
      setStep("result");

      if (createdCount > 0 || recapturedCount > 0) {
        const parts: string[] = [];
        if (createdCount > 0) {
          parts.push(`imported ${createdCount} lead${createdCount === 1 ? "" : "s"}`);
        }
        if (recapturedCount > 0) {
          parts.push(
            `updated ${recapturedCount} existing lead${recapturedCount === 1 ? "" : "s"}`,
          );
        }
        toast.success(parts.join(" and "));
        onSuccess();
      }

      const skippedCount = response.duplicate_email_rows?.length ?? 0;
      if (skippedCount > 0) {
        toast(
          `Skipped ${skippedCount} row${skippedCount === 1 ? "" : "s"}: email already on another lead`,
          { icon: "ℹ️" },
        );
      }

      if (response.errors?.length) {
        response.errors.slice(0, 5).forEach((err) => {
          toast.error(`Row ${err.row}: ${err.error}`);
        });
        if (response.errors.length > 5) {
          toast.error(
            `${response.errors.length - 5} more rows failed. See details below.`,
          );
        }
      }
    } catch (error: unknown) {
      if (isContactsQuotaError(error)) {
        onContactLimit?.();
        setStep("upload");
        return;
      }
      const err = error as { response?: { data?: { error?: string } } };
      setResult({
        success: false,
        message: err.response?.data?.error || "Import failed",
      });
      setStep("result");
      toast.error("Import failed");
    }
  };

  const resetAndClose = () => {
    setFile(null);
    setPreview(null);
    setColumnMapping({});
    setSelectedEventId(NO_EVENT_VALUE);
    setEnrichMissingEmails(true);
    setResult(null);
    setStep("upload");
    onClose();
  };

  const visibleHeaders = useMemo(
    () => preview?.headers?.filter((h) => !isIgnoredImportHeader(h)) ?? [],
    [preview?.headers],
  );

  // "Find missing emails" estimate: rows whose mapped Email cell is blank
  // (every row when no column is mapped to Email) x product credits per lookup.
  const creditsPerLookup = Number.parseFloat(
    preview?.enrichment_credits_per_lead ?? "0",
  );
  const lookupsBilled = Number.isFinite(creditsPerLookup) && creditsPerLookup > 0;
  const emailHeader = Object.entries(columnMapping).find(
    ([, value]) => value === "email",
  )?.[0];
  const rowsMissingEmail = !preview
    ? 0
    : emailHeader
      ? (preview.empty_counts?.[emailHeader] ?? 0)
      : preview.row_count;
  const estimatedCredits = lookupsBilled ? rowsMissingEmail * creditsPerLookup : 0;
  const balanceCredits = Number.parseFloat(String(creditBalance?.balance ?? ""));
  const balanceKnown = Number.isFinite(balanceCredits);
  const balanceShort =
    enrichMissingEmails && balanceKnown && estimatedCredits > balanceCredits;

  const mappingMeta =
    preview &&
    `${preview.row_count} ${preview.row_count === 1 ? "row" : "rows"} · ${visibleHeaders.length} columns`;

  return (
    <Dialog
      open={isOpen}
      onOpenChange={(open) => {
        if (!open && step !== "importing") resetAndClose();
      }}
    >
      <DialogContent
        className={cn(
          // transition-none: the dialog's duration-200 otherwise animates the
          // width change, so the mapping step first renders squeezed at the
          // upload step's 440px and then stretches.
          "gap-0 p-0 overflow-hidden transition-none",
          step === "mapping" ? "sm:max-w-[720px]" : "sm:max-w-[440px]",
        )}
      >
        <DialogHeader className="px-6 pt-6 pb-0 space-y-1">
          <DialogTitle className="text-base font-semibold tracking-tight">
            {step === "mapping"
              ? "Map columns"
              : step === "result"
                ? "Import complete"
                : step === "importing"
                  ? "Importing"
                  : "Import CSV"}
          </DialogTitle>
          {step === "mapping" && preview ? (
            <DialogDescription className="text-sm text-muted-foreground">
              {mappingMeta}. Map First Name (or Full Name) and Company to
              continue; email is optional. Optionally map an event column or
              pick a default event below.
            </DialogDescription>
          ) : step === "upload" ? (
            <DialogDescription className="text-sm text-muted-foreground">
              Add leads from a spreadsheet export. You can assign an event on the
              next step.
            </DialogDescription>
          ) : null}
        </DialogHeader>

        <div className="px-6 py-5">
          {step === "importing" ? (
            <div className="flex items-center justify-center gap-3 py-10 text-sm text-muted-foreground">
              <Loader2 className="h-4 w-4 animate-spin shrink-0" />
              <span>Importing leads…</span>
            </div>
          ) : step === "mapping" && preview ? (
            <div className="space-y-4">
              <div className="rounded-lg border border-gray-200 bg-gray-50/50 px-4 py-3 space-y-2">
                <Label htmlFor="lead-import-default-event" className="text-sm">
                  Default event{" "}
                  <span className="text-muted-foreground font-normal">
                    (optional)
                  </span>
                </Label>
                <Select
                  value={selectedEventId}
                  onValueChange={setSelectedEventId}
                  disabled={eventsLoading}
                >
                  <SelectTrigger
                    id="lead-import-default-event"
                    className="h-9 text-sm border-gray-200 bg-white"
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
                      <SelectItem key={ev.id} value={ev.id}>
                        {ev.name}
                        {ev.start_date
                          ? ` (${String(ev.start_date).split("T")[0]})`
                          : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="text-xs text-muted-foreground">
                  {hasEventColumnMapping
                    ? "Used when a row has no event in the CSV. Rows with an event column value are matched to workspace events by name."
                    : "Assigns every imported lead to this event when the CSV has no event column."}
                </p>
              </div>
              <div className="flex items-start gap-2.5 rounded-lg border border-gray-200 bg-gray-50/50 px-4 py-3">
                <Checkbox
                  id="lead-import-enrich-emails"
                  checked={enrichMissingEmails}
                  onCheckedChange={(checked) => setEnrichMissingEmails(checked === true)}
                  className="mt-0.5"
                />
                <div className="space-y-0.5">
                  <Label htmlFor="lead-import-enrich-emails" className="text-sm">
                    Find missing emails
                  </Label>
                  <p className="text-xs text-muted-foreground">
                    Leads imported without an email are enriched in the background
                    from First Name + Company.
                    {lookupsBilled
                      ? ` Uses your product credits: ${creditsLabel(creditsPerLookup)} per lead looked up.`
                      : null}
                  </p>
                  {lookupsBilled ? (
                    <p
                      className={cn(
                        "text-xs",
                        balanceShort ? "text-amber-700" : "text-muted-foreground",
                      )}
                    >
                      {rowsMissingEmail > 0
                        ? `This file: up to ${rowsMissingEmail} ${rowsMissingEmail === 1 ? "lead" : "leads"} × ${formatCredits(creditsPerLookup)} = up to ${creditsLabel(estimatedCredits)}.`
                        : "Every row has an email, so no credits will be used."}
                      {balanceKnown ? ` Your balance: ${creditsLabel(balanceCredits)}.` : null}
                      {balanceShort
                        ? " Not enough for every lookup; leads past your balance are skipped."
                        : null}
                    </p>
                  ) : null}
                </div>
              </div>
              <LeadImportColumnMapping
                headers={visibleHeaders}
                columnMapping={columnMapping}
                onMappingChange={(header, value) =>
                  setColumnMapping((prev) => ({ ...prev, [header]: value }))
                }
                sampleRows={preview.sample_rows}
                customFields={customFieldDefinitions}
                standardFields={preview.fields}
              />
            </div>
          ) : step === "result" && result ? (
            <div className="space-y-4 text-sm">
              <p
                className={cn(
                  result.success ? "text-gray-900" : "text-red-700",
                )}
              >
                {result.message}
              </p>
              {result.enrichment_queued_count ? (
                <div className="rounded-md border border-gray-200 bg-gray-50 p-3 space-y-2">
                  <div className="flex items-center justify-between gap-3">
                    <span className="text-xs font-medium text-gray-900">
                      Find missing emails
                    </span>
                    <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      {!enrichmentDone ? (
                        <Loader2 className="h-3 w-3 animate-spin shrink-0" />
                      ) : null}
                      {enrichmentStatus
                        ? `${enrichmentStatus.completed} of ${enrichmentStatus.total} done · ${enrichmentStatus.found} found`
                        : `Looking up ${result.enrichment_queued_count} ${result.enrichment_queued_count === 1 ? "lead" : "leads"}…`}
                    </span>
                  </div>
                  <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-xs">
                    <dt className="text-muted-foreground">
                      {enrichmentDone ? "Net credits consumed" : "Credits consumed so far"}
                    </dt>
                    <dd className="text-right font-medium text-gray-900 tabular-nums">
                      {creditsLabel(enrichmentStatus?.credits_consumed ?? 0)}
                    </dd>
                    <dt className="text-muted-foreground">Remaining balance</dt>
                    <dd className="text-right text-gray-900 tabular-nums">
                      {creditsLabel(enrichmentStatus?.balance ?? creditBalance?.balance)}
                    </dd>
                  </dl>
                  {enrichmentStatus?.insufficient_credits ? (
                    <p className="text-xs text-amber-700">
                      {enrichmentStatus.insufficient_credits}{" "}
                      {enrichmentStatus.insufficient_credits === 1 ? "lead was" : "leads were"}{" "}
                      skipped: not enough credits.
                    </p>
                  ) : null}
                  <p className="text-xs text-muted-foreground">
                    {enrichmentDone
                      ? "Found emails were added to the same leads."
                      : "Runs in the background; you can close this window. Found emails are added to the same leads."}
                  </p>
                </div>
              ) : null}
              {result.errors && result.errors.length > 0 ? (
                <div className="rounded-md border border-gray-200 bg-gray-50 max-h-36 overflow-y-auto p-3">
                  <ul className="space-y-1.5 text-xs text-gray-600">
                    {result.errors.map((err, i) => (
                      <li key={i}>
                        Row {err.row}: {err.error}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
              {result.duplicate_email_rows && result.duplicate_email_rows.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-xs text-gray-600">
                    Skipped: another lead already has this email, so these rows
                    weren&apos;t imported and that lead wasn&apos;t changed.
                  </p>
                  <div className="rounded-md border border-gray-200 bg-gray-50 max-h-36 overflow-y-auto p-3">
                    <ul className="space-y-1.5 text-xs text-gray-600">
                      {result.duplicate_email_rows.map((dup) => (
                        <li key={dup.row}>
                          Row {dup.row}: {dup.email}
                          {dup.existing_lead ? ` (${dup.existing_lead})` : ""}
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : null}
              {result.warnings && result.warnings.length > 0 ? (
                <div className="space-y-1.5">
                  <p className="text-xs text-gray-600">
                    These values didn&apos;t match a known option, so they
                    weren&apos;t imported:
                  </p>
                  <div className="rounded-md border border-amber-100 bg-amber-50 max-h-36 overflow-y-auto p-3">
                    <ul className="space-y-1.5 text-xs text-amber-900">
                      {result.warnings.map((w, i) => (
                        <li key={i}>
                          {w.field}: &ldquo;{w.value}&rdquo;{" "}
                          <span className="text-amber-700">
                            ({w.rows} {w.rows === 1 ? "row" : "rows"})
                          </span>
                        </li>
                      ))}
                    </ul>
                  </div>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="space-y-4">
              <label
                htmlFor="csv-upload"
                className={cn(
                  "flex flex-col items-center justify-center rounded-lg border border-dashed px-4 py-10 cursor-pointer transition-colors",
                  file
                    ? "border-gray-300 bg-gray-50/80"
                    : "border-gray-200 bg-white hover:border-gray-300 hover:bg-gray-50/50",
                )}
              >
                <input
                  type="file"
                  accept=".csv"
                  id="csv-upload"
                  className="sr-only"
                  onChange={handleFileChange}
                />
                <span className="text-sm font-medium text-gray-900">
                  {file ? file.name : "Choose CSV file"}
                </span>
                {!file ? (
                  <span className="text-xs text-muted-foreground mt-1">
                    .csv only
                  </span>
                ) : null}
              </label>
              <button
                type="button"
                onClick={handleDownloadSample}
                className="text-xs text-muted-foreground hover:text-gray-900 underline-offset-2 hover:underline"
              >
                Download sample template
              </button>
            </div>
          )}
        </div>

        <DialogFooter className="px-6 py-4 border-t border-gray-100 bg-gray-50/50 sm:justify-between">
          {step === "upload" && (
            <>
              <Button variant="ghost" size="sm" onClick={resetAndClose}>
                Cancel
              </Button>
              <Button
                size="sm"
                onClick={handleContinueToMapping}
                disabled={!file || previewLoading}
              >
                {previewLoading ? (
                  <>
                    <Loader2 className="h-3.5 w-3.5 mr-1.5 animate-spin" />
                    Reading…
                  </>
                ) : (
                  "Continue"
                )}
              </Button>
            </>
          )}
          {step === "mapping" && preview && (
            <>
              <Button
                variant="ghost"
                size="sm"
                onClick={() => setStep("upload")}
              >
                Back
              </Button>
              <div className="flex gap-2">
                <Button variant="ghost" size="sm" onClick={resetAndClose}>
                  Cancel
                </Button>
                <Button
                  size="sm"
                  onClick={handleImport}
                  disabled={!mappingValid || preview.row_count < 1}
                >
                  Import {preview.row_count}{" "}
                  {preview.row_count === 1 ? "lead" : "leads"}
                </Button>
              </div>
            </>
          )}
          {step === "result" && (
            <Button size="sm" className="ml-auto" onClick={resetAndClose}>
              Done
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
