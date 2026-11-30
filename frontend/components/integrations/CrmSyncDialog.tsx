// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { Loader2, Search, ChevronLeft, ChevronRight } from "lucide-react";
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
import { Input } from "@/components/ui/input";
import { Checkbox } from "@/components/ui/checkbox";
import { UserAvatar } from "@/components/ui/user-avatar";
import { cn } from "@/lib/utils";
import {
  formatCrmSyncSummary,
  integrationsClient,
  runCrmContactSync,
  type CrmSyncPreview,
} from "@/lib/integrations";

type WorkspaceEvent = { id: string; name: string };

type ContactItem = {
  id: string;
  first_name?: string;
  last_name?: string;
  display_name?: string;
  email?: string;
  company?: string;
  job_title?: string;
  phone?: string;
};

type CrmSyncDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  connectionId: string;
  providerLabel: string;
  workspaceEvents: WorkspaceEvent[];
  onSuccess?: () => void;
  showAutoSyncOption?: boolean;
  autoSyncEnabled?: boolean;
  onAutoSyncChange?: (value: boolean) => void;
};

type SyncLimitOption = "all" | "10" | "50" | "100" | "custom";

const limitChoices: { id: SyncLimitOption; label: string }[] = [
  { id: "all", label: "All contacts" },
  { id: "10", label: "10 records" },
  { id: "50", label: "50 records" },
  { id: "100", label: "100 records" },
  { id: "custom", label: "Custom amount" },
];

function resolveMaxRecords(option: SyncLimitOption, customVal: string): number | undefined {
  if (option === "all") return undefined;
  if (option === "custom") {
    const val = parseInt(customVal, 10);
    return isNaN(val) || val <= 0 ? undefined : val;
  }
  return parseInt(option, 10);
}

function contactDisplayName(contact: ContactItem): string {
  const fromParts = `${contact.first_name || ""} ${contact.last_name || ""}`.trim();
  return (contact.display_name || fromParts || "No name").trim();
}

const fieldClass =
  "h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900 shadow-none focus:border-gray-300 focus:outline-none focus:ring-1 focus:ring-gray-300";

