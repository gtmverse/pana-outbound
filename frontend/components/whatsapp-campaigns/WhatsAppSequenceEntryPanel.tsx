import React from "react";
import useSWR, { mutate as globalMutate } from "swr";
import { format } from "date-fns";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { InlineLoader } from "@/components/ui/loader";
import { apiClient } from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { CampaignAudienceFilter } from "@/components/email-campaigns/CampaignAudienceFilter";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";
import {
  Users,
  UserCheck,
  Send,
  CheckCircle2,
  ListFilter,
  Hand,
  Search,
  UploadCloud,
  FileSpreadsheet,
  AlertTriangle,
  Trash2,
  Phone,
  Building,
  Mail,
  Download,
  Clock,
  SearchX,
  UserX,
} from "lucide-react";

const TEMPLATE_SHORT: Record<string, string> = {
  registration_confirmation: "Registration Confirmation",
  event_invitation: "Event Invitation",
  pre_event_reminder: "Pre-Event Reminder",
  post_event_thank_you: "Thank You",
};

/** What is actually happening to this person, in one phrase. */
export function progressLabel(lead: any) {
  const skipped = String(lead.preview_status || "").match(/^Skipped - (.+)$/);
  if (skipped) {
    const reason = skipped[1];
    return {
      text: reason.charAt(0).toUpperCase() + reason.slice(1),
      tone: "warn" as const,
    };
  }

  if (!lead.is_enrolled) return { text: "Not added", tone: "muted" as const };

  const step = lead.current_step_template
    ? TEMPLATE_SHORT[lead.current_step_template] || lead.current_step_template
    : `step ${lead.current_step_order}`;

  switch (lead.enrollment_status) {
    case "completed":
      return { text: "All messages sent", tone: "good" as const };
    case "waiting_for_condition":
      return { text: "Waiting for RSVP reply", tone: "warn" as const };
    case "active":
      return { text: `Next: ${step}`, tone: "info" as const };
    case "failed":
      return { text: "Failed", tone: "bad" as const };
    case "cancelled":
      return { text: "Cancelled (declined)", tone: "muted" as const };
    case "expired":
      return { text: "Expired (event ended)", tone: "muted" as const };
    case "unsubscribed":
      return { text: "Opted out", tone: "muted" as const };
    default:
      return { text: lead.enrollment_status || "Added", tone: "info" as const };
  }
}

const TONE_CLASS = {
  good: "bg-emerald-50 text-emerald-700 border border-emerald-200/60 dark:bg-emerald-950/40 dark:text-emerald-300 dark:border-emerald-900",
  info: "bg-blue-50 text-blue-700 border border-blue-200/60 dark:bg-blue-950/40 dark:text-blue-300 dark:border-blue-900",
  warn: "bg-amber-50 text-amber-700 border border-amber-200/60 dark:bg-amber-950/40 dark:text-amber-300 dark:border-amber-900",
  bad: "bg-red-50 text-red-700 border border-red-200/60 dark:bg-red-950/40 dark:text-red-300 dark:border-red-900",
  muted: "bg-slate-100 text-slate-600 border border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
};

