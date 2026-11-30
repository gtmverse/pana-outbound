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
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { CampaignAudienceFilter } from "@/components/email-campaigns/CampaignAudienceFilter";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";

const TEMPLATE_SHORT: Record<string, string> = {
  registration_confirmation: "Registration Confirmation",
  event_invitation: "Event Invitation",
  pre_event_reminder: "Pre-Event Reminder",
  post_event_thank_you: "Thank You",
};

/** What is actually happening to this person, in one phrase. */
/** Exported for its tests: it is the one place a row's state is decided, now
    that "In campaign" and "Eligibility" have gone. */
export function progressLabel(lead: any) {
  // Why a row can't be messaged outranks where it has got to: an enrolment with
  // no number sits at "Next: confirmation" for ever and sends nothing. This
  // used to have its own Eligibility column, so folding it in here is what
  // keeps the reason once that column is gone — and the RSVP table, which never
  // had the column, gains it.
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
  good: "bg-emerald-50 text-emerald-700",
  info: "bg-blue-50 text-blue-700",
  warn: "bg-amber-50 text-amber-700",
  bad: "bg-red-50 text-red-700",
  muted: "bg-gray-100 text-gray-600",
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
  /** Persists the picked audience filter so reopening the tab restores it. */
  onSaveCampaign?: (patch: Record<string, unknown>) => Promise<unknown> | void;
}) {
  const [searchQuery, setSearchQuery] = React.useState("");
  const [isManualOpen, setIsManualOpen] = React.useState(false);
  const [isCsvOpen, setIsCsvOpen] = React.useState(false);
  const [csvFile, setCsvFile] = React.useState<File | null>(null);
  const [csvPreview, setCsvPreview] = React.useState<any>(null);
  // Reset every time the dialog opens: consent is asserted per import, not
  // once and then remembered.
  const [csvConsent, setCsvConsent] = React.useState(false);
  const [isUploading, setIsUploading] = React.useState(false);
  const [removingId, setRemovingId] = React.useState<string | null>(null);

  const isRsvp = campaign?.trigger_type === "rsvp_accepted";

  // An RSVP audience is picked from Contacts rather than derived, so it gets a
  // reach switch and a selectable table. Everything else is derived and neither
  // control would mean anything.
  const [selectedIds, setSelectedIds] = React.useState<Set<string>>(new Set());
  const [isAddingSelected, setIsAddingSelected] = React.useState(false);

  // Two ways to choose who gets invited, the same pair the email builder
  // offers: a saved Contacts view or filter set, or ticking people by hand.
  // A campaign that already has a filter saved reopens on the list it built.
  const audienceFilter = campaign?.audience_filter || {};
  const hasSavedFilter = Object.keys(audienceFilter).length > 0;
  const [entryMode, setEntryMode] = React.useState<"list" | "manual">(
    hasSavedFilter ? "list" : "manual",
  );
  const [isEnrollingList, setIsEnrollingList] = React.useState(false);
  // Two lists that mean different things — who could be invited, and who
  // actually will be. Stacked, the second sat below the fold and the tab grew
  // with the audience; only one is ever being read at a time.
  const [audienceTab, setAudienceTab] = React.useState<"leads" | "campaign">(
    "leads",
  );

  // Same lists the email builder's picker is fed, and the same SWR keys, so the
  // two share one fetch when both builders are open in a session.
  const { data: eventsData } = useSWR(
    isRsvp && workspaceId ? `events-list-${workspaceId}` : null,
    () => apiClient.get(`/v1/${workspaceId}/events/`),
  );
  const eventsForFilter = eventsData?.results || eventsData || [];
  // "Registered" means registered for *this campaign's* event, which is not the
  // Event dropdown in the filter above — that one only narrows which contacts
  // are listed. Two different events on one screen, so both get named.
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
    (url) => apiClient.fetch(url)
  );

  const { data: summary, mutate: mutateSummary } = useSWR(
    campaign?.id ? ["wa-audience-summary", campaign.id] : null,
    () =>
      apiClient.getWhatsAppCampaignAudienceSummary(workspaceId, campaign.id),
  );

  const refresh = React.useCallback(() => {
    mutatePreview();
    mutateSummary();
    // The matching list is a request of its own, and it is the one that has to
    // move: whoever was just added belongs in the table below, not in the list
    // of people still to add. Without this they stayed listed as a candidate
    // until a full page reload, so adding looked like it had done nothing.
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
    (url) => apiClient.fetch(url)
  );

  const [isAddingNumbers, setIsAddingNumbers] = React.useState(false);

  // A number typed into the search box is almost never already a contact —
  // most of an invite list is people the workspace has never captured.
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
        // The button says what adding confirms; pressing it is the assertion.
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
      // Named, not counted: a mistyped number needs finding, not tallying.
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
        { lead_ids: [leadId] }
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
        formData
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
    
    // Ensure phone is mapped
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
        formData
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


  // A stale selection would send invitations to whoever now sits at those ids.
  React.useEffect(() => {
    setSelectedIds(new Set());
  }, [entryMode, campaign?.id]);

  // Matching people for the saved filter, so "Add everyone matching" says how
  // many before it does anything.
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


  // --- RSVP: the audience is chosen, so it gets the email builder's shape ---
  // Both branches open these from their own buttons; the RSVP layout
  // returns before the registration markup, so the dialogs cannot live
  // inside either one.
  const dialogs = (
    <>
          {/* Both dialogs are opened from the action bar above, so they carry no
              triggers — their content renders in a portal, nothing inline here. */}
          <div>
            <Dialog open={isManualOpen} onOpenChange={setIsManualOpen}>
              <DialogContent>
                <DialogHeader>
                  <DialogTitle>Manually Enroll Lead</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 pt-4">
                  <Input
                    placeholder="Search by name, email, or phone..."
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  <div className="max-h-64 overflow-y-auto space-y-2">
                    {isSearching ? (
                      <p className="text-sm text-muted-foreground text-center py-4">Searching...</p>
                    ) : searchResults?.length === 0 ? (
                      <p className="text-sm text-muted-foreground text-center py-4">No match found.</p>
                    ) : (
                      searchResults?.map((lead: any) => (
                        <div key={lead.id} className="flex items-center justify-between p-3 border rounded-md">
                          <div>
                            <p className="text-sm font-medium">{[lead.first_name, lead.last_name].filter(Boolean).join(" ") || "No Name"}</p>
                            <p className="text-xs text-muted-foreground">{lead.phone} • {lead.email}</p>
                          </div>
                          <Button size="sm" onClick={() => handleEnroll(lead.id)}>
                            Enroll
                          </Button>
                        </div>
                      ))
                    )}
                  </div>
                </div>
              </DialogContent>
            </Dialog>
        
            <Dialog open={isCsvOpen} onOpenChange={(open) => {
              setIsCsvOpen(open);
              if (!open) {
                setCsvFile(null);
                setCsvConsent(false);
                setCsvPreview(null);
              }
            }}>
              <DialogContent className="max-w-3xl">
                <DialogHeader>
                  <DialogTitle>Import Contacts from CSV</DialogTitle>
                </DialogHeader>
                <div className="space-y-4 pt-4">
                  {!csvPreview ? (
                    <div>
                      <Label htmlFor="csv-upload" className="cursor-pointer block border-2 border-dashed border-gray-300 rounded-lg p-12 text-center hover:bg-gray-50 transition-colors">
                        <span className="text-sm font-medium text-gray-900 block mb-1">Click to upload CSV</span>
                        <span className="text-xs text-muted-foreground">Must contain phone numbers</span>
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
                      <div className="rounded-md border overflow-x-auto">
                        <Table>
                          <TableHeader>
                            <TableRow>
                              {csvPreview.headers.map((h: string) => (
                                <TableHead key={h}>
                                  <div className="flex flex-col gap-1">
                                    <span className="font-semibold text-gray-900">{h}</span>
                                    <span className="text-xs text-muted-foreground font-mono">
                                      {csvPreview.mapping[h] === "phone" ? "✅ phone" : csvPreview.mapping[h] || "ignored"}
                                    </span>
                                  </div>
                                </TableHead>
                              ))}
                            </TableRow>
                          </TableHeader>
                          <TableBody>
                            {csvPreview.sample_rows.map((row: any, i: number) => {
                              const isMissingPhone = !row[Object.keys(csvPreview.mapping).find(k => csvPreview.mapping[k] === "phone") || ""];
                              return (
                                <TableRow key={i} className={isMissingPhone ? "bg-red-50" : ""}>
                                  {csvPreview.headers.map((h: string) => (
                                    <TableCell key={h} className={isMissingPhone && csvPreview.mapping[h] === "phone" ? "text-red-600 font-semibold" : ""}>
                                      {row[h] || "-"}
                                      {isMissingPhone && csvPreview.mapping[h] === "phone" && " (Missing)"}
                                    </TableCell>
                                  ))}
                                </TableRow>
                              );
                            })}
                          </TableBody>
                        </Table>
                      </div>
                  
                      {/* A form asks the person themselves. An uploaded list
                          asks nobody, so the only consent that can exist is
                          this assertion — and it belongs on the record. */}
                      <label className="flex items-start gap-2 rounded-lg border bg-gray-50 p-3 text-sm cursor-pointer">
                        <input
                          type="checkbox"
                          className="mt-0.5"
                          checked={csvConsent}
                          onChange={(e) => setCsvConsent(e.target.checked)}
                        />
                        <span className="text-gray-700">
                          These contacts have agreed to receive WhatsApp messages
                          from us.
                          <span className="block text-xs text-muted-foreground mt-0.5">
                            Recorded against each imported contact with today&rsquo;s
                            date.
                          </span>
                        </span>
                      </label>

                      <div className="flex justify-between items-center">
                        <p className="text-sm text-muted-foreground">
                          {!Object.values(csvPreview.mapping).includes("phone") && (
                            <span className="text-red-600 font-medium flex items-center gap-1">
                              ⚠️ A "phone" column is required for WhatsApp campaigns.
                            </span>
                          )}
                        </p>
                        <div className="flex gap-2">
                          <Button variant="outline" onClick={() => setCsvPreview(null)}>
                            Cancel
                          </Button>
                          <Button
                            onClick={handleCsvImport}
                            disabled={isUploading || !csvConsent || !Object.values(csvPreview.mapping).includes("phone")}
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
      <div className="space-y-6 rounded-xl border border-record-detail-border bg-white p-4 sm:p-6">
        <div>
          <h2 className="text-base font-semibold text-gray-900">Audience</h2>
          <p className="text-sm text-muted-foreground mt-0.5">
            Choose who joins this campaign. The invitation goes to everyone you
            add here — nobody joins on their own.
          </p>
        </div>

        {audienceTab === "leads" ? (
          <>
        <div className="space-y-2">
          <p className="text-sm font-medium text-gray-900">How people join</p>
          <div
            className="inline-flex rounded-lg border bg-muted/40 p-0.5"
            role="group"
            aria-label="How people join"
          >
            {([
              ["list", "List"],
              ["manual", "Manual"],
            ] as const).map(([value, label]) => {
              const active = entryMode === value;
              return (
                <button
                  key={value}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setEntryMode(value)}
                  className={cn(
                    "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    active
                      ? "bg-background text-foreground shadow-sm"
                      : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>

        {entryMode === "list" ? (
          <div className="space-y-3 border-t border-record-detail-border pt-4">
            <div>
              <p className="text-sm font-medium text-gray-900">Who matches</p>
              <p className="text-xs text-muted-foreground mt-0.5">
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

            {/* The one thing an invite list needs that a contact filter cannot
                express: an invitation asks whether someone is coming, and the
                people who registered have already answered. */}
            <label className="flex items-start gap-2.5 rounded-lg border border-record-detail-border p-3">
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
              />
              <span className="space-y-0.5 leading-none">
                <span className="block text-sm font-medium text-gray-900">
                  Leave out people who already registered for {campaignEventName}
                </span>
                <span className="block text-xs text-muted-foreground">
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

        {/* Underlined, not pilled. Two segmented controls already sit above this
            one and all three looked identical while meaning quite different
            things — a way in, a filter style, and this, which only chooses
            which list you are reading. */}
        <div
          className="flex items-center gap-5 border-b border-record-detail-border"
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
                  "-mb-px border-b-2 px-0.5 pb-2 text-sm font-medium transition-colors",
                  active
                    ? "border-primary text-foreground"
                    : "border-transparent text-muted-foreground hover:text-foreground",
                )}
              >
                {label}
                {count === null || count === undefined ? null : (
                  <span className="ml-1.5 tabular-nums text-xs text-muted-foreground">
                    ({count})
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {audienceTab === "leads" ? (
          entryMode === "list" ? (
          <div className="space-y-3 pt-1">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className={cn(
                "text-xs",
                listPreviewError ? "text-red-600" : "text-muted-foreground",
              )}>
                {!hasSavedFilter
                  ? "Choose a list or a filter to see who matches."
                  : listPreviewError
                    ? "Could not count who matches — try again."
                    : isPreviewingList || listMatchCount === null
                      ? "Counting…"
                      : listMatches.length < (listMatchCount ?? 0)
                        ? `Showing the first ${listMatches.length} — “Add all” takes all ${listMatchCount}.`
                        : `Everyone matching is listed.`}
              </p>
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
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
                  disabled={isEnrollingList || !hasSavedFilter || !listMatchCount}
                  onClick={handleEnrollList}
                >
                  {isEnrollingList
                    ? "Adding…"
                    : `Add all${listMatchCount ? ` (${listMatchCount})` : ""}`}
                </Button>
              </div>
            </div>

            {listMatches.length > 0 ? (
              <div className="max-h-80 overflow-y-auto overflow-x-auto rounded-lg border border-record-detail-border">
                <Table>
                  <TableHeader className="sticky top-0 z-10 bg-white [&_th]:bg-white">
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
                      <TableHead>Lead</TableHead>
                      <TableHead>Phone</TableHead>
                      <TableHead>Company</TableHead>
                      <TableHead title={`Registered for ${campaignEventName}`}>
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
                        <TableCell className="font-medium">
                          {row.display_name || "-"}
                          {row.email ? (
                            <div className="text-[11px] text-muted-foreground">
                              {row.email}
                            </div>
                          ) : null}
                        </TableCell>
                        <TableCell>
                          {row.whatsapp_phone || row.phone || "-"}
                        </TableCell>
                        <TableCell>{row.company || "—"}</TableCell>
                        {/* A registrant is already being messaged by the
                            registration campaign, so inviting them asks a
                            question they have answered — and messages them
                            twice. The checkbox above takes them out; this says
                            who it would take. */}
                        <TableCell>
                          {row.is_registered ? (
                            <span className="inline-flex rounded-full bg-amber-50 px-2 py-0.5 text-xs font-medium text-amber-800">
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
            ) : null}
          </div>
        ) : (
          <div className="space-y-3 border-t border-record-detail-border pt-4">
            <div>
              <p className="text-sm font-medium text-gray-900">Add people</p>
              <p className="text-xs text-muted-foreground mt-0.5">
                Search contacts, or type a phone number with its country code.
                Only people you add join this campaign.
              </p>
            </div>
            <Input
              placeholder="Search by name, or type a phone number…"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="max-w-md"
            />

            {/* A number that matches nobody is the normal case for an invite
                list, so it gets an Add of its own rather than "no results". */}
            {typedNumber && !isSearchingInline && inlineLeads.length === 0 ? (
              <div className="flex items-center justify-between gap-3 rounded-lg border border-record-detail-border px-3 py-2">
                <div className="min-w-0">
                  <p className="truncate font-mono text-sm font-medium text-gray-900">
                    {typedNumber}
                  </p>
                  {/* One number at a time does not warrant a tickbox, but the
                      assertion still has to be visible before it is made —
                      clicking Add is what records it. */}
                  <p className="text-[11px] text-muted-foreground">
                    Not a contact yet — adding invites them and saves them to
                    Contacts. By adding, you confirm they agreed to receive
                    WhatsApp messages from you.
                  </p>
                </div>
                <Button
                  type="button"
                  size="sm"
                  disabled={isAddingNumbers}
                  onClick={() => handleAddNumbers(typedNumber)}
                >
                  {isAddingNumbers ? "Adding…" : "Add"}
                </Button>
              </div>
            ) : searchQuery.trim() ? (
              isSearchingInline ? (
                <p className="text-xs text-muted-foreground">Searching…</p>
              ) : inlineLeads.length === 0 ? (
                <p className="text-xs text-muted-foreground">
                  Nobody matches that.
                </p>
              ) : (
                <div className="divide-y divide-record-detail-border rounded-lg border border-record-detail-border">
                  {inlineLeads.map((lead: any) => (
                    <div
                      key={lead.id}
                      className="flex items-center justify-between gap-3 px-3 py-2"
                    >
                      <div className="min-w-0">
                        <p className="truncate text-sm font-medium text-gray-900">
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
                        onClick={() => handleEnroll(lead.id)}
                      >
                        Add
                      </Button>
                    </div>
                  ))}
                </div>
              )
            ) : null}

            {/* A list too long to type stays a file. */}
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <Button
                type="button"
                size="sm"
                variant="outline"
                onClick={() => setIsCsvOpen(true)}
              >
                Upload a CSV
              </Button>
            </div>
          </div>
        )
        ) : (
        <div className="space-y-2 border-t border-record-detail-border pt-4">
          <div className="flex items-center justify-between">
            <p className="text-sm font-medium text-gray-900">
              These people get the sequence
            </p>
            <div className="flex shrink-0 items-center gap-3">
              <p className="text-xs text-muted-foreground">
                {enrolled.length} {enrolled.length === 1 ? "lead" : "leads"}
              </p>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="shrink-0"
                disabled={isExporting}
                onClick={handleExport}
              >
                {isExporting ? "Exporting…" : "Export CSV"}
              </Button>
            </div>
          </div>

          {!isActive ? (
            <p className="text-xs text-amber-700">
              ⚠️ This campaign is <strong>{campaign?.status}</strong>. Nothing
              sends until you Activate it.
            </p>
          ) : null}

          {isLoading ? (
            <InlineLoader />
          ) : enrolled.length === 0 ? (
            <p className="text-xs text-muted-foreground">
              Nobody yet. Add people above and they will appear here.
            </p>
          ) : (
            <div className="max-h-80 overflow-y-auto overflow-x-auto rounded-lg border border-record-detail-border">
              <Table>
                <TableHeader className="sticky top-0 z-10 bg-white [&_th]:bg-white">
                  <TableRow>
                    <TableHead>Lead</TableHead>
                    <TableHead>Phone</TableHead>
                    <TableHead>Progress</TableHead>
                    <TableHead className="text-right">Actions</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {enrolled.map((lead: any) => {
                    const progress = progressLabel(lead);
                    return (
                      <TableRow key={lead.id}>
                        <TableCell className="font-medium">
                          {[lead.first_name, lead.last_name]
                            .filter(Boolean)
                            .join(" ") || "-"}
                        </TableCell>
                        <TableCell>{lead.phone || "-"}</TableCell>
                        <TableCell>
                          <span
                            className={cn(
                              "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                              TONE_CLASS[progress.tone],
                            )}
                            title={
                              lead.last_error
                                ? `Last send failed: ${lead.last_error}`
                                : undefined
                            }
                          >
                            {progress.text}
                          </span>
                        </TableCell>
                        <TableCell className="text-right">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-muted-foreground hover:text-red-600"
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
      {/* Being listed below is not the same as being enrolled — show the gap
          explicitly, the way the email builder does, so "the contact is there"
          is never mistaken for "the contact will get messages". */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-xl border border-record-detail-border bg-white px-4 py-3">
          <p className="text-sm font-medium text-gray-900">In audience</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-gray-900">
            {summary?.total ?? "—"}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            People on this event
          </p>
        </div>
        <div className="rounded-xl border border-record-detail-border bg-white px-4 py-3">
          <p className="text-sm font-medium text-gray-900">In campaign</p>
          <p className="mt-1 text-2xl font-semibold tabular-nums text-gray-900">
            {summary?.enrolled ?? "—"}
          </p>
          <p className="text-xs text-muted-foreground mt-0.5">
            Enrolled — these get the sequence
          </p>
        </div>
      </div>

      <div className="rounded-xl border border-record-detail-border bg-white overflow-hidden">
        {/* No flex-wrap: the description is long enough to fill the row on its
            own, which pushed the button onto a line of its own underneath. */}
        <div className="flex items-start justify-between gap-4 p-4 sm:p-6 border-b border-record-detail-border">
          <div className="min-w-0 flex-1">
            <h2 className="text-base font-semibold text-gray-900">
              Audience Preview
            </h2>
            <p className="text-sm text-muted-foreground mt-1">
              Everyone who submitted this event&apos;s registration form.{" "}
              <strong>Progress</strong> shows where each one has got to, or why
              they cannot be messaged.
            </p>
          </div>
          {/* The list's own action, so it belongs on the list. */}
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0"
            disabled={isExporting}
            onClick={handleExport}
          >
            {isExporting ? "Exporting…" : "Export CSV"}
          </Button>
        </div>

        {isLoading ? (
          <div className="p-8">
            <InlineLoader />
          </div>
        ) : leads.length === 0 ? (
          <div className="p-8 text-center text-muted-foreground">
            No people match this trigger yet.
          </div>
        ) : (
          <div className="max-h-96 overflow-y-auto overflow-x-auto">
            <Table>
              <TableHeader className="sticky top-0 z-10 bg-white [&_th]:bg-white">
                <TableRow>
                  <TableHead>Name</TableHead>
                  <TableHead>Phone</TableHead>
                  <TableHead>Source</TableHead>
                  <TableHead>Registered</TableHead>
                  {/* "In campaign" said the same thing as Progress reading
                      "Not added", and Eligibility's skip reason now shows in
                      Progress too — two columns whose every row repeated the
                      one beside it. */}
                  <TableHead>Progress</TableHead>
                  <TableHead className="text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {leads.map((lead: any) => {
                  const progress = progressLabel(lead);
                  return (
                    <TableRow key={lead.id}>
                      <TableCell className="font-medium">
                        {[lead.first_name, lead.last_name].filter(Boolean).join(" ") || "-"}
                      </TableCell>
                      <TableCell>{lead.phone || "-"}</TableCell>
                      <TableCell className="capitalize">{lead.source?.replace(/_/g, " ") || "-"}</TableCell>
                      <TableCell>
                        {lead.created_at
                          ? format(new Date(lead.created_at), "MMM d")
                          : "-"}
                      </TableCell>
                      <TableCell>
                        <span
                          className={cn(
                            "inline-flex rounded-full px-2 py-0.5 text-xs font-medium",
                            TONE_CLASS[progress.tone],
                          )}
                          /* Failure detail on hover — visible when you go
                             looking, without shouting on every row. */
                          title={
                            lead.last_error
                              ? `Last send failed: ${lead.last_error}`
                              : undefined
                          }
                        >
                          {progress.text}
                          {lead.last_error ? " ·" : ""}
                        </span>
                        {lead.next_send_at && lead.enrollment_status === "active" ? (
                          <div className="text-[11px] text-muted-foreground mt-0.5">
                            {format(new Date(lead.next_send_at), "MMM d, h:mm a")}
                          </div>
                        ) : null}
                        {/* Failure detail lives on the Analytics tab, where there
                            is room for the whole message. Truncated here it read
                            as noise, and sat under a green "all sent" badge. */}
                      </TableCell>
                      <TableCell className="text-right whitespace-nowrap">
                        {lead.is_enrolled ? (
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            className="text-muted-foreground hover:text-red-600"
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
