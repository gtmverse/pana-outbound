// @ts-nocheck
import { useEffect, useMemo, useRef, useState } from "react";
import useSWR from "swr";
import { useRouter } from "next/router";
import * as XLSX from "xlsx";
import {
  Download,
  Filter,
  Loader2,
  Plug,
  Search,
  Trash2,
  Upload,
  UploadCloud,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import PlatformLayout from "@/components/platform/platform-layout";
import PlatformRouteGuard from "@/components/platform/platform-route-guard";
import EventDirectorySpreadsheet from "@/components/platform/event-directory-spreadsheet";
import EventDirectoryReview from "@/components/platform/event-directory-review";
import WebflowIntegrationPanel from "@/components/platform/webflow-integration-panel";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import {
  AUDIENCE_SEGMENT_OPTIONS,
  EVENT_FORMAT_OPTIONS,
  EVENT_INDUSTRY_OPTIONS,
  EVENT_PRICE_BRACKET_OPTIONS,
} from "@/lib/platform/eventDirectoryOptions";

const FILTER_ALL = "__all__";

function EventDirectoryPage() {
  const router = useRouter();
  const [searchInput, setSearchInput] = useState("");
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("published");
  const [formatFilter, setFormatFilter] = useState("");
  const [industryFilter, setIndustryFilter] = useState("");
  const [audienceFilter, setAudienceFilter] = useState("");
  const [priceFilter, setPriceFilter] = useState("");
  const [locationInput, setLocationInput] = useState("");
  const [locationFilter, setLocationFilter] = useState("");
  const [filtersOpen, setFiltersOpen] = useState(false);
  const [selectedIds, setSelectedIds] = useState([]);
  const [refreshKey, setRefreshKey] = useState(0);
  const [integrationOpen, setIntegrationOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [bulkDeleteOpen, setBulkDeleteOpen] = useState(false);
  const [bulkDeleting, setBulkDeleting] = useState(false);
  const [pushingWebflow, setPushingWebflow] = useState(false);
  const [deleteAllOpen, setDeleteAllOpen] = useState(false);
  const [deleteAllConfirm, setDeleteAllConfirm] = useState("");
  const [deletingAll, setDeletingAll] = useState(false);
  const [importing, setImporting] = useState(false);
  const [useAiEnrichment, setUseAiEnrichment] = useState(false);
  const [importProgress, setImportProgress] = useState(null);
  const [preview, setPreview] = useState(null);
  const fileRef = useRef(null);

  useEffect(() => {
    if (router.query.tab === "review") setStatusFilter("review");
  }, [router.query.tab]);

  useEffect(() => {
    const timer = setTimeout(() => setSearch(searchInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [searchInput]);

  useEffect(() => {
    const timer = setTimeout(() => setLocationFilter(locationInput.trim()), 300);
    return () => clearTimeout(timer);
  }, [locationInput]);

  const { data: access } = useSWR("platform-access", () =>
    apiClient.getPlatformAccess(),
  );
  const canEdit = ["editor", "admin"].includes(access?.role);

  const filters = useMemo(
    () => ({
      format: formatFilter || undefined,
      industry: industryFilter || undefined,
      audience_segment: audienceFilter || undefined,
      price_bracket: priceFilter || undefined,
      location: locationFilter.trim() || undefined,
    }),
    [formatFilter, industryFilter, audienceFilter, priceFilter, locationFilter],
  );

  const hasActiveFilters = Boolean(
    formatFilter ||
      industryFilter ||
      audienceFilter ||
      priceFilter ||
      locationInput.trim() ||
      locationFilter,
  );

  const clearFilters = () => {
    setFormatFilter("");
    setIndustryFilter("");
    setAudienceFilter("");
    setPriceFilter("");
    setLocationInput("");
    setLocationFilter("");
    setSelectedIds([]);
  };

  const toggleFilters = () => {
    if (filtersOpen) {
      clearFilters();
      setFiltersOpen(false);
      return;
    }
    setFiltersOpen(true);
  };

  const { data: publishedMeta } = useSWR(
    ["platform-directory-count", "published", search, refreshKey, filters],
    () =>
      apiClient.getEventDirectorySheet({
        search: search || undefined,
        status: "published",
        count_only: true,
        ...filters,
      }),
  );
  const { data: unpublishedMeta } = useSWR(
    ["platform-directory-count", "unpublished", search, refreshKey, filters],
    () =>
      apiClient.getEventDirectorySheet({
        search: search || undefined,
        status: "unpublished",
        count_only: true,
        ...filters,
      }),
  );
  const publishedCount = publishedMeta?.count ?? 0;
  const unpublishedCount = unpublishedMeta?.count ?? 0;
  const total =
    statusFilter === "published" ? publishedCount : unpublishedCount;

  const bumpRefresh = () => setRefreshKey((k) => k + 1);

  const handleTabChange = (value) => {
    setStatusFilter(value);
    setSelectedIds([]);
  };

  const handleBulkDelete = async () => {
    const existingIds = selectedIds.filter((id) => !String(id).startsWith("new-"));
    if (existingIds.length === 0) {
      setBulkDeleteOpen(false);
      setSelectedIds([]);
      bumpRefresh();
      return;
    }
    setBulkDeleting(true);
    try {
      const result = await apiClient.bulkArchiveEventDirectoryEntries(existingIds);
      toast.success(`Archived ${result.archived} event(s)`);
      setSelectedIds([]);
      bumpRefresh();
    } catch (e) {
      toast.error(e?.message || "Bulk delete failed");
    } finally {
      setBulkDeleting(false);
      setBulkDeleteOpen(false);
    }
  };

  const handlePushSelectedToWebflow = async () => {
    const existingIds = selectedIds.filter((id) => !String(id).startsWith("new-"));
    if (existingIds.length === 0) {
      toast.error("Select at least one saved event (save new rows first).");
      return;
    }
    setPushingWebflow(true);
    try {
      const result = await apiClient.syncEventDirectorySheet({
        direction: "webflow",
        entryIds: existingIds,
      });
      const wf = result?.webflow || {};
      if (result?.queued) {
        toast.success(
          result.message ||
            `Webflow push started for ${existingIds.length} event(s).`,
        );
        setIntegrationOpen(true);
        return;
      }
      if (wf.errors?.length && !(wf.created || wf.updated)) {
        toast.error(
          wf.errors[0]?.error || result?.error || "Webflow push failed",
          { duration: 10000 },
        );
        return;
      }
      toast.success(
        result?.message ||
          `Pushed ${existingIds.length} event(s): ${wf.created || 0} created, ${wf.updated || 0} updated, ${wf.published || 0} published`,
      );
      if (wf.errors?.length) {
        toast.error(
          `${wf.errors.length} Webflow error(s). First: ${wf.errors[0]?.error || "unknown"}`,
          { duration: 8000 },
        );
      }
    } catch (e) {
      toast.error(e?.message || "Push to Webflow failed", { duration: 10000 });
    } finally {
      setPushingWebflow(false);
    }
  };

  const handleDeleteAll = async () => {
    if (deleteAllConfirm.trim() !== "DELETE_ALL") {
      toast.error('Type DELETE_ALL to confirm');
      return;
    }
    setDeletingAll(true);
    try {
      // Scope to the active tab only — never wipe the other tab's events.
      const result = await apiClient.deleteAllEventDirectoryEntries({
        hard: true,
        status: statusFilter === "unpublished" ? "unpublished" : "published",
      });
      toast.success(
        `Permanently deleted ${result.deleted ?? 0} ${
          statusFilter === "unpublished" ? "unpublished" : "published"
        } event(s)`,
      );
      setDeleteAllOpen(false);
      setDeleteAllConfirm("");
      bumpRefresh();
    } catch (e) {
      toast.error(e?.message || "Delete all failed");
    } finally {
      setDeletingAll(false);
    }
  };

  const handlePreview = async (file) => {
    if (!file) return;
    try {
      const result = await apiClient.previewEventDirectoryImport(file);
      setPreview(result);
    } catch (e) {
      toast.error(e?.message || "Preview failed");
    }
  };

  const pollImportStatus = async (batchId) => {
    const terminal = new Set(["completed", "failed"]);
    for (let attempt = 0; attempt < 3600; attempt += 1) {
      const batch = await apiClient.getEventDirectoryImport(batchId);
      const stats = batch.stats || {};
      setImportProgress({
        status: batch.status,
        phase: stats.phase,
        processed: stats.processed ?? 0,
        total: stats.total_rows ?? preview?.total_rows ?? 0,
        created: stats.created ?? 0,
        updated: stats.updated ?? 0,
        errors: stats.errors ?? 0,
      });
      if (terminal.has(batch.status)) return batch;
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
    throw new Error("Import is taking longer than expected.");
  };

  const handleImport = async () => {
    const file = fileRef.current?.files?.[0];
    if (!file) {
      toast.error("Choose a CSV or XLSX file");
      return;
    }
    setImporting(true);
    setImportProgress(null);
    try {
      const result = await apiClient.importEventDirectoryCsv(file, {
        use_ai_enrichment: useAiEnrichment,
        ai_mode: "gaps_only",
      });
      if (result.async && result.batch_id) {
        const batch = await pollImportStatus(result.batch_id);
        const stats = batch.stats || {};
        if (batch.status === "failed") {
          throw new Error(stats.fatal_error || "Import failed");
        }
        toast.success(
          `Import complete: ${stats.created} created, ${stats.updated} updated`,
        );
      } else {
        toast.success(
          `Import complete: ${result.created} created, ${result.updated} updated`,
        );
      }
      setImportOpen(false);
      setPreview(null);
      if (fileRef.current) fileRef.current.value = "";
      bumpRefresh();
    } catch (e) {
      toast.error(e?.message || "Import failed");
    } finally {
      setImporting(false);
      setImportProgress(null);
    }
  };

  const handleExportCsv = async (webflow = false) => {
    try {
      const blob = await apiClient.exportEventDirectoryCsv({ webflow });
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = webflow ? "event-directory-webflow.csv" : "event-directory.csv";
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      toast.error(e?.message || "Export failed");
    }
  };

  const handleExportXlsx = async () => {
    try {
      const data = await apiClient.getEventDirectorySheet({
        search: search || undefined,
        status: statusFilter,
        unpaginated: true,
        ...filters,
      });
      const rows = (data?.rows || []).map((row) => {
        const out = {};
        for (const col of data.columns || []) {
          out[col.label] = row[col.key] ?? "";
        }
        return out;
      });
      const ws = XLSX.utils.json_to_sheet(rows);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Events");
      XLSX.writeFile(wb, "event-directory.xlsx");
    } catch (e) {
      toast.error(e?.message || "XLSX export failed");
    }
  };

  return (
    <PlatformLayout title="Event directory">
      <div className="flex min-h-0 flex-1 flex-col gap-4">
        {/* Page header */}
        <div className="shrink-0">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div>
              <h1 className="text-lg font-semibold tracking-tight text-slate-900">
                Curated events
              </h1>
              <p className="mt-0.5 text-sm text-slate-500">
                {statusFilter === "published" ? "Published" : "Unpublished"} ·{" "}
                {total.toLocaleString()} event{total === 1 ? "" : "s"}
                {canEdit ? " · edit in the grid, then push to Webflow" : ""}
              </p>
            </div>
            {canEdit && (
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 border-slate-200 bg-white shadow-sm"
                  onClick={() => setIntegrationOpen(true)}
                >
                  <Plug className="mr-1.5 h-3.5 w-3.5" />
                  Webflow
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 border-slate-200 bg-white shadow-sm"
                  onClick={() => setImportOpen(true)}
                >
                  <Upload className="mr-1.5 h-3.5 w-3.5" />
                  Import
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 border-slate-200 bg-white shadow-sm"
                  onClick={() => handleExportCsv(false)}
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  CSV
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 border-slate-200 bg-white shadow-sm"
                  onClick={handleExportXlsx}
                >
                  <Download className="mr-1.5 h-3.5 w-3.5" />
                  XLSX
                </Button>
                {selectedIds.length > 0 && (
                  <>
                    <Button
                      variant="secondary"
                      size="sm"
                      className="h-8 shadow-sm"
                      onClick={handlePushSelectedToWebflow}
                      disabled={pushingWebflow}
                    >
                      {pushingWebflow ? (
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <UploadCloud className="mr-1.5 h-3.5 w-3.5" />
                      )}
                      {pushingWebflow
                        ? "Pushing…"
                        : `Push to Webflow (${selectedIds.length})`}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      className="h-8 border-red-200 text-red-600 shadow-sm hover:bg-red-50"
                      onClick={() => setBulkDeleteOpen(true)}
                    >
                      <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                      Archive ({selectedIds.length})
                    </Button>
                  </>
                )}
                {statusFilter !== "review" && (
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 border-red-200 text-red-600 shadow-sm hover:bg-red-50"
                  onClick={() => {
                    setDeleteAllConfirm("");
                    setDeleteAllOpen(true);
                  }}
                  disabled={total === 0}
                >
                  <Trash2 className="mr-1.5 h-3.5 w-3.5" />
                  {statusFilter === "unpublished"
                    ? "Delete unpublished"
                    : "Delete published"}
                </Button>
                )}
              </div>
            )}
          </div>
        </div>

        {/* Tabs + search */}
        <div className="flex shrink-0 flex-col gap-3">
          <Tabs value={statusFilter} onValueChange={handleTabChange}>
            <TabsList className="h-10 w-full justify-start gap-1 bg-slate-100 sm:w-auto">
              <TabsTrigger value="published" className="px-4">
                Published
                <span className="ml-2 rounded-md bg-white/80 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                  {publishedCount.toLocaleString()}
                </span>
              </TabsTrigger>
              <TabsTrigger value="unpublished" className="px-4">
                Unpublished
                <span className="ml-2 rounded-md bg-white/80 px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-slate-600">
                  {unpublishedCount.toLocaleString()}
                </span>
              </TabsTrigger>
              <TabsTrigger value="review" className="px-4">
                Review
              </TabsTrigger>
            </TabsList>
          </Tabs>
          {statusFilter !== "review" && (
          <div className="flex flex-col gap-2.5 rounded-lg border border-slate-200/80 bg-white px-3 py-2.5 shadow-sm">
            <div className="flex flex-wrap items-center gap-2">
              <div className="relative min-w-[200px] flex-1">
                <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                <Input
                  className="h-9 border-slate-200 bg-slate-50/50 pl-9 text-sm focus:bg-white"
                  placeholder="Search name, location, industry…"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                />
              </div>
              <Button
                type="button"
                variant="outline"
                size="sm"
                className={
                  filtersOpen
                    ? "h-9 border-violet-300 bg-violet-50 text-violet-700 hover:bg-violet-100"
                    : "h-9 border-slate-200 bg-white text-slate-700"
                }
                onClick={toggleFilters}
                aria-pressed={filtersOpen}
                aria-label={filtersOpen ? "Hide filters" : "Show filters"}
              >
                <Filter className="mr-1.5 h-3.5 w-3.5" />
                Filters
                {hasActiveFilters ? (
                  <span className="ml-1.5 inline-flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-600 px-1.5 text-[10px] font-semibold text-white">
                    !
                  </span>
                ) : null}
              </Button>
              {filtersOpen && hasActiveFilters ? (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="h-9 text-slate-600"
                  onClick={clearFilters}
                >
                  <X className="mr-1.5 h-3.5 w-3.5" />
                  Clear
                </Button>
              ) : null}
            </div>
            {filtersOpen ? (
            <div className="flex flex-wrap items-center gap-2">
              <Select
                value={formatFilter || FILTER_ALL}
                onValueChange={(v) =>
                  setFormatFilter(v === FILTER_ALL ? "" : v)
                }
              >
                <SelectTrigger className="h-9 w-[140px] border-slate-200 bg-slate-50/50 text-sm">
                  <SelectValue placeholder="Format" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={FILTER_ALL}>All formats</SelectItem>
                  {EVENT_FORMAT_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={industryFilter || FILTER_ALL}
                onValueChange={(v) =>
                  setIndustryFilter(v === FILTER_ALL ? "" : v)
                }
              >
                <SelectTrigger className="h-9 w-[200px] border-slate-200 bg-slate-50/50 text-sm">
                  <SelectValue placeholder="Industry" />
                </SelectTrigger>
                <SelectContent className="max-h-72">
                  <SelectItem value={FILTER_ALL}>All industries</SelectItem>
                  {EVENT_INDUSTRY_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={audienceFilter || FILTER_ALL}
                onValueChange={(v) =>
                  setAudienceFilter(v === FILTER_ALL ? "" : v)
                }
              >
                <SelectTrigger className="h-9 w-[180px] border-slate-200 bg-slate-50/50 text-sm">
                  <SelectValue placeholder="Audience" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={FILTER_ALL}>All audiences</SelectItem>
                  {AUDIENCE_SEGMENT_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Select
                value={priceFilter || FILTER_ALL}
                onValueChange={(v) =>
                  setPriceFilter(v === FILTER_ALL ? "" : v)
                }
              >
                <SelectTrigger className="h-9 w-[150px] border-slate-200 bg-slate-50/50 text-sm">
                  <SelectValue placeholder="Price" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value={FILTER_ALL}>All prices</SelectItem>
                  {EVENT_PRICE_BRACKET_OPTIONS.map((opt) => (
                    <SelectItem key={opt} value={opt}>
                      {opt}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
              <Input
                className="h-9 w-[160px] border-slate-200 bg-slate-50/50 text-sm focus:bg-white"
                placeholder="Location"
                value={locationInput}
                onChange={(e) => setLocationInput(e.target.value)}
              />
            </div>
            ) : null}
          </div>
          )}
        </div>

        {statusFilter === "review" ? (
          <EventDirectoryReview canEdit={canEdit} />
        ) : (
        <EventDirectorySpreadsheet
          canEdit={canEdit}
          search={search}
          statusFilter={statusFilter}
          filters={filters}
          selectedIds={selectedIds}
          onSelectedIdsChange={setSelectedIds}
          refreshKey={refreshKey}
          onPushToWebflow={handlePushSelectedToWebflow}
          pushingWebflow={pushingWebflow}
          onEventCreated={() => {
            setStatusFilter("unpublished");
            setSelectedIds([]);
            bumpRefresh();
          }}
          onSheetChanged={bumpRefresh}
        />
        )}
      </div>

      <WebflowIntegrationPanel
        open={integrationOpen}
        onOpenChange={setIntegrationOpen}
        onSynced={bumpRefresh}
      />

      <DeleteDialog
        open={bulkDeleteOpen}
        onOpenChange={setBulkDeleteOpen}
        title="Archive selected events?"
        description={`This will archive ${selectedIds.length} event(s).`}
        onConfirm={handleBulkDelete}
        isLoading={bulkDeleting}
        confirmText="Archive"
      />

      <Dialog
        open={deleteAllOpen}
        onOpenChange={(open) => {
          setDeleteAllOpen(open);
          if (!open) setDeleteAllConfirm("");
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>
              Delete all {statusFilter === "unpublished" ? "unpublished" : "published"}{" "}
              events?
            </DialogTitle>
            <DialogDescription>
              Permanently removes all {total.toLocaleString()}{" "}
              {statusFilter === "unpublished" ? "unpublished" : "published"} event
              {total === 1 ? "" : "s"} on this tab only. The other tab is not affected.
              Type DELETE_ALL to confirm.
            </DialogDescription>
          </DialogHeader>
          <Input
            value={deleteAllConfirm}
            onChange={(e) => setDeleteAllConfirm(e.target.value)}
            placeholder="DELETE_ALL"
          />
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setDeleteAllOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteAll}
              disabled={deletingAll || deleteAllConfirm.trim() !== "DELETE_ALL"}
            >
              {deletingAll ? "Deleting…" : "Permanently delete all"}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      <Dialog open={importOpen} onOpenChange={setImportOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Import events</DialogTitle>
            <DialogDescription>
              Upload a portal CSV export or a Webflow-style CSV/XLSX. Portal exports
              use columns like name/slug; Webflow uses Events/Item ID. Rows upsert by
              id, Item ID, or slug.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4">
            <Input
              ref={fileRef}
              type="file"
              accept=".csv,.xlsx"
              onChange={(e) => handlePreview(e.target.files?.[0])}
            />
            {preview && (
              <div className="rounded-md bg-gray-50 p-3 text-sm text-gray-700">
                <p className="font-medium">{preview.total_rows} rows detected</p>
                <p className="mt-1 text-xs text-gray-500">
                  {preview.indexed_columns?.length || 0} indexed ·{" "}
                  {preview.payload_columns?.length || 0} payload columns
                  {preview.format ? ` · format: ${preview.format}` : ""}
                </p>
                {preview.sample_rows?.length > 0 ? (
                  <p className="mt-1 text-xs text-gray-500">
                    Sample: {preview.sample_rows.map((r) => r.name).filter(Boolean).join(" · ")}
                  </p>
                ) : (
                  <p className="mt-1 text-xs text-amber-700">
                    No recognizable event name columns found. Use a portal CSV
                    export (name/slug) or a Webflow export (Events/Item ID).
                  </p>
                )}
              </div>
            )}
            <label className="flex items-start gap-2 text-sm">
              <Checkbox
                checked={useAiEnrichment}
                onCheckedChange={(v) => setUseAiEnrichment(Boolean(v))}
                className="mt-0.5"
              />
              <span>Enhance with AI (background, optional)</span>
            </label>
            {importProgress && (
              <p className="text-xs text-gray-600">
                {importProgress.phase}: {importProgress.processed}/
                {importProgress.total}
              </p>
            )}
            <Button onClick={handleImport} disabled={importing}>
              {importing ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Importing…
                </>
              ) : (
                "Run import"
              )}
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </PlatformLayout>
  );
}

export default function EventDirectoryPageWrapper() {
  return (
    <PlatformRouteGuard>
      <EventDirectoryPage />
    </PlatformRouteGuard>
  );
}

EventDirectoryPageWrapper.getLayout = function getLayout(page) {
  return page;
};
