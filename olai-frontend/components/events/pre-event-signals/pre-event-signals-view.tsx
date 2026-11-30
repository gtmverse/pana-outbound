// @ts-nocheck
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  ChevronDown,
  ChevronUp,
  Play,
  RefreshCw,
  Settings,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import toast from "react-hot-toast";
import { cn } from "@/lib/utils";
import { EventMetricGrid, EventMetricTile, EventTabToolbar } from "@/components/events/event-tab-ui";
import {
  AUTHOR_KIND_TABS,
  ICP_FILTERS,
  DEFAULT_SCRAPE_FREQUENCY_HOURS,
  MOCK_ENRICHMENT_CREDITS,
  SIGNAL_TYPE_FILTERS,
  SIGNAL_TYPE_LABELS,
  STATUS_FILTERS,
  SIGNALS_PAGE_SIZE,
  creditsStorageKey,
} from "./constants";
import { ConfigSheet } from "./config-sheet";
import { EmptyState } from "./empty-state";
import { EnrichDialog } from "./enrich-dialog";
import { EnrichedReviewTable } from "./enriched-review-table";
import { IntelligencePanel } from "./intelligence-panel";
import { SignalsTable } from "./signals-table";
import { displayName, describeLastScrape, isConfigured, suggestHashtagsFromEventName } from "./utils";

function AccuracyReportCard({ report }) {
  if (!report) return null;
  return (
    <details className="rounded-lg border border-blue-200 bg-blue-50 p-4">
      <summary className="text-sm font-semibold text-blue-900 cursor-pointer">
        Post-event accuracy · {report.overall_accuracy_pct}%
      </summary>
      <div className="mt-3 grid grid-cols-3 gap-2 text-sm">
        <div>
          <p className="text-xs text-gray-500">Approved</p>
          <p className="font-semibold">{report.total_approved}</p>
        </div>
        <div>
          <p className="text-xs text-gray-500">Attended</p>
          <p className="font-semibold">{report.total_matched_attendees}</p>
        </div>
        <div>
          <p className="text-xs text-gray-500">Accuracy</p>
          <p className="font-semibold text-blue-700">{report.overall_accuracy_pct}%</p>
        </div>
      </div>
    </details>
  );
}

/** One toast slot per scrape: the result replaces "Scrape started" instead of stacking. */
const SCRAPE_TOAST_ID = "signal-scrape-status";