export function CrmSyncDialog({
  open,
  onOpenChange,
  connectionId,
  providerLabel,
  workspaceEvents,
  onSuccess,
  showAutoSyncOption = false,
  autoSyncEnabled = false,
  onAutoSyncChange,
}: CrmSyncDialogProps) {
  const [eventId, setEventId] = useState("");
  const [syncMode, setSyncMode] = useState<"only_unsynced" | "incremental" | "full">("only_unsynced");
  const [limitOption, setLimitOption] = useState<SyncLimitOption>("all");
  const [customLimit, setCustomLimit] = useState("");
  const [syncContacts, setSyncContacts] = useState(true);
  const [syncMeetings, setSyncMeetings] = useState(false);
  const [syncDeals, setSyncDeals] = useState(false);

  const [syncing, setSyncing] = useState(false);
  const [progressLabel, setProgressLabel] = useState("");

  const [searchQuery, setSearchQuery] = useState("");
  const [pageSize, setPageSize] = useState<number>(10);
  const [currentCursor, setCurrentCursor] = useState<string | null>(null);
  const [cursorHistory, setCursorHistory] = useState<string[]>([]);
  const [selectedContactIds, setSelectedContactIds] = useState<Set<string>>(
    new Set(),
  );

  const { data: previewData } = useSWR(
    open && connectionId ? ["crm-sync-preview", connectionId] : null,
    () => integrationsClient.getConnectionSyncPreview(connectionId),
  );

  const preview = (previewData?.preview ?? {}) as CrmSyncPreview;
  const activeSync = previewData?.active_sync;

  const {
    data: contactsData,
    isLoading: loadingContacts,
    error: contactsError,
  } = useSWR(
    open && connectionId
      ? ["crm-contacts-page", connectionId, currentCursor, pageSize, searchQuery]
      : null,
    () =>
      integrationsClient.getConnectionContacts(connectionId, {
        after: currentCursor || undefined,
        limit: pageSize,
        search: searchQuery || undefined,
      }),
  );

  const contacts: ContactItem[] = contactsData?.contacts || [];
  const hasMore = Boolean(contactsData?.has_more);
  const nextCursor = contactsData?.next_cursor || null;

  useEffect(() => {
    if (!open) {
      setEventId("");
      setSyncMode("only_unsynced");
      setLimitOption("all");
      setCustomLimit("");
      setSyncContacts(true);
      setSyncMeetings(false);
      setSyncDeals(false);
      setProgressLabel("");
      setSearchQuery("");
      setPageSize(10);
      setCurrentCursor(null);
      setCursorHistory([]);
      setSelectedContactIds(new Set());
    }
  }, [open]);

  const isPageAllSelected = useMemo(() => {
    if (contacts.length === 0) return false;
    return contacts.every((c) => selectedContactIds.has(c.id));
  }, [contacts, selectedContactIds]);

  const toggleSelectAllPage = () => {
    const updated = new Set(selectedContactIds);
    if (isPageAllSelected) {
      contacts.forEach((c) => updated.delete(c.id));
    } else {
      contacts.forEach((c) => updated.add(c.id));
    }
    setSelectedContactIds(updated);
  };

  const toggleContact = (id: string) => {
    const updated = new Set(selectedContactIds);
    if (updated.has(id)) {
      updated.delete(id);
    } else {
      updated.add(id);
    }
    setSelectedContactIds(updated);
  };

  const handleNextPage = () => {
    if (nextCursor) {
      setCursorHistory((prev) => [...prev, currentCursor || ""]);
      setCurrentCursor(nextCursor);
    }
  };

  const handlePrevPage = () => {
    if (cursorHistory.length > 0) {
      const prevStack = [...cursorHistory];
      const prevCursor = prevStack.pop();
      setCursorHistory(prevStack);
      setCurrentCursor(prevCursor || null);
    }
  };

  const handleSync = async () => {
    if (!eventId && providerLabel !== "HubSpot") return;
    setSyncing(true);
    setProgressLabel("Starting sync…");
    try {
      const selectedIdsArray = Array.from(selectedContactIds);
      const maxRecords = resolveMaxRecords(limitOption, customLimit);
      const datasets: string[] = [];
      if (syncContacts) datasets.push("contacts");
      if (syncMeetings) datasets.push("meetings");
      if (syncDeals) datasets.push("deals");

      const result = await runCrmContactSync(
        connectionId,
        {
          event_id: eventId || undefined,
          selected_ids:
            selectedIdsArray.length > 0 ? selectedIdsArray : undefined,
          total_target:
            selectedIdsArray.length > 0 ? selectedIdsArray.length : undefined,
          use_for_auto_sync: showAutoSyncOption ? autoSyncEnabled : undefined,
          sync_mode: syncMode,
          only_unsynced: syncMode === "only_unsynced",
          incremental: syncMode === "incremental",
          datasets: datasets.length > 0 ? datasets : ["contacts"],
          max_records: maxRecords,
        },
        {
          onProgress: (run) => {
            const processed = run?.processed ?? 0;
            const target =
              run?.max_records ?? run?.total_target ?? selectedIdsArray.length;
            if (target) {
              setProgressLabel(
                `Syncing ${processed.toLocaleString()} / ${target.toLocaleString()}…`,
              );
            } else {
              setProgressLabel(
                `Syncing — ${processed.toLocaleString()} processed…`,
              );
            }
          },
        },
      );
      onOpenChange(false);
      onSuccess?.();
      const toast = (await import("react-hot-toast")).default;
      toast.success(formatCrmSyncSummary(result, result?.provider_key));
    } catch (error: any) {
      const toast = (await import("react-hot-toast")).default;
      toast.error(error?.message || `Failed to sync ${providerLabel}`);
    } finally {
      setSyncing(false);
      setProgressLabel("");
    }
  };

  const currentPageNumber = cursorHistory.length + 1;
  const selectedCount = selectedContactIds.size;
  const previewCount =
    typeof preview?.contacts_with_email === "number"
      ? preview.contacts_with_email
      : typeof preview?.total_contacts === "number"
        ? preview.total_contacts
        : null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className="flex max-h-[88vh] w-full max-w-xl flex-col gap-0 overflow-hidden p-0 sm:rounded-xl"
        {...({} as any)}
      >
        <DialogHeader className="space-y-1 border-b border-gray-100 px-6 pb-4 pt-5 text-left">
          <DialogTitle className="text-base font-semibold text-gray-900" {...({} as any)}>
            Sync {providerLabel} data
          </DialogTitle>
          <DialogDescription className="text-sm text-gray-500" {...({} as any)}>
            Choose an event, set sync options, or select specific contacts.
          </DialogDescription>
        </DialogHeader>

        <div className="min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-4">
          {activeSync?.is_active ? (
            <div className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              <Loader2 className="mt-0.5 h-3.5 w-3.5 shrink-0 animate-spin" />
              <span>
                A {providerLabel} sync is currently{" "}
                {activeSync.status === "queued" ? "queued" : "running"}. Starting
                another will queue behind it.
              </span>
            </div>
          ) : null}

          <div className="space-y-1.5">
            <Label
              htmlFor="crm-sync-event"
              className="text-[13px] font-medium text-gray-700"
            >
              Event {providerLabel === "HubSpot" && <span className="text-gray-400 font-normal">(Optional)</span>}
            </Label>
            <select
              id="crm-sync-event"
              className={fieldClass}
              value={eventId}
              onChange={(e) => setEventId(e.target.value)}
            >
              <option value="">
                {providerLabel === "HubSpot" ? "Choose an event (Optional)" : "Choose an event"}
              </option>
              {workspaceEvents.map((ev) => (
                <option key={ev.id} value={ev.id}>
                  {ev.name}
                </option>
              ))}
            </select>
          </div>

          <div>
            <Label className="font-semibold text-gray-800 text-[13px]">Sync Mode (Duplicate Handling)</Label>
            <p className="text-xs text-gray-500 mb-2">Select how to handle existing data to prevent unnecessary re-syncing.</p>
            <div className="space-y-2">
              <label className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${
                syncMode === "only_unsynced" ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-gray-200 hover:border-gray-300"
              }`}>
                <input
                  type="radio"
                  name="syncMode"
                  value="only_unsynced"
                  checked={syncMode === "only_unsynced"}
                  onChange={() => setSyncMode("only_unsynced")}
                  className="mt-0.5 h-4 w-4 text-primary"
                />
                <div>
                  <span className="block text-xs font-semibold text-gray-900">Unsynced Data Only (Skip Existing)</span>
                  <span className="block text-xs text-gray-500">Only import new records that have not been synced yet.</span>
                </div>
              </label>

              <label className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${
                syncMode === "incremental" ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-gray-200 hover:border-gray-300"
              }`}>
                <input
                  type="radio"
                  name="syncMode"
                  value="incremental"
                  checked={syncMode === "incremental"}
                  onChange={() => setSyncMode("incremental")}
                  className="mt-0.5 h-4 w-4 text-primary"
                />
                <div>
                  <span className="block text-xs font-semibold text-gray-900">Incremental Sync</span>
                  <span className="block text-xs text-gray-500">Sync only records created or modified since the last sync.</span>
                </div>
              </label>

              <label className={`flex items-start gap-3 rounded-lg border p-3 cursor-pointer transition-colors ${
                syncMode === "full" ? "border-primary bg-primary/5 ring-1 ring-primary" : "border-gray-200 hover:border-gray-300"
              }`}>
                <input
                  type="radio"
                  name="syncMode"
                  value="full"
                  checked={syncMode === "full"}
                  onChange={() => setSyncMode("full")}
                  className="mt-0.5 h-4 w-4 text-primary"
                />
                <div>
                  <span className="block text-xs font-semibold text-gray-900">Full Sync</span>
                  <span className="block text-xs text-gray-500">Sync all records from {providerLabel} and update workspace leads.</span>
                </div>
              </label>
            </div>
          </div>

          {providerLabel === "HubSpot" ? (
            <div>
              <Label className="font-semibold text-gray-800 text-[13px]">Datasets to Sync</Label>
              <div className="mt-2 space-y-2 border rounded-lg p-3 bg-gray-50/50">
                <label className="flex items-center gap-2.5 cursor-pointer text-xs font-medium text-gray-800">
                  <input
                    type="checkbox"
                    checked={syncContacts}
                    onChange={(e) => setSyncContacts(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-primary"
                  />
                  Contacts (Import/Sync CRM Contacts to Leads)
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer text-xs font-medium text-gray-800">
                  <input
                    type="checkbox"
                    checked={syncMeetings}
                    onChange={(e) => setSyncMeetings(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-primary"
                  />
                  Meetings & Calendar Bookings
                </label>
                <label className="flex items-center gap-2.5 cursor-pointer text-xs font-medium text-gray-800">
                  <input
                    type="checkbox"
                    checked={syncDeals}
                    onChange={(e) => setSyncDeals(e.target.checked)}
                    className="h-4 w-4 rounded border-gray-300 text-primary"
                  />
                  Deals & Closed Won Revenue Data
                </label>
              </div>
            </div>
          ) : null}

          <div className="overflow-hidden rounded-xl border border-gray-200">
            <div className="flex items-center justify-between gap-3 border-b border-gray-100 px-3 py-2.5">
              <div className="flex min-w-0 items-center gap-2">
                <h4 className="text-[13px] font-semibold text-gray-900">
                  Select Specific Contacts (Optional)
                </h4>
                {previewCount != null ? (
                  <span className="text-xs text-gray-400">
                    {previewCount.toLocaleString()} with email
                  </span>
                ) : null}
                {selectedCount > 0 ? (
                  <span className="rounded-full bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-700">
                    {selectedCount} selected
                  </span>
                ) : null}
              </div>
              <label className="flex shrink-0 items-center gap-1.5 text-xs text-gray-500">
                Per page
                <select
                  className="h-8 rounded-md border border-gray-200 bg-white px-2 text-xs text-gray-700 focus:outline-none focus:ring-1 focus:ring-gray-300"
                  value={pageSize}
                  onChange={(e) => {
                    setPageSize(Number(e.target.value));
                    setCurrentCursor(null);
                    setCursorHistory([]);
                  }}
                >
                  <option value={10}>10</option>
                  <option value={25}>25</option>
                  <option value={50}>50</option>
                  <option value={100}>100</option>
                </select>
              </label>
            </div>

            <div className="border-b border-gray-100 px-3 py-2">
              <div className="relative">
                <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
                <Input
                  type="search"
                  placeholder="Search name, email, or company"
                  className="h-9 rounded-lg border-gray-200 pl-9 text-sm shadow-none"
                  value={searchQuery}
                  onChange={(e) => {
                    setSearchQuery(e.target.value);
                    setCurrentCursor(null);
                    setCursorHistory([]);
                  }}
                />
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 border-b border-gray-100 bg-gray-50/70 px-3 py-2">
              <button
                type="button"
                onClick={toggleSelectAllPage}
                disabled={contacts.length === 0 || loadingContacts}
                className="flex items-center gap-2 text-[13px] text-gray-700 hover:text-gray-900 disabled:opacity-40"
              >
                <Checkbox
                  checked={isPageAllSelected}
                  className="pointer-events-none"
                  tabIndex={-1}
                />
                Select page
              </button>
              <span className="text-xs text-gray-400">Page {currentPageNumber}</span>
            </div>

            {loadingContacts ? (
              <div className="flex flex-col items-center justify-center gap-2 py-12 text-gray-500">
                <Loader2 className="h-5 w-5 animate-spin text-gray-400" />
                <span className="text-xs">Loading contacts…</span>
              </div>
            ) : contactsError ? (
              <div className="px-4 py-10 text-center text-xs text-red-600">
                Couldn’t load contacts. Try again.
              </div>
            ) : contacts.length === 0 ? (
              <div className="px-4 py-10 text-center text-sm text-gray-500">
                No contacts found
              </div>
            ) : (
              <div className="max-h-64 divide-y divide-gray-100 overflow-y-auto">
                {contacts.map((contact) => {
                  const isChecked = selectedContactIds.has(contact.id);
                  const name = contactDisplayName(contact);
                  return (
                    <button
                      key={contact.id}
                      type="button"
                      onClick={() => toggleContact(contact.id)}
                      className={cn(
                        "flex w-full items-center gap-3 px-3 py-2.5 text-left transition-colors",
                        isChecked ? "bg-gray-50" : "hover:bg-gray-50/80",
                      )}
                    >
                      <Checkbox
                        checked={isChecked}
                        className="pointer-events-none"
                        tabIndex={-1}
                      />
                      <UserAvatar
                        size="xs"
                        name={name}
                        email={contact.email}
                        toneSeed={contact.email || name}
                      />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-[13px] font-medium text-gray-900">
                          {name}
                        </p>
                        <p className="truncate text-xs text-gray-500">
                          {contact.email || "No email — skipped on sync"}
                        </p>
                      </div>
                      <div className="hidden min-w-0 max-w-[140px] shrink-0 text-right sm:block">
                        <p className="truncate text-xs text-gray-600">
                          {contact.company || "—"}
                        </p>
                        {contact.job_title ? (
                          <p className="truncate text-[11px] text-gray-400">
                            {contact.job_title}
                          </p>
                        ) : null}
                      </div>
                    </button>
                  );
                })}
              </div>
            )}

            <div className="flex items-center justify-between gap-2 border-t border-gray-100 px-3 py-2">
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handlePrevPage}
                disabled={cursorHistory.length === 0 || loadingContacts}
                className="h-8 px-2 text-xs text-gray-600"
              >
                <ChevronLeft className="h-3.5 w-3.5" />
                Previous
              </Button>
              <span className="text-xs text-gray-400">
                {contacts.length} on this page
              </span>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={handleNextPage}
                disabled={!hasMore || loadingContacts}
                className="h-8 px-2 text-xs text-gray-600"
              >
                Next
                <ChevronRight className="h-3.5 w-3.5" />
              </Button>
            </div>
          </div>

          {showAutoSyncOption ? (
            <label
              htmlFor="crm-auto-sync"
              className="flex cursor-pointer items-start gap-2.5 text-[13px] text-gray-600"
            >
              <Checkbox
                id="crm-auto-sync"
                checked={autoSyncEnabled}
                onCheckedChange={(checked) =>
                  onAutoSyncChange?.(checked === true)
                }
                className="mt-0.5"
              />
              Use this event for automatic sync every 30 minutes
            </label>
          ) : null}

          {progressLabel ? (
            <p className="flex items-center gap-2 text-xs font-medium text-gray-600">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {progressLabel}
            </p>
          ) : null}
        </div>

        <DialogFooter className="flex-row items-center justify-between gap-3 border-t border-gray-100 bg-gray-50/60 px-6 py-3 sm:space-x-0">
          <p className="min-w-0 flex-1 text-xs text-gray-500">
            {selectedCount > 0
              ? `${selectedCount} contact${selectedCount === 1 ? "" : "s"} selected`
              : "None selected — syncs all matching contacts"}
          </p>
          <div className="flex shrink-0 gap-2">
            <Button
              variant="outline"
              size="sm"
              onClick={() => onOpenChange(false)}
              disabled={syncing}
              className="h-9 rounded-lg"
            >
              Cancel
            </Button>
            <Button
              size="sm"
              onClick={handleSync}
              disabled={(!eventId && providerLabel !== "HubSpot") || syncing || (!syncContacts && !syncMeetings && !syncDeals)}
              className="h-9 rounded-lg bg-primary text-primary-foreground"
            >
              {syncing ? (
                <span className="flex items-center gap-1.5">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Syncing…
                </span>
              ) : selectedCount > 0 ? (
                `Sync ${selectedCount}`
              ) : (
                "Start sync"
              )}
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