export function WhatsAppSequenceEntryPanel({
  campaign,
  workspaceId,
  userId,
  canManage = true,
  onSaveCampaign,
}: {
  campaign: any;
  workspaceId: string;
  userId?: string;
  canManage?: boolean;
  onSaveCampaign?: (patch: Record<string, unknown>) => Promise<unknown> | void;
}) {
  const [searchQuery, setSearchQuery] = React.useState("");
  const [isManualOpen, setIsManualOpen] = React.useState(false);
  const [isCsvOpen, setIsCsvOpen] = React.useState(false);
  const [csvFile, setCsvFile] = React.useState<File | null>(null);
  const [csvPreview, setCsvPreview] = React.useState<any>(null);
  const [csvConsent, setCsvConsent] = React.useState(false);
  const [isUploading, setIsUploading] = React.useState(false);
  const [removingId, setRemovingId] = React.useState<string | null>(null);

  const isRsvp = campaign?.trigger_type === "rsvp_accepted";

  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [isAddingSelected, setIsAddingSelected] = React.useState(false);

  const audienceFilter = campaign?.audience_filter || {};
  const hasSavedFilter = Object.keys(audienceFilter).length > 0;
  const [entryMode, setEntryMode] = React.useState<"list" | "manual">(
    hasSavedFilter ? "list" : "manual",
  );
  const [isEnrollingList, setIsEnrollingList] = React.useState(false);
  const [audienceTab, setAudienceTab] = React.useState<"leads" | "campaign">("leads");

  const { data: eventsData } = useSWR(
    isRsvp && workspaceId ? `events-list-${workspaceId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/events/`),
  );
  const eventsForFilter = eventsData?.results || eventsData || [];
  const campaignEventName =
    eventsForFilter.find(
      (e: any) => String(e.id) === String(campaign?.event),
    )?.name || "this event";

  const { data: statusesData } = useSWR(
    isRsvp && workspaceId ? `lead-statuses-${workspaceId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/lead-statuses/`),
  );
  const statuses = statusesData?.results || statusesData || [];

  const { data: previewData, isLoading, mutate: mutatePreview } = useSWR(
    campaign?.id
      ? `/v1/${workspaceId}/whatsapp-campaigns/${campaign.id}/preview-audience/`
      : null,
    (url) => apiClient.fetch(url),
  );

  const { data: summary, mutate: mutateSummary } = useSWR(
    campaign?.id ? ["wa-audience-summary", campaign.id] : null,
    () =>
      apiClient.getWhatsAppCampaignAudienceSummary(workspaceId, campaign.id),
  );

  const refresh = React.useCallback(() => {
    mutatePreview();
    mutateSummary();
    globalMutate(
      (key) => Array.isArray(key) && key[0] === "wa-audience-filter-preview",
    );
  }, [mutatePreview, mutateSummary]);

  const isActive = campaign?.status === "active";

  const { data: inlineResults, isLoading: isSearchingInline } = useSWR(
    isRsvp && campaign?.id && entryMode === "manual" && searchQuery.trim()
      ? `/v1/${workspaceId}/whatsapp-campaigns/${campaign.id}/search-leads/?q=${encodeURIComponent(searchQuery)}`
      : null,
    (url) => apiClient.fetch(url),
  );

  const { data: searchResults, isLoading: isSearching } = useSWR(
    campaign?.id && isManualOpen
      ? `/v1/${workspaceId}/whatsapp-campaigns/${campaign.id}/search-leads/?q=${encodeURIComponent(searchQuery)}`
      : null,
    (url) => apiClient.fetch(url),
  );

  const [isAddingNumbers, setIsAddingNumbers] = React.useState(false);

  const typedNumber = React.useMemo(() => {
    const digits = searchQuery.replace(/[\s()+-]/g, "");
    return /^\d{10,15}$/.test(digits) ? digits : null;
  }, [searchQuery]);

  const handleAddNumbers = async (text: string) => {
    if (!text.trim()) return;
    setIsAddingNumbers(true);
    try {
      const result = await apiClient.addWhatsAppCampaignNumbers(
        workspaceId,
        campaign.id,
        text,
        true,
      );
      const n = result?.enrolled_count ?? 0;
      const created = result?.created_count ?? 0;
      const invalid = result?.invalid || [];
      if (n > 0) {
        toast.success(
          `Added ${n} ${n === 1 ? "person" : "people"}` +
            (created ? ` — ${created} new to Contacts` : ""),
        );
      } else {
        toast("Nobody new to add — those numbers are already in.");
      }
      if (invalid.length) {
        toast.error(`Not phone numbers: ${invalid.slice(0, 5).join(", ")}`);
      }
      setSearchQuery("");
      refresh();
    } catch (err: any) {
      toast.error(err?.message || "Failed to add those numbers");
    } finally {
      setIsAddingNumbers(false);
    }
  };

  const [isExporting, setIsExporting] = React.useState(false);

  const handleExport = async () => {
    setIsExporting(true);
    try {
      const blob = await apiClient.exportWhatsAppCampaignAudience(
        workspaceId,
        campaign.id,
      );
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `${campaign.name || "campaign"}-audience.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
    } catch (err: any) {
      toast.error(err?.message || "Failed to export");
    } finally {
      setIsExporting(false);
    }
  };

  const handleRemove = async (lead: any) => {
    const name =
      [lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.phone;
    if (
      !window.confirm(
        `Stop sending this campaign to ${name}? Messages already sent are kept, and you can add them back later.`,
      )
    ) {
      return;
    }
    setRemovingId(lead.id);
    try {
      await apiClient.removeWhatsAppCampaignLeads(workspaceId, campaign.id, [
        lead.id,
      ]);
      toast.success(`${name} removed from the campaign`);
      refresh();
    } catch (err: any) {
      toast.error(err?.message || "Failed to remove");
    } finally {
      setRemovingId(null);
    }
  };

  const handleEnroll = async (leadId: string) => {
    try {
      const result = await apiClient.post(
        `/v1/${workspaceId}/whatsapp-campaigns/${campaign.id}/manual-enroll/`,
        { lead_ids: [leadId] },
      );
      if (result.enrolled_count > 0) {
        toast.success("Lead manually enrolled");
        refresh();
        setIsManualOpen(false);
        setSearchQuery("");
      } else {
        toast.error("Lead could not be enrolled (opted out or already enrolled)");
      }
    } catch (err: any) {
      toast.error(err.message || "Failed to enroll lead");
    }
  };

  const handleCsvSelect = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setCsvFile(file);
    setIsUploading(true);

    try {
      const formData = new FormData();
      formData.append("file", file);

      const preview = await apiClient.post(
        `/v1/${workspaceId}/whatsapp-campaigns/${campaign.id}/csv-preview/`,
        formData,
      );
      if (preview.suggested_mapping && !preview.mapping) {
        preview.mapping = preview.suggested_mapping;
      }
      setCsvPreview(preview);
    } catch (err: any) {
      toast.error(err.message || "Failed to parse CSV");
      setCsvFile(null);
    } finally {
      setIsUploading(false);
    }
  };

  const handleCsvImport = async () => {
    if (!csvFile || !csvPreview) return;

    const hasPhone = Object.values(csvPreview.mapping).includes("phone");
    if (!hasPhone) {
      toast.error("You must have a column mapped to 'phone' for WhatsApp campaigns.");
      return;
    }

    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append("file", csvFile);
      formData.append("mapping", JSON.stringify(csvPreview.mapping));
      formData.append("consent_confirmed", "true");

      const result = await apiClient.post(
        `/v1/${workspaceId}/whatsapp-campaigns/${campaign.id}/csv-import/`,
        formData,
      );

      toast.success(result.message || "CSV imported successfully!");
      if (result.enrollment) {
        toast.success(`Enrolled ${result.enrollment.enrolled_count} leads.`);
      }

      refresh();
      setIsCsvOpen(false);
      setCsvFile(null);
      setCsvPreview(null);
      setCsvConsent(false);
    } catch (err: any) {
      toast.error(err.message || "Failed to import CSV");
    } finally {
      setIsUploading(false);
    }
  };

  const leads = previewData?.results || previewData || [];
  const selectedCount = selectedIds.size;

  const toggleLead = (leadId: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(leadId)) next.delete(leadId);
      else next.add(leadId);
      return next;
    });
  };

  React.useEffect(() => {
    setSelectedIds(new Set());
  }, [entryMode, campaign?.id]);

  const {
    data: listPreview,
    isLoading: isPreviewingList,
    error: listPreviewError,
  } = useSWR(
    isRsvp && entryMode === "list" && campaign?.id && hasSavedFilter
      ? ["wa-audience-filter-preview", campaign.id, JSON.stringify(audienceFilter)]
      : null,
    () =>
      apiClient.previewWhatsAppCampaignAudience(workspaceId, campaign.id, {
        audience_filter: audienceFilter,
        sample_size: 50,
      }),
    { keepPreviousData: true },
  );
  const listMatchCount = listPreview?.count ?? null;
  const listMatches = listPreview?.sample || [];

  const saveAudienceFilter = async (next: Record<string, unknown>) => {
    if (!onSaveCampaign) return;
    await onSaveCampaign({ audience_filter: next });
  };

  const handleEnrollList = async () => {
    setIsEnrollingList(true);
    try {
      const result = await apiClient.enrollWhatsAppCampaignAudience(
        workspaceId,
        campaign.id,
        { audience_filter: audienceFilter },
      );
      const n = result?.enrolled_count ?? result?.enrolled?.length ?? 0;
      const skipped = result?.skipped_count ?? result?.skipped?.length ?? 0;
      if (n > 0) {
        toast.success(
          `Added ${n} ${n === 1 ? "person" : "people"}` +
            (skipped ? ` — ${skipped} skipped (already in, opted out, or no phone)` : ""),
        );
      } else {
        toast("Nobody new to add — everyone matching is already in.");
      }
      refresh();
    } catch (err: any) {
      toast.error(err?.message || "Failed to add the matching people");
    } finally {
      setIsEnrollingList(false);
    }
  };

  const handleAddSelected = async () => {
    if (selectedCount === 0) return;
    setIsAddingSelected(true);
    try {
      const result = await apiClient.post(
        `/v1/${workspaceId}/whatsapp-campaigns/${campaign.id}/manual-enroll/`,
        { lead_ids: [...selectedIds] },
      );
      const n = result?.enrolled_count ?? 0;
      if (n > 0) {
        toast.success(
          `Added ${n} ${n === 1 ? "person" : "people"} to the campaign`,
        );
      } else {
        toast("Nobody new to add — everyone selected is already in.");
      }
      setSelectedIds(new Set());
      refresh();
    } catch (err: any) {
      toast.error(err?.message || "Failed to add the selected people");
    } finally {
      setIsAddingSelected(false);
    }
  };

  const dialogs = (
    <>
      <div>
        <Dialog open={isManualOpen} onOpenChange={setIsManualOpen}>
          <DialogContent className="rounded-2xl sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">Manually Enroll Lead</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-3">
              <Input
                placeholder="Search by name, email, or phone..."
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                className="h-10 rounded-xl"
              />
              <div className="max-h-64 overflow-y-auto space-y-2">
                {isSearching ? (
                  <p className="text-xs text-muted-foreground text-center py-4">Searching...</p>
                ) : searchResults?.length === 0 ? (
                  <p className="text-xs text-muted-foreground text-center py-4">No match found.</p>
                ) : (
                  searchResults?.map((lead: any) => (
                    <div
                      key={lead.id}
                      className="flex items-center justify-between p-3 rounded-xl border border-border/70 hover:bg-muted/30 transition-colors"
                    >
                      <div className="min-w-0 flex-1 pr-3">
                        <p className="text-xs font-bold text-foreground truncate">
                          {[lead.first_name, lead.last_name].filter(Boolean).join(" ") || "No Name"}
                        </p>
                        <p className="text-[11px] text-muted-foreground truncate">
                          {lead.phone} • {lead.email}
                        </p>
                      </div>
                      <Button
                        size="sm"
                        className="rounded-lg text-xs font-semibold"
                        onClick={() => handleEnroll(lead.id)}
                      >
                        Enroll
                      </Button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </DialogContent>
        </Dialog>

        <Dialog
          open={isCsvOpen}
          onOpenChange={(open) => {
            setIsCsvOpen(open);
            if (!open) {
              setCsvFile(null);
              setCsvConsent(false);
              setCsvPreview(null);
            }
          }}
        >
          <DialogContent className="max-w-3xl rounded-2xl">
            <DialogHeader>
              <DialogTitle className="text-base font-bold">Import Contacts from CSV</DialogTitle>
            </DialogHeader>
            <div className="space-y-4 pt-2">
              {!csvPreview ? (
                <div>
                  <Label
                    htmlFor="csv-upload"
                    className="cursor-pointer block border-2 border-dashed border-border/80 hover:border-emerald-500/60 rounded-2xl p-10 text-center hover:bg-emerald-50/20 dark:hover:bg-emerald-950/20 transition-all"
                  >
                    <UploadCloud className="h-10 w-10 mx-auto text-emerald-600 mb-2" />
                    <span className="text-sm font-bold text-foreground block mb-1">
                      Click to upload CSV
                    </span>
                    <span className="text-xs text-muted-foreground">
                      Must contain phone numbers with country codes
                    </span>
                  </Label>
                  <input
                    id="csv-upload"
                    type="file"
                    accept=".csv"
                    className="hidden"
                    onChange={handleCsvSelect}
                    disabled={isUploading}
                  />
                </div>
              ) : (
                <div className="space-y-4">
                  <div className="rounded-xl border border-border/80 overflow-x-auto max-h-60">
                    <Table>
                      <TableHeader className="bg-muted/40">
                        <TableRow>
                          {csvPreview.headers.map((h: string) => (
                            <TableHead key={h}>
                              <div className="flex flex-col gap-1 py-1">
                                <span className="font-bold text-foreground text-xs">{h}</span>
                                <span className="text-[10px] text-muted-foreground font-mono">
                                  {csvPreview.mapping[h] === "phone"
                                    ? "✅ phone"
                                    : csvPreview.mapping[h] || "ignored"}
                                </span>
                              </div>
                            </TableHead>
                          ))}
                        </TableRow>
                      </TableHeader>
                      <TableBody>
                        {csvPreview.sample_rows.map((row: any, i: number) => {
                          const isMissingPhone = !row[
                            Object.keys(csvPreview.mapping).find(
                              (k) => csvPreview.mapping[k] === "phone",
                            ) || ""
                          ];
                          return (
                            <TableRow
                              key={i}
                              className={isMissingPhone ? "bg-red-50/50 dark:bg-red-950/20" : ""}
                            >
                              {csvPreview.headers.map((h: string) => (
                                <TableCell
                                  key={h}
                                  className={cn(
                                    "text-xs",
                                    isMissingPhone &&
                                      csvPreview.mapping[h] === "phone" &&
                                      "text-red-600 font-semibold",
                                  )}
                                >
                                  {row[h] || "-"}
                                  {isMissingPhone &&
                                    csvPreview.mapping[h] === "phone" &&
                                    " (Missing)"}
                                </TableCell>
                              ))}
                            </TableRow>
                          );
                        })}
                      </TableBody>
                    </Table>
                  </div>

                  <label className="flex items-start gap-2.5 rounded-xl border border-border/80 bg-muted/30 p-3.5 text-xs cursor-pointer">
                    <Checkbox
                      className="mt-0.5"
                      checked={csvConsent}
                      onCheckedChange={(checked) => setCsvConsent(Boolean(checked))}
                    />
                    <span className="text-foreground font-medium">
                      These contacts have agreed to receive WhatsApp messages from us.
                      <span className="block text-[11px] text-muted-foreground font-normal mt-0.5">
                        Recorded against each imported contact with today&rsquo;s date.
                      </span>
                    </span>
                  </label>

                  <div className="flex justify-between items-center pt-2">
                    <p className="text-xs text-muted-foreground">
                      {!Object.values(csvPreview.mapping).includes("phone") && (
                        <span className="text-red-600 font-medium flex items-center gap-1">
                          ⚠️ A "phone" column is required for WhatsApp campaigns.
                        </span>
                      )}
                    </p>
                    <div className="flex gap-2">
                      <Button
                        variant="outline"
                        className="rounded-xl text-xs font-semibold"
                        onClick={() => setCsvPreview(null)}
                      >
                        Cancel
                      </Button>
                      <Button
                        className="rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold"
                        onClick={handleCsvImport}
                        disabled={
                          isUploading ||
                          !csvConsent ||
                          !Object.values(csvPreview.mapping).includes("phone")
                        }
                      >
                        {isUploading ? "Importing..." : "Confirm & Import"}
                      </Button>
                    </div>
                  </div>
                </div>
              )}
            </div>
          </DialogContent>
        </Dialog>
      </div>
    </>
  );

  if (isRsvp) {
    const enrolled = leads.filter((l: any) => l.is_enrolled);
    const inlineLeads = inlineResults?.results || inlineResults || [];
    const matchSelectable = listMatches.map((l: any) => String(l.id));
    const allMatchesSelected =
      matchSelectable.length > 0 && selectedCount === matchSelectable.length;

    return (
      <div className="space-y-6 rounded-2xl border border-border/80 bg-card p-5 sm:p-6 shadow-xs">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4 pb-3 border-b border-border/60">
          <div>
            <h2 className="text-base font-bold text-foreground">Audience Management</h2>
            <p className="text-xs text-muted-foreground mt-0.5">
              Choose who joins this campaign. The invitation goes to everyone you
              add here — nobody joins on their own.
            </p>
          </div>
        </div>

        {audienceTab === "leads" ? (
          <>
            <div className="space-y-2">
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                How people join
              </p>
              <div
                className="inline-flex rounded-xl border border-border/80 bg-muted/40 p-1"
                role="group"
                aria-label="How people join"
              >
                {([
                  ["list", "List", ListFilter],
                  ["manual", "Manual", Hand],
                ] as const).map(([value, label, Icon]) => {
                  const active = entryMode === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={active}
                      onClick={() => setEntryMode(value)}
                      className={cn(
                        "flex items-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-bold transition-all",
                        active
                          ? "bg-background text-foreground shadow-xs"
                          : "text-muted-foreground hover:text-foreground",
                      )}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            </div>

            {entryMode === "list" ? (
              <div className="space-y-3.5 border-t border-border/60 pt-4">
                <div>
                  <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                    Who matches
                  </p>
                  <p className="text-[11px] text-muted-foreground mt-0.5">
                    Contacts with no phone number, and anyone who opted out, are
                    never listed — there is no way to message them.
                  </p>
                </div>
                <CampaignAudienceFilter
                  value={audienceFilter}
                  onChange={saveAudienceFilter}
                  events={eventsForFilter}
                  statuses={statuses}
                  hideConsent
                  workspaceId={workspaceId}
                  userId={userId}
                  disabled={!canManage || !onSaveCampaign}
                  prioritizeViews
                  hideSearch
                  hideConditions
                />

                <label className="flex items-start gap-3 rounded-xl border border-border/80 bg-muted/30 p-3.5 cursor-pointer">
                  <Checkbox
                    checked={Boolean(audienceFilter.exclude_registered)}
                    disabled={!canManage || !onSaveCampaign}
                    onCheckedChange={(checked) =>
                      saveAudienceFilter({
                        ...audienceFilter,
                        exclude_registered: Boolean(checked),
                      })
                    }
                    aria-label={`Leave out people who already registered for ${campaignEventName}`}
                    className="mt-0.5"
                  />
                  <span className="space-y-0.5 leading-tight">
                    <span className="block text-xs font-bold text-foreground">
                      Leave out people who already registered for {campaignEventName}
                    </span>
                    <span className="block text-[11px] text-muted-foreground">
                      They have answered the question this invitation asks. The
                      Event filter above does not change this — it only narrows who
                      is listed.
                    </span>
                  </span>
                </label>
              </div>
            ) : null}
          </>
        ) : null}

        <div
          className="flex items-center gap-6 border-b border-border/60"
          role="tablist"
          aria-label="Audience"
        >
          {([
            ["leads", "Leads", entryMode === "list" ? listMatchCount : null],
            ["campaign", "In this campaign", enrolled.length],
          ] as const).map(([value, label, count]) => {
            const active = audienceTab === value;
            return (
              <button
                key={value}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setAudienceTab(value)}
                className={cn(
                  "-mb-px border-b-2 px-1 pb-3 text-xs font-bold uppercase tracking-wider transition-all",
                  active
                    ? "border-emerald-500 text-emerald-600 dark:text-emerald-400"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
                {count === null || count === undefined ? null : (
                  <span className="ml-1.5 rounded-full bg-muted px-2 py-0.5 text-[10px] font-semibold tabular-nums text-muted-foreground">
                    ({count})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {audienceTab === "leads" ? (
          entryMode === "list" ? (
            <div className="space-y-3.5 pt-1">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <p
                  className={cn(
                    "text-xs font-medium",
                    listPreviewError ? "text-red-600" : "text-muted-foreground",
                  )}
                >
                  {!hasSavedFilter
                    ? "Choose a list or a filter to see who matches."
                    : listPreviewError
                      ? "Could not count who matches — try again."
                      : isPreviewingList || listMatchCount === null
                        ? "Counting…"
                        : listMatches.length === 0 || listMatchCount === 0
                          ? "No matching leads found."
                          : listMatches.length < (listMatchCount ?? 0)
                            ? `Showing the first ${listMatches.length} — “Add all” takes all ${listMatchCount}.`
                            : `Everyone matching is listed (${listMatches.length}).`}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="rounded-xl text-xs font-semibold"
                    disabled={isAddingSelected || selectedCount === 0}
                    onClick={handleAddSelected}
                  >
                    {isAddingSelected
                      ? "Adding…"
                      : `Add selected (${selectedCount})`}
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold"
                    disabled={isEnrollingList || !hasSavedFilter || !listMatchCount}
                    onClick={handleEnrollList}
                  >
                    {isEnrollingList
                      ? "Adding…"
                      : `Add all${listMatchCount ? ` (${listMatchCount})` : ""}`}
                  </Button>
                </div>
              </div>

              {isPreviewingList ? (
                <div className="flex items-center justify-center rounded-2xl border border-dashed border-border/80 bg-muted/10 py-12">
                  <InlineLoader />
                </div>
              ) : listMatches.length > 0 ? (
                <div className="max-h-80 overflow-y-auto overflow-x-auto rounded-xl border border-border/80 custom-sidebar-scrollbar">
                  <Table>
                    <TableHeader className="sticky top-0 z-10 bg-muted/50 [&_th]:bg-muted/50">
                      <TableRow>
                        <TableHead className="w-10">
                          <Checkbox
                            checked={allMatchesSelected}
                            onCheckedChange={() =>
                              setSelectedIds(
                                allMatchesSelected
                                  ? new Set()
                                  : new Set(matchSelectable),
                              )
                            }
                            aria-label="Select every matching contact"
                          />
                        </TableHead>
                        <TableHead className="text-xs font-bold">Lead</TableHead>
                        <TableHead className="text-xs font-bold">Phone</TableHead>
                        <TableHead className="text-xs font-bold">Company</TableHead>
                        <TableHead
                          className="text-xs font-bold"
                          title={`Registered for ${campaignEventName}`}
                        >
                          Registered
                        </TableHead>
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {listMatches.map((row: any) => (
                        <TableRow key={row.id}>
                          <TableCell>
                            <Checkbox
                              checked={selectedIds.has(String(row.id))}
                              onCheckedChange={() => toggleLead(String(row.id))}
                              aria-label={`Select ${row.display_name || row.id}`}
                            />
                          </TableCell>
                          <TableCell className="font-semibold text-xs text-foreground">
                            {row.display_name || [row.first_name, row.last_name].filter(Boolean).join(" ") || "-"}
                            {row.email ? (
                              <div className="text-[11px] font-normal text-muted-foreground">
                                {row.email}
                              </div>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-xs font-medium">
                            {row.whatsapp_phone || row.phone || "-"}
                          </TableCell>
                          <TableCell className="text-xs text-muted-foreground">{row.company || "—"}</TableCell>
                          <TableCell>
                            {row.is_registered ? (
                              <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-[10px] font-bold text-amber-800 border border-amber-200/60 dark:bg-amber-950/40 dark:text-amber-300">
                                Registered
                              </span>
                            ) : (
                              <span className="text-xs text-muted-foreground">—</span>
                            )}
                          </TableCell>
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/80 bg-muted/15 px-6 py-12 text-center">
                  <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted/80 text-muted-foreground ring-8 ring-muted/30 mb-3.5">
                    <UserX className="h-5 w-5" />
                  </div>
                  <h3 className="text-sm font-bold text-foreground">
                    {!hasSavedFilter ? "No Audience Filter Selected" : "No Matching Leads Found"}
                  </h3>
                  <p className="mt-1 max-w-sm text-xs text-muted-foreground leading-relaxed">
                    {!hasSavedFilter
                      ? "Configure an audience filter or choose a list above to preview and enroll matching contacts."
                      : "No leads currently match the applied filter. You can adjust your filter criteria, search manually, or upload a CSV."}
                  </p>
                  <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-xl text-xs font-semibold gap-1.5"
                      onClick={() => setEntryMode("manual")}
                    >
                      <Search className="h-3.5 w-3.5" />
                      <span>Search & Add Manually</span>
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="rounded-xl text-xs font-semibold gap-1.5"
                      onClick={() => setIsCsvOpen(true)}
                    >
                      <FileSpreadsheet className="h-3.5 w-3.5" />
                      <span>Upload CSV</span>
                    </Button>
                  </div>
                </div>
              )}
            </div>
          ) : (
            <div className="space-y-3.5 border-t border-border/60 pt-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  Add people
                </p>
                <p className="text-[11px] text-muted-foreground mt-0.5">
                  Search contacts, or type a phone number with its country code.
                  Only people you add join this campaign.
                </p>
              </div>
              <div className="relative max-w-md">
                <Search className="absolute left-3 top-3 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search by name, or type a phone number…"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  className="pl-9 h-10 rounded-xl"
                />
              </div>

              {typedNumber && !isSearchingInline && inlineLeads.length === 0 ? (
                <div className="flex items-center justify-between gap-3 rounded-xl border border-emerald-500/30 bg-emerald-50/30 dark:bg-emerald-950/20 px-4 py-3">
                  <div className="min-w-0">
                    <p className="truncate font-mono text-xs font-bold text-foreground">
                      {typedNumber}
                    </p>
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Not a contact yet — adding invites them and saves them to
                      Contacts. By adding, you confirm they agreed to receive
                      WhatsApp messages from you.
                    </p>
                  </div>
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold"
                    disabled={isAddingNumbers}
                    onClick={() => handleAddNumbers(typedNumber)}
                  >
                    {isAddingNumbers ? "Adding…" : "Add"}
                  </Button>
                </div>
              ) : searchQuery.trim() ? (
                isSearchingInline ? (
                  <div className="flex items-center justify-center py-6 text-xs text-muted-foreground">
                    <InlineLoader />
                  </div>
                ) : inlineLeads.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-border/80 bg-muted/15 px-4 py-8 text-center">
                    <SearchX className="h-5 w-5 text-muted-foreground mb-1.5" />
                    <p className="text-xs font-semibold text-foreground">No contacts found</p>
                    <p className="mt-0.5 max-w-xs text-[11px] text-muted-foreground">
                      No contacts match &ldquo;{searchQuery}&rdquo;. Enter a full phone number with country code to add directly.
                    </p>
                  </div>
                ) : (
                  <div className="divide-y divide-border/60 rounded-xl border border-border/80">
                    {inlineLeads.map((lead: any) => (
                      <div
                        key={lead.id}
                        className="flex items-center justify-between gap-3 px-3.5 py-2.5 hover:bg-muted/30 transition-colors"
                      >
                        <div className="min-w-0">
                          <p className="truncate text-xs font-bold text-foreground">
                            {[lead.first_name, lead.last_name]
                              .filter(Boolean)
                              .join(" ") || lead.phone || "-"}
                          </p>
                          <p className="truncate text-[11px] text-muted-foreground">
                            {lead.whatsapp_phone || lead.phone || "no phone"}
                          </p>
                        </div>
                        <Button
                          type="button"
                          size="sm"
                          variant="outline"
                          className="rounded-lg text-xs font-semibold"
                          onClick={() => handleEnroll(lead.id)}
                        >
                          Add
                        </Button>
                      </div>
                    ))}
                  </div>
                )
              ) : null}

              <div className="flex flex-wrap items-center gap-2 pt-1">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="rounded-xl text-xs font-semibold gap-1.5"
                  onClick={() => setIsCsvOpen(true)}
                >
                  <FileSpreadsheet className="h-3.5 w-3.5" />
                  <span>Upload a CSV</span>
                </Button>
              </div>
            </div>
          )
        ) : (
          <div className="space-y-3 border-t border-border/60 pt-4">
            <div className="flex items-center justify-between">
              <p className="text-xs font-bold uppercase tracking-wider text-muted-foreground">
                These people get the sequence
              </p>
              <div className="flex shrink-0 items-center gap-3">
                <p className="text-xs text-muted-foreground font-medium">
                  {enrolled.length} {enrolled.length === 1 ? "lead" : "leads"}
                </p>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="shrink-0 rounded-xl text-xs font-semibold gap-1.5"
                  disabled={isExporting || enrolled.length === 0}
                  onClick={handleExport}
                >
                  <Download className="h-3.5 w-3.5" />
                  <span>{isExporting ? "Exporting…" : "Export CSV"}</span>
                </Button>
              </div>
            </div>

            {!isActive ? (
              <p className="text-xs font-medium text-amber-700 dark:text-amber-300">
                ⚠️ This campaign is <strong>{campaign?.status}</strong>. Nothing
                sends until you Activate it.
              </p>
            ) : null}

            {isLoading ? (
              <div className="py-10">
                <InlineLoader />
              </div>
            ) : enrolled.length === 0 ? (
              <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-border/80 bg-muted/15 px-6 py-12 text-center">
                <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 ring-8 ring-emerald-500/5 mb-3.5">
                  <UserCheck className="h-5 w-5" />
                </div>
                <h3 className="text-sm font-bold text-foreground">No Contacts in this Campaign</h3>
                <p className="mt-1 max-w-sm text-xs text-muted-foreground leading-relaxed">
                  Nobody is enrolled in this campaign yet. Add leads from the Leads tab or upload a CSV to start messaging.
                </p>
                <div className="mt-4 flex flex-wrap items-center justify-center gap-2.5">
                  <Button
                    type="button"
                    size="sm"
                    className="rounded-xl bg-emerald-500 hover:bg-emerald-600 text-white text-xs font-semibold gap-1.5"
                    onClick={() => setAudienceTab("leads")}
                  >
                    <Users className="h-3.5 w-3.5" />
                    <span>Find Leads to Add</span>
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="rounded-xl text-xs font-semibold gap-1.5"
                    onClick={() => setIsCsvOpen(true)}
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5" />
                    <span>Upload CSV</span>
                  </Button>
                </div>
              </div>
            ) : (
              <div className="max-h-80 overflow-y-auto overflow-x-auto rounded-xl border border-border/80 custom-sidebar-scrollbar">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-muted/50 [&_th]:bg-muted/50">
                    <TableRow>
                      <TableHead className="text-xs font-bold">Lead</TableHead>
                      <TableHead className="text-xs font-bold">Phone</TableHead>
                      <TableHead className="text-xs font-bold">Progress</TableHead>
                      <TableHead className="text-right text-xs font-bold">Actions</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {enrolled.map((lead: any) => {
                      const progress = progressLabel(lead);
                      return (
                        <TableRow key={lead.id}>
                          <TableCell className="font-semibold text-xs text-foreground">
                            {[lead.first_name, lead.last_name]
                              .filter(Boolean)
                              .join(" ") || lead.display_name || "-"}
                          </TableCell>
                          <TableCell className="text-xs font-medium">{lead.phone || lead.whatsapp_phone || "-"}</TableCell>
                          <TableCell>
                            <div className="flex flex-col items-start gap-1">
                              <span
                                className={cn(
                                  "inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                                  TONE_CLASS[progress.tone],
                                )}
                                title={
                                  lead.last_error
                                    ? `Last send failed: ${lead.last_error}`
                                    : undefined
                                }
                              >
                                {progress.text}
                                {lead.last_error ? " ·" : ""}
                              </span>
                              {lead.next_send_at && (lead.enrollment_status === "active" || lead.enrollment_status === "waiting_for_condition") ? (
                                <div className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                                  <Clock className="h-3 w-3 text-muted-foreground/70" />
                                  <span>Next: {format(new Date(lead.next_send_at), "MMM d, h:mm a")}</span>
                                </div>
                              ) : lead.last_sent_at ? (
                                <div className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                                  <Clock className="h-3 w-3 text-muted-foreground/70" />
                                  <span>Sent: {format(new Date(lead.last_sent_at), "MMM d, h:mm a")}</span>
                                </div>
                              ) : lead.created_at ? (
                                <div className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                                  <Clock className="h-3 w-3 text-muted-foreground/70" />
                                  <span>{format(new Date(lead.created_at), "MMM d, h:mm a")}</span>
                                </div>
                              ) : null}
                            </div>
                          </TableCell>
                          <TableCell className="text-right">
                            <Button
                              type="button"
                              variant="ghost"
                              size="sm"
                              className="text-muted-foreground hover:text-red-600 rounded-lg text-xs"
                              disabled={removingId === lead.id}
                              onClick={() => handleRemove(lead)}
                            >
                              {removingId === lead.id ? "Removing…" : "Remove"}
                            </Button>
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>
        )}
        {dialogs}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* 2-Card Summary Header matching Email / LinkedIn */}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="rounded-2xl border border-border/80 bg-card p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">In audience</span>
            <Users className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">
            {summary?.total ?? "—"}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            People on this event
          </p>
        </div>

        <div className="rounded-2xl border border-border/80 bg-card p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wider text-muted-foreground">In campaign</span>
            <UserCheck className="h-4 w-4 text-emerald-500" />
          </div>
          <p className="mt-2 text-2xl font-bold tabular-nums text-foreground">
            {summary?.enrolled ?? "—"}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Enrolled — these get the sequence
          </p>
        </div>
      </div>

      <div className="rounded-2xl border border-border/80 bg-card overflow-hidden shadow-xs">
        <div className="flex items-start justify-between gap-4 p-5 sm:p-6 border-b border-border/60">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-bold text-foreground">
              Audience Preview
            </h2>
            <p className="text-xs text-muted-foreground mt-1">
              Everyone who submitted this event&apos;s registration form.{" "}
              <strong>Progress</strong> shows where each one has got to, or why
              they cannot be messaged.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0 rounded-xl text-xs font-semibold gap-1.5"
            disabled={isExporting}
            onClick={handleExport}
          >
            <Download className="h-3.5 w-3.5" />
            <span>{isExporting ? "Exporting…" : "Export CSV"}</span>
          </Button>
        </div>

        {isLoading ? (
          <div className="p-10">
            <InlineLoader />
          </div>
        ) : leads.length === 0 ? (
          <div className="flex flex-col items-center justify-center p-12 text-center bg-muted/10">
            <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-muted/80 text-muted-foreground ring-8 ring-muted/30 mb-3.5">
              <Users className="h-5 w-5" />
            </div>
            <h3 className="text-sm font-bold text-foreground">No Registered Leads Yet</h3>
            <p className="mt-1 max-w-sm text-xs text-muted-foreground leading-relaxed">
              When attendees register for this event, they will automatically appear here and qualify for this sequence.
            </p>
          </div>
        ) : (
          <div className="max-h-96 overflow-y-auto overflow-x-auto custom-sidebar-scrollbar">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-muted/50 [&_th]:bg-muted/50">
                <TableRow>
                  <TableHead className="text-xs font-bold">Name</TableHead>
                  <TableHead className="text-xs font-bold">Phone</TableHead>
                  <TableHead className="text-xs font-bold">Source</TableHead>
                  <TableHead className="text-xs font-bold">Registered</TableHead>
                  <TableHead className="text-xs font-bold">Progress</TableHead>
                  <TableHead className="text-right text-xs font-bold">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leads.map((lead: any) => {
                  const progress = progressLabel(lead);
                  return (
                    <TableRow key={lead.id}>
                      <TableCell className="font-semibold text-xs text-foreground">
                        {[lead.first_name, lead.last_name].filter(Boolean).join(" ") || lead.display_name || "-"}
                      </TableCell>
                      <TableCell className="text-xs font-medium">{lead.phone || lead.whatsapp_phone || "-"}</TableCell>
                      <TableCell className="capitalize text-xs text-muted-foreground">
                        {lead.source?.replace(/_/g, " ") || "-"}
                      </TableCell>
                      <TableCell className="text-xs text-muted-foreground">
                        {lead.created_at
                          ? format(new Date(lead.created_at), "MMM d")
                          : "-"}
                      </TableCell>
                      <TableCell>
                        <div className="flex flex-col items-start gap-1">
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wider",
                              TONE_CLASS[progress.tone],
                            )}
                            title={
                              lead.last_error
                                ? `Last send failed: ${lead.last_error}`
                                : undefined
                            }
                          >
                            {progress.text}
                            {lead.last_error ? " ·" : ""}
                          </span>
                          {lead.next_send_at && (lead.enrollment_status === "active" || lead.enrollment_status === "waiting_for_condition") ? (
                            <div className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                              <Clock className="h-3 w-3 text-muted-foreground/70" />
                              <span>Next: {format(new Date(lead.next_send_at), "MMM d, h:mm a")}</span>
                            </div>
                          ) : lead.last_sent_at ? (
                            <div className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                              <Clock className="h-3 w-3 text-muted-foreground/70" />
                              <span>Sent: {format(new Date(lead.last_sent_at), "MMM d, h:mm a")}</span>
                            </div>
                          ) : lead.created_at ? (
                            <div className="flex items-center gap-1 text-[10px] font-medium text-muted-foreground">
                              <Clock className="h-3 w-3 text-muted-foreground/70" />
                              <span>{format(new Date(lead.created_at), "MMM d, h:mm a")}</span>
                            </div>
                          ) : null}
                        </div>
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {lead.is_enrolled ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-muted-foreground hover:text-red-600 rounded-lg text-xs"
                            disabled={removingId === lead.id}
                            onClick={() => handleRemove(lead)}
                          >
                            {removingId === lead.id ? "Removing…" : "Remove"}
                          </Button>
                        ) : null}
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          </div>
        )}
      </div>

      {dialogs}
    </div>
  );
}