export default function PreEventSignalsView({
  eventId,
  workspaceId,
  eventStatus,
  eventName,
}) {
  const basePath = `/v1/${workspaceId}/events/${eventId}`;
  const workspaceSignalsPath = `/v1/${workspaceId}/signals`;

  const [configSheetOpen, setConfigSheetOpen] = useState(false);
  const [config, setConfig] = useState(null);
  const [configForm, setConfigForm] = useState({
    hashtags: [],
    twitter_search_terms: [],
    speaker_handles: [],
    linkedin_event_url: "",
    scrape_frequency_hours: DEFAULT_SCRAPE_FREQUENCY_HOURS,
    is_active: false,
    auto_dismiss_below_icp: "",
  });
  const [signals, setSignals] = useState([]);
  const [signalsTotalCount, setSignalsTotalCount] = useState(0);
  const [summary, setSummary] = useState(null);
  const [accuracyReport, setAccuracyReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [starting, setStarting] = useState(false);
  const [scraping, setScraping] = useState(false);
  const [scrapePending, setScrapePending] = useState(false);
  const scrapeBaselineRef = useRef(null);
  const [filterStatus, setFilterStatus] = useState("pending");
  const [viewTab, setViewTab] = useState("signals");
  const [authorKindTab, setAuthorKindTab] = useState("person");
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [filterSignalType, setFilterSignalType] = useState("all");
  const [filterIcp, setFilterIcp] = useState("all");
  const [minScore, setMinScore] = useState("");
  const [bulkMinScore, setBulkMinScore] = useState("60");
  const [bulkApproving, setBulkApproving] = useState(false);
  const [convertingId, setConvertingId] = useState(null);
  const [enrichingId, setEnrichingId] = useState(null);
  const [enrichDialogOpen, setEnrichDialogOpen] = useState(false);
  const [enrichTarget, setEnrichTarget] = useState({
    count: 0,
    signal: null,
    mode: "single",
  });
  const [enrichConfirming, setEnrichConfirming] = useState(false);
  const [enrichmentQueue, setEnrichmentQueue] = useState(null);
  const [importingIntelligence, setImportingIntelligence] = useState(false);
  const [intelligenceEntities, setIntelligenceEntities] = useState([]);
  const [intelligenceLoading, setIntelligenceLoading] = useState(false);
  const [enrichingEntityId, setEnrichingEntityId] = useState(null);
  const [creditsAvailable, setCreditsAvailable] = useState(MOCK_ENRICHMENT_CREDITS);
  const [signalsPage, setSignalsPage] = useState(1);
  const [signalsPageSize, setSignalsPageSize] = useState(SIGNALS_PAGE_SIZE);
  const [calibrationOpen, setCalibrationOpen] = useState(false);
  const [weightSuggestions, setWeightSuggestions] = useState(null);
  const [selectedWeightTypes, setSelectedWeightTypes] = useState(new Set());
  const [applyingWeights, setApplyingWeights] = useState(false);

  const suggestedHashtags = useMemo(
    () => suggestHashtagsFromEventName(eventName),
    [eventName],
  );

  useEffect(() => {
    if (typeof window === "undefined" || !workspaceId) return;
    const stored = localStorage.getItem(creditsStorageKey(workspaceId));
    if (stored != null) setCreditsAvailable(Number(stored) || 0);
  }, [workspaceId]);

  const fetchConfig = async () => {
    const response = await apiClient.get(`${basePath}/signal-config/`);
    const data = response?.data ?? response;
    setConfig(data);
    setConfigForm({
      hashtags: data?.hashtags?.length ? data.hashtags : suggestedHashtags,
      twitter_search_terms: data?.twitter_search_terms ?? [],
      speaker_handles: data?.speaker_handles ?? [],
      linkedin_event_url: data?.linkedin_event_url ?? "",
      scrape_frequency_hours: data?.scrape_frequency_hours ?? DEFAULT_SCRAPE_FREQUENCY_HOURS,
      is_active: data?.is_active ?? false,
      auto_dismiss_below_icp:
        data?.auto_dismiss_below_icp != null ? String(data.auto_dismiss_below_icp) : "",
    });
  };

  const fetchSignals = useCallback(async () => {
    const params = {
      page: signalsPage,
      page_size: signalsPageSize,
    };
    const status =
      viewTab === "enriched" ? "enriched_pending_review" : filterStatus;
    if (status !== "all") params.status = status;
    if (filterSignalType !== "all") params.signal_type = filterSignalType;
    if (filterIcp !== "all") params.icp_match = filterIcp;
    if (minScore !== "") params.min_score = minScore;
    // People/Companies split is only for enriched review.
    if (viewTab === "enriched") params.author_kind = authorKindTab;
    try {
      const response = await apiClient.get(`${basePath}/signals/`, { params });
      const results = response?.results ?? (Array.isArray(response) ? response : []);
      const count =
        typeof response?.count === "number" ? response.count : results.length;
      setSignals(Array.isArray(results) ? results : []);
      setSignalsTotalCount(count);
    } catch (error) {
      if (error?.status === 404 && signalsPage !== 1) {
        setSignalsPage(1);
        return;
      }
      throw error;
    }
  }, [
    basePath,
    filterStatus,
    filterSignalType,
    filterIcp,
    minScore,
    viewTab,
    signalsPage,
    signalsPageSize,
    authorKindTab,
  ]);

  const fetchSummary = async () => {
    const response = await apiClient.get(`${basePath}/signals/summary/`);
    setSummary(response?.data ?? response);
  };

  const fetchAccuracyReport = async () => {
    if (eventStatus !== "completed") {
      setAccuracyReport(null);
      return;
    }
    try {
      const response = await apiClient.get(`${basePath}/signals/accuracy-report/`);
      setAccuracyReport(response?.data ?? response);
    } catch {
      setAccuracyReport(null);
    }
  };

  const fetchIntelligence = async () => {
    try {
      setIntelligenceLoading(true);
      const response = await apiClient.listEventIntelligence(workspaceId, eventId);
      const results =
        response?.results ??
        response?.data?.results ??
        (Array.isArray(response?.data) ? response.data : null) ??
        (Array.isArray(response) ? response : []);
      setIntelligenceEntities(Array.isArray(results) ? results : []);
    } catch {
      setIntelligenceEntities([]);
    } finally {
      setIntelligenceLoading(false);
    }
  };

  const fetchWeightSuggestions = async () => {
    try {
      const response = await apiClient.get(`${workspaceSignalsPath}/weight-suggestions/`);
      setWeightSuggestions(response?.data?.suggestions ?? response?.suggestions ?? null);
    } catch {
      setWeightSuggestions(null);
    }
  };

  const loadAll = async () => {
    try {
      setLoading(true);
      await Promise.all([
        fetchConfig(),
        fetchSignals(),
        fetchSummary(),
        fetchAccuracyReport(),
        fetchWeightSuggestions(),
        fetchIntelligence(),
      ]);
    } catch (error) {
      console.error("Failed to load pre-event signals:", error);
      toast.error("Failed to load pre-event signals");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (eventId && workspaceId) loadAll();
  }, [eventId, workspaceId]);

  useEffect(() => {
    if (eventId && workspaceId && !loading) fetchSignals();
  }, [eventId, workspaceId, loading, fetchSignals]);

  const hasEnrichmentInProgress = useMemo(
    () =>
      signals.some((s) =>
        ["pending", "in_progress"].includes(s.enrichment_status),
      ),
    [signals],
  );

  useEffect(() => {
    if (!hasEnrichmentInProgress && !enrichmentQueue) return;
    const poll = setInterval(() => {
      fetchSignals();
      fetchSummary();
    }, 4000);
    return () => clearInterval(poll);
  }, [hasEnrichmentInProgress, enrichmentQueue, fetchSignals]);

  useEffect(() => {
    if (viewTab === "enriched" && enrichmentQueue && signals.length > 0) {
      setEnrichmentQueue(null);
    }
  }, [viewTab, enrichmentQueue, signals.length]);

  const pollScrapeCompletion = useCallback(async () => {
    const response = await apiClient.get(`${basePath}/signal-config/`);
    const data = response?.data ?? response;
    const newScrapedAt = data?.last_scraped_at ?? null;
    if (!newScrapedAt || newScrapedAt === scrapeBaselineRef.current) {
      return false;
    }

    setConfig(data);
    setScrapePending(false);
    await Promise.all([fetchSignals(), fetchSummary()]);

    const result = data?.last_scrape_result;
    const processed = result?.processed ?? 0;
    if (processed > 0) {
      toast.success(
        `Scrape complete — ${processed} signal${processed === 1 ? "" : "s"} found`,
        { id: SCRAPE_TOAST_ID },
      );
    } else {
      toast.success("Scrape complete — no new signals", { id: SCRAPE_TOAST_ID });
    }
    return true;
  }, [basePath, fetchSignals, fetchSummary]);

  useEffect(() => {
    if (!scrapePending) return undefined;

    const poll = setInterval(() => {
      pollScrapeCompletion().catch(() => {});
    }, 4000);
    pollScrapeCompletion().catch(() => {});

    const timeout = setTimeout(() => {
      setScrapePending(false);
      toast.error("Scrape is taking longer than expected — try Refresh in a minute", { id: SCRAPE_TOAST_ID });
    }, 600_000);

    return () => {
      clearInterval(poll);
      clearTimeout(timeout);
    };
  }, [scrapePending, pollScrapeCompletion]);

  useEffect(() => {
    setSelectedIds(new Set());
  }, [viewTab, filterStatus, filterSignalType, filterIcp, minScore, authorKindTab]);

  useEffect(() => {
    setSignalsPage(1);
  }, [viewTab, filterStatus, filterSignalType, filterIcp, minScore, authorKindTab]);

  const buildConfigPayload = (overrides = {}) => ({
    hashtags: configForm.hashtags,
    twitter_search_terms: config?.twitter_search_terms ?? configForm.twitter_search_terms ?? [],
    speaker_handles: config?.speaker_handles ?? configForm.speaker_handles ?? [],
    linkedin_event_url: config?.linkedin_event_url ?? configForm.linkedin_event_url ?? "",
    scrape_frequency_hours: configForm.scrape_frequency_hours,
    is_active: configForm.is_active,
    auto_dismiss_below_icp:
      configForm.auto_dismiss_below_icp === ""
        ? null
        : Number(configForm.auto_dismiss_below_icp),
    ...overrides,
  });

  const saveConfig = async (enableSchedule = false) => {
    try {
      setSaving(true);
      // Explicit: "Save (manual only)" disables schedule; "Save & schedule" enables it.
      const isActive = Boolean(enableSchedule);
      await apiClient.post(
        `${basePath}/signal-config/`,
        buildConfigPayload({ is_active: isActive }),
      );
      setConfigForm((form) => ({ ...form, is_active: isActive }));
      toast.success(
        isActive
          ? "Scheduled monitoring saved"
          : "Configuration saved — scrapes stay one-time until you schedule",
      );
      await fetchConfig();
      if (isActive) setConfigSheetOpen(false);
    } catch (error) {
      toast.error("Failed to save configuration");
    } finally {
      setSaving(false);
    }
  };

  const setScheduledMonitoring = async (enabled) => {
    try {
      setSaving(true);
      await apiClient.post(
        `${basePath}/signal-config/`,
        buildConfigPayload({ is_active: enabled }),
      );
      setConfigForm((form) => ({ ...form, is_active: enabled }));
      toast.success(
        enabled
          ? "Scheduled monitoring enabled"
          : "Scheduled monitoring off — use Run scrape for one-time runs",
      );
      await fetchConfig();
    } catch {
      toast.error("Failed to update monitoring");
    } finally {
      setSaving(false);
    }
  };

  const openConfigure = () => {
    if (!configForm.hashtags?.length && suggestedHashtags.length) {
      setConfigForm((form) => ({ ...form, hashtags: suggestedHashtags }));
    }
    setConfigSheetOpen(true);
  };

  const resolveAutoConfigHashtags = () => {
    if (suggestedHashtags.length > 0) return suggestedHashtags;
    if (configForm.hashtags?.length) return configForm.hashtags;
    return [];
  };

  /** Persist suggested hashtags when not yet configured (no manual Configure step). */
  const ensureConfiguredForScrape = async () => {
    if (isConfigured(config)) {
      return { ok: true, autoConfigured: false };
    }

    const hashtags = resolveAutoConfigHashtags();
    if (!hashtags.length) {
      return { ok: false, reason: "no_hashtags" };
    }

    const scrapeFrequencyHours =
      config?.scrape_frequency_hours ?? DEFAULT_SCRAPE_FREQUENCY_HOURS;

    // Keep one-time default: configuring for a scrape must not enable Beat scheduling.
    await apiClient.post(
      `${basePath}/signal-config/`,
      buildConfigPayload({
        hashtags,
        scrape_frequency_hours: scrapeFrequencyHours,
        is_active: false,
      }),
    );

    setConfigForm((form) => ({
      ...form,
      hashtags,
      scrape_frequency_hours: scrapeFrequencyHours,
      is_active: false,
    }));
    await fetchConfig();

    return { ok: true, autoConfigured: true, hashtags };
  };

  const executeScrape = async () => {
    scrapeBaselineRef.current = config?.last_scraped_at ?? null;
    const response = await apiClient.post(`${basePath}/signals/run-scrape/`);
    const data = response?.data ?? response;
    if (data?.status === "completed") {
      const processed = data.processed ?? 0;
      if (processed > 0) {
        toast.success(
          `Scrape complete — ${processed} signal${processed === 1 ? "" : "s"} found`,
          { id: SCRAPE_TOAST_ID },
        );
      } else {
        toast.success("Scrape complete — no new signals", { id: SCRAPE_TOAST_ID });
      }
      await loadAll();
    } else {
      setScrapePending(true);
      toast.success("Scrape started — results will appear shortly", { id: SCRAPE_TOAST_ID });
    }
  };

  const runScrape = async () => {
    try {
      setScraping(true);
      const ensured = await ensureConfiguredForScrape();
      if (!ensured.ok) {
        toast.error("Add hashtags to monitor, or use an event name we can suggest tags from");
        openConfigure();
        return;
      }
      if (ensured.autoConfigured) {
        const preview = ensured.hashtags.slice(0, 3).join(", ");
        toast.success(`Configured ${preview} — starting one-time scrape`);
      }
      await executeScrape();
    } catch (error) {
      toast.error("Failed to start scrape");
    } finally {
      setScraping(false);
    }
  };

  const quickStartWithHashtags = async () => {
    try {
      setStarting(true);
      await runScrape();
    } finally {
      setStarting(false);
    }
  };

  const importDirectoryIntelligence = async () => {
    setImportingIntelligence(true);
    try {
      const result = await apiClient.importEventIntelligenceFromDirectory(
        workspaceId,
        eventId,
        { seed_signal_handles: true },
      );
      toast.success(
        `Imported ${result.entity_count || 0} entities` +
          (result.handles_added
            ? ` · ${result.handles_added} speaker handle(s) added`
            : ""),
      );
      setViewTab("intelligence");
      await Promise.all([fetchConfig(), fetchIntelligence()]);
    } catch (err) {
      toast.error(
        err?.message ||
          "No directory intelligence to import — publish from Site scrapes first",
      );
    } finally {
      setImportingIntelligence(false);
    }
  };

  const enrichIntelligenceEntity = async (entity) => {
    if (!entity?.id) return;
    setEnrichingEntityId(entity.id);
    try {
      await apiClient.enrichEventIntelligenceEntity(
        workspaceId,
        eventId,
        entity.id,
      );
      toast.success(`Enriched ${entity.name || "entity"}`);
      await fetchIntelligence();
    } catch (err) {
      toast.error(err?.message || "Failed to enrich entity");
    } finally {
      setEnrichingEntityId(null);
    }
  };

  const convertSignalToLead = async (signal) => {
    try {
      setConvertingId(signal.id);
      const response = await apiClient.post(
        `${basePath}/signals/${signal.id}/convert-to-lead/`,
      );
      const data = response?.data ?? response;
      const lead = data?.lead ?? {};
      toast.success(`Lead created — ${lead.display_name || displayName(signal)}`);
      await Promise.all([fetchSignals(), fetchSummary()]);
    } catch {
      toast.error("Failed to create lead");
    } finally {
      setConvertingId(null);
    }
  };

  const dismissSignal = async (signalId) => {
    try {
      await apiClient.patch(`${basePath}/signals/${signalId}/`, {
        review_status: "dismissed",
      });
      toast.success("Signal dismissed");
      await Promise.all([fetchSignals(), fetchSummary()]);
    } catch {
      toast.error("Failed to dismiss");
    }
  };

  const bulkApproveEnriched = async () => {
    const ids = [...selectedIds];
    if (!ids.length) return toast.error("Select enriched signals to approve");
    try {
      setBulkApproving(true);
      const response = await apiClient.post(`${basePath}/signals/bulk-approve/`, {
        signal_ids: ids,
      });
      const created = response?.leads_created ?? response?.data?.leads_created ?? 0;
      toast.success(`Created ${created} lead${created !== 1 ? "s" : ""}`);
      setSelectedIds(new Set());
      await Promise.all([fetchSignals(), fetchSummary()]);
    } catch {
      toast.error("Bulk approve failed");
    } finally {
      setBulkApproving(false);
    }
  };

  const bulkApprove = async () => {
    if (viewTab === "enriched") {
      return bulkApproveEnriched();
    }
    const threshold = parseInt(bulkMinScore, 10);
    if (Number.isNaN(threshold)) return toast.error("Invalid score");
    try {
      setBulkApproving(true);
      const response = await apiClient.post(`${basePath}/signals/bulk-approve/`, {
        min_score: threshold,
      });
      const created = response?.leads_created ?? response?.data?.leads_created ?? 0;
      toast.success(`Created ${created} lead${created !== 1 ? "s" : ""}`);
      await Promise.all([fetchSignals(), fetchSummary()]);
    } catch {
      toast.error("Bulk approve failed");
    } finally {
      setBulkApproving(false);
    }
  };

  const applyReveal = (count) => {
    const nextCredits = Math.max(0, creditsAvailable - count);
    setCreditsAvailable(nextCredits);
    localStorage.setItem(creditsStorageKey(workspaceId), String(nextCredits));
  };

  const enrichSignals = async (signalIds) => {
    if (!signalIds.length) return;
    applyReveal(signalIds.length);
    if (signalIds.length === 1) {
      await apiClient.post(`${basePath}/signals/${signalIds[0]}/enrich/`);
    } else {
      await apiClient.post(`${basePath}/signals/bulk-enrich/`, {
        signal_ids: signalIds,
      });
    }
    toast.success(
      `Enrichment started for ${signalIds.length} signal${signalIds.length !== 1 ? "s" : ""}`,
    );
    setTimeout(() => {
      fetchSummary();
    }, 2000);
  };

  const confirmEnrich = async () => {
    setEnrichConfirming(true);
    try {
      if (enrichTarget.mode === "single" && enrichTarget.signal) {
        setEnrichingId(enrichTarget.signal.id);
        await enrichSignals([enrichTarget.signal.id]);
      } else if (enrichTarget.mode === "selected") {
        const ids = [...selectedIds];
        await enrichSignals(ids);
        setSelectedIds(new Set());
      } else if (enrichTarget.mode === "page") {
        const ids = signals
          .filter((s) => !s.enrichment_status)
          .map((s) => s.id);
        await enrichSignals(ids);
        setSelectedIds(new Set());
      }
      setEnrichmentQueue({ count: enrichTarget.count });
      setSignalsPage(1);
      setViewTab("enriched");
      setSelectedIds(new Set());
      setEnrichDialogOpen(false);
    } catch {
      toast.error("Failed to start enrichment");
    } finally {
      setEnrichConfirming(false);
      setEnrichingId(null);
    }
  };

  const openEnrichPage = () => {
    const count = selectableOnPage.length;
    if (!count) return toast.error("No signals to enrich on this page");
    setEnrichTarget({ count, signal: null, mode: "page" });
    setEnrichDialogOpen(true);
  };

  const openEnrichSelected = () => {
    const count = selectedIds.size;
    if (!count) return toast.error("Select signals to enrich");
    setEnrichTarget({ count, signal: null, mode: "selected" });
    setEnrichDialogOpen(true);
  };

  const openEnrichOne = (signal) => {
    setEnrichTarget({ count: 1, signal, mode: "single" });
    setEnrichDialogOpen(true);
  };

  const totalFound = summary?.total_count ?? 0;
  const pendingCount = summary?.pending_count ?? 0;
  const enrichedCount = summary?.enriched_count ?? 0;
  const signalsTotalPages = Math.max(
    1,
    Math.ceil(signalsTotalCount / signalsPageSize),
  );
  const signalsPageStart = signalsTotalCount
    ? (signalsPage - 1) * signalsPageSize + 1
    : 0;
  const signalsRangeEnd = Math.min(
    signalsPage * signalsPageSize,
    signalsTotalCount,
  );
  const hasAnySignals = totalFound > 0;
  const intelligenceCount = intelligenceEntities.length;
  const filterEmptyMessage = "No matches found for the applied filters.";

  const selectableOnPage = signals.filter((signal) => !signal.enrichment_status);

  const paginationProps = {
    currentPage: signalsPage,
    totalPages: signalsTotalPages,
    totalCount: signalsTotalCount,
    pageSize: signalsPageSize,
    rangeStart: signalsPageStart,
    rangeEnd: signalsRangeEnd,
    onPageChange: setSignalsPage,
    onPageSizeChange: (size: number) => {
      setSignalsPageSize(size);
      setSignalsPage(1);
    },
  };

  const toggleSelect = (id) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const toggleSelectAll = () => {
    if (viewTab === "signals") {
      if (
        selectableOnPage.length > 0 &&
        selectableOnPage.every((s) => selectedIds.has(s.id))
      ) {
        setSelectedIds(new Set());
      } else {
        setSelectedIds(new Set(selectableOnPage.map((s) => s.id)));
      }
      return;
    }
    if (signals.length > 0 && signals.every((s) => selectedIds.has(s.id))) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(signals.map((s) => s.id)));
    }
  };

  const allSelected =
    viewTab === "signals"
      ? selectableOnPage.length > 0 &&
        selectableOnPage.every((s) => selectedIds.has(s.id))
      : signals.length > 0 && signals.every((s) => selectedIds.has(s.id));
  const statusLabel = config?.is_active
    ? "Scheduled"
    : isConfigured(config)
      ? "Manual"
      : "Not configured";
  const scrapeInProgress = scraping || scrapePending;
  const lastScrapeSummary = useMemo(() => describeLastScrape(config), [config]);

  if (loading) return <SectionLoader />;

  return (
    <div className="mx-auto max-w-5xl space-y-4">
      <EventTabToolbar
        title="Pre-event signals"
        actions={
          <>
            <span
              className={cn(
                "inline-flex items-center rounded-md border px-2 py-0.5 text-[10px] font-medium",
                config?.is_active
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : "border-gray-200 bg-gray-50 text-gray-600",
              )}
            >
              {statusLabel}
            </span>
            <Button variant="outline" size="sm" onClick={loadAll}>
              <RefreshCw className="mr-1 h-4 w-4" />
              Refresh
            </Button>
            <Button variant="outline" size="sm" onClick={runScrape} disabled={scrapeInProgress}>
              <Play className="mr-1 h-4 w-4" />
              {scrapeInProgress ? "Running…" : "Run once"}
            </Button>
            {isConfigured(config) ? (
              <Button
                variant="outline"
                size="sm"
                onClick={() => setScheduledMonitoring(!config?.is_active)}
                disabled={saving}
              >
                {config?.is_active ? "Stop schedule" : "Enable schedule"}
              </Button>
            ) : null}
            <Button
              variant="outline"
              size="sm"
              onClick={importDirectoryIntelligence}
              disabled={importingIntelligence}
            >
              <RefreshCw
                className={cn(
                  "mr-1 h-4 w-4",
                  importingIntelligence && "animate-spin",
                )}
              />
              {importingIntelligence ? "Importing…" : "Import intelligence"}
            </Button>
            <Button size="sm" onClick={openConfigure}>
              <Settings className="mr-1 h-4 w-4" />
              Configure
            </Button>
          </>
        }
      />

      {(scrapeInProgress || lastScrapeSummary) && (
        <div className="space-y-2">
          {scrapeInProgress ? (
            <div className="flex items-center gap-2 rounded-lg border border-blue-200 bg-blue-50 px-4 py-2.5 text-sm text-blue-900">
              <RefreshCw className="h-4 w-4 shrink-0 animate-spin" />
              <span>Scraping for signals… this can take a few minutes.</span>
            </div>
          ) : null}
          {!scrapeInProgress && lastScrapeSummary ? (
            <p className="text-xs text-gray-500">{lastScrapeSummary}</p>
          ) : null}
        </div>
      )}

      {summary ? (
        <EventMetricGrid columns={5}>
          {[
            { label: "Signals found", value: totalFound },
            { label: "Awaiting enrich", value: pendingCount },
            { label: "Enriched review", value: enrichedCount },
            { label: "Approved leads", value: summary.approved_count ?? 0 },
            { label: "Credits", value: creditsAvailable },
          ].map((stat) => (
            <EventMetricTile key={stat.label} label={stat.label} value={stat.value} />
          ))}
        </EventMetricGrid>
      ) : null}

      <div className="flex flex-wrap items-center gap-3">
        <div className="flex gap-1">
          {[
            { id: "signals", label: "Signals", count: pendingCount },
            { id: "enriched", label: "Enriched", count: enrichedCount },
            { id: "intelligence", label: "Intelligence", count: intelligenceCount },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                setSignalsPage(1);
                setViewTab(tab.id);
              }}
              className={cn(
                "flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                viewTab === tab.id
                  ? "bg-gray-100 text-gray-900"
                  : "text-gray-600 hover:bg-gray-50",
              )}
            >
              {tab.label}
              {tab.count > 0 ? (
                <span className="rounded-full bg-gray-200 px-1.5 py-0.5 text-[10px] tabular-nums">
                  {tab.count}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        {viewTab === "enriched" ? (
          <div className="flex gap-1 rounded-lg border border-gray-200 bg-white p-1">
            {AUTHOR_KIND_TABS.map((tab) => {
              const count =
                tab.value === "person"
                  ? summary?.enriched_people_count ?? 0
                  : summary?.enriched_company_count ?? 0;
              return (
                <button
                  key={tab.value}
                  type="button"
                  onClick={() => {
                    setSignalsPage(1);
                    setAuthorKindTab(tab.value);
                  }}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    authorKindTab === tab.value
                      ? "bg-primary/10 text-primary"
                      : "text-gray-600 hover:bg-gray-50",
                  )}
                >
                  {tab.label}
                  {count > 0 ? (
                    <span className="rounded-full bg-gray-200 px-1.5 py-0.5 text-[10px] tabular-nums">
                      {count}
                    </span>
                  ) : null}
                </button>
              );
            })}
          </div>
        ) : null}
      </div>

      {viewTab === "enriched" && signalsTotalCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e5e7eb] bg-white px-4 py-3">
          <p className="text-sm text-gray-700">
            {authorKindTab === "company"
              ? "Company profiles enriched for event intelligence — not added as leads."
              : `${signalsTotalCount} enriched contact${
                  signalsTotalCount !== 1 ? "s" : ""
                } ready for review`}
          </p>
          {authorKindTab === "person" ? (
            <Button size="sm" onClick={bulkApproveEnriched} disabled={bulkApproving || selectedIds.size === 0}>
              Approve selected ({selectedIds.size})
            </Button>
          ) : null}
        </div>
      )}

      {viewTab === "signals" && pendingCount > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[#e5e7eb] bg-white px-4 py-3">
          <p className="text-sm text-gray-700">
            {pendingCount} signal{pendingCount !== 1 ? "s" : ""} awaiting enrichment
          </p>
          <div className="flex flex-wrap gap-2">
            {selectedIds.size > 0 && (
              <Button size="sm" variant="outline" onClick={openEnrichSelected}>
                Enrich selected ({selectedIds.size})
              </Button>
            )}
            {selectableOnPage.length > 1 && (
              <Button size="sm" onClick={openEnrichPage}>
                Enrich page ({selectableOnPage.length})
              </Button>
            )}
          </div>
        </div>
      )}

      {eventStatus === "completed" && accuracyReport && (
        <AccuracyReportCard report={accuracyReport} />
      )}

      {/* Filters — when event has signals */}
      {hasAnySignals && viewTab === "signals" && (
        <div className="flex flex-wrap items-center gap-2">
          <select
            value={filterStatus}
            onChange={(e) => setFilterStatus(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
          >
            {STATUS_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
          <select
            value={filterSignalType}
            onChange={(e) => setFilterSignalType(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
          >
            {SIGNAL_TYPE_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
          <select
            value={filterIcp}
            onChange={(e) => setFilterIcp(e.target.value)}
            className="rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
          >
            {ICP_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
          <input
            type="number"
            min={0}
            max={100}
            value={minScore}
            onChange={(e) => setMinScore(e.target.value)}
            placeholder="Min score"
            className="w-24 rounded-lg border border-gray-300 px-3 py-1.5 text-sm"
          />
          <span className="text-xs text-gray-500 ml-auto">
            {signalsTotalCount} signal{signalsTotalCount !== 1 ? "s" : ""}
            {signalsTotalPages > 1
              ? ` · page ${signalsPage} of ${signalsTotalPages}`
              : ""}
          </span>
        </div>
      )}

      {hasAnySignals && viewTab === "enriched" && (
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-gray-500 ml-auto">
            {signalsTotalCount} enriched signal{signalsTotalCount !== 1 ? "s" : ""}
            {signalsTotalPages > 1
              ? ` · page ${signalsPage} of ${signalsTotalPages}`
              : ""}
          </span>
        </div>
      )}

      {/* Results or empty */}
      {viewTab === "intelligence" ? (
        <IntelligencePanel
          entities={intelligenceEntities}
          loading={intelligenceLoading}
          enrichingId={enrichingEntityId}
          onEnrich={enrichIntelligenceEntity}
          onImport={importDirectoryIntelligence}
          importing={importingIntelligence}
        />
      ) : !hasAnySignals && viewTab === "signals" ? (
        <EmptyState
          config={config}
          totalCount={totalFound}
          eventName={eventName}
          suggestedHashtags={suggestedHashtags}
          onConfigure={openConfigure}
          onQuickStart={quickStartWithHashtags}
          onRunScrape={runScrape}
          scraping={scrapeInProgress}
          starting={starting}
        />
      ) : viewTab === "signals" ? (
        <SignalsTable
          signals={signals}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onToggleSelectAll={toggleSelectAll}
          allSelected={allSelected}
          enrichingId={enrichingId}
          onEnrich={openEnrichOne}
          onDismiss={dismissSignal}
          pagination={paginationProps}
          emptyMessage={
            signals.length === 0 ? filterEmptyMessage : undefined
          }
        />
      ) : enrichedCount === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 py-12 text-center text-sm text-gray-600">
          {enrichmentQueue ? (
            <div className="flex flex-col items-center gap-2">
              <RefreshCw className="h-5 w-5 animate-spin text-gray-400" aria-hidden />
              <p>
                Enriching {enrichmentQueue.count} contact
                {enrichmentQueue.count !== 1 ? "s" : ""}…
              </p>
              <p className="text-xs text-gray-500">
                Contacts will appear here for review shortly.
              </p>
            </div>
          ) : (
            "No enriched signals yet. Enrich contacts from the Signals tab to review them here."
          )}
        </div>
      ) : (
        <EnrichedReviewTable
          signals={signals}
          workspaceId={workspaceId}
          selectedIds={selectedIds}
          onToggleSelect={toggleSelect}
          onToggleSelectAll={toggleSelectAll}
          allSelected={allSelected}
          convertingId={convertingId}
          onApprove={convertSignalToLead}
          onDismiss={dismissSignal}
          pagination={paginationProps}
          emptyMessage={
            signals.length === 0 ? filterEmptyMessage : undefined
          }
        />
      )}

      {/* Calibration — collapsed */}
      {weightSuggestions && Object.keys(weightSuggestions).length > 0 && (
        <div className="rounded-lg border border-gray-200 bg-white">
          <button
            type="button"
            className="flex w-full items-center justify-between px-4 py-3 text-sm font-medium"
            onClick={() => setCalibrationOpen(!calibrationOpen)}
          >
            Scoring calibration suggestions
            {calibrationOpen ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
          </button>
          {calibrationOpen && (
            <div className="border-t px-4 py-3 space-y-2">
              {Object.entries(weightSuggestions).map(([type, data]) => (
                <label key={type} className="flex items-center gap-2 text-sm">
                  <input
                    type="checkbox"
                    checked={selectedWeightTypes.has(type)}
                    onChange={(e) => {
                      setSelectedWeightTypes((prev) => {
                        const next = new Set(prev);
                        if (e.target.checked) next.add(type);
                        else next.delete(type);
                        return next;
                      });
                    }}
                  />
                  {SIGNAL_TYPE_LABELS[type] || type}: {data.current} → {data.suggested}
                </label>
              ))}
              <Button
                size="sm"
                disabled={applyingWeights || selectedWeightTypes.size === 0}
                onClick={async () => {
                  const overrides = {};
                  selectedWeightTypes.forEach((type) => {
                    overrides[type] = weightSuggestions[type]?.suggested;
                  });
                  setApplyingWeights(true);
                  try {
                    await apiClient.post(
                      `${workspaceSignalsPath}/apply-weight-overrides/`,
                      overrides,
                    );
                    toast.success("Weights updated");
                  } catch {
                    toast.error("Failed to apply");
                  } finally {
                    setApplyingWeights(false);
                  }
                }}
              >
                Apply selected
              </Button>
            </div>
          )}
        </div>
      )}

      <ConfigSheet
        open={configSheetOpen}
        onOpenChange={setConfigSheetOpen}
        configForm={configForm}
        setConfigForm={setConfigForm}
        saving={saving}
        onSave={saveConfig}
        onSaveEnable={saveConfig}
      />

      <EnrichDialog
        open={enrichDialogOpen}
        onOpenChange={setEnrichDialogOpen}
        count={enrichTarget.count}
        singleName={
          enrichTarget.mode === "single" && enrichTarget.signal
            ? displayName(enrichTarget.signal)
            : null
        }
        creditsAvailable={creditsAvailable}
        onConfirm={confirmEnrich}
        confirming={enrichConfirming}
      />
    </div>
  );
}
