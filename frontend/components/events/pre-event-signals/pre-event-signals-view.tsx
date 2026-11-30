// @ts-nocheck
import { useState, useEffect, useMemo, useCallback, useRef } from "react";
import {
  CalendarClock,
  ChevronDown,
  ChevronUp,
  Coins,
  Download,
  Hourglass,
  Play,
  Radio,
  RefreshCw,
  Settings,
  Sparkles,
  UserCheck,
  Zap,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { SectionLoader } from "@/components/ui/loader";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import toast from "react-hot-toast";
import { cn } from "@/lib/utils";
import { EventMetricGrid, EventMetricTile } from "@/components/events/event-tab-ui";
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
import { displayName, describeLastScrape, describeScrapeFailure, isConfigured, suggestHashtagsFromEventName } from "./utils";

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

function showScrapeResult(failure: string | null, processed: number) {
  if (failure) {
    toast.error(failure, { id: SCRAPE_TOAST_ID });
  } else if (processed > 0) {
    toast.success(
      `Scrape complete — ${processed} signal${processed === 1 ? "" : "s"} found`,
      { id: SCRAPE_TOAST_ID },
    );
  } else {
    toast.success("Scrape complete — no new signals", { id: SCRAPE_TOAST_ID });
  }
}

const SAMPLE_SIGNALS = [
  {
    id: "sample-1",
    author_kind: "person",
    social_name: "Sarah Chen",
    social_handle: "@sarahchen_ops",
    social_headline: "VP Operations · Acme Foods",
    platform: "twitter",
    signal_type: "hashtag_post",
    icp_score: 96,
    icp_match_status: "strong",
    signal_score: 96,
    post_content:
      "Excited to be heading to PACK EXPO in Chicago next week! Looking forward to exploring automated packaging lines and connecting with peers. Let me know if you’ll be there! 📦 #PACKEXPO",
    scraped_at: new Date(Date.now() - 3600000 * 24 * 2).toISOString(),
    signal_date: new Date(Date.now() - 3600000 * 24 * 2).toISOString(),
    social_profile_url: "https://x.com",
    avatar_url: "",
    enrichment_status: null,
    review_status: "pending",
  },
  {
    id: "sample-2",
    author_kind: "person",
    social_name: "James Rivera",
    social_handle: "@jrivera_pkg",
    social_headline: "Director of Packaging · Northstar Foods",
    platform: "linkedin",
    signal_type: "speaker_post",
    icp_score: 93,
    icp_match_status: "strong",
    signal_score: 93,
    post_content:
      "Honored to present on sustainable packaging trends at PACK EXPO on Wednesday at 2pm in Hall C. Stop by booth #1420 to say hello to our team!",
    scraped_at: new Date(Date.now() - 3600000 * 24 * 4).toISOString(),
    signal_date: new Date(Date.now() - 3600000 * 24 * 4).toISOString(),
    social_profile_url: "https://linkedin.com",
    avatar_url: "",
    enrichment_status: null,
    review_status: "pending",
  },
  {
    id: "sample-3",
    author_kind: "person",
    social_name: "Daniel Brooks",
    social_handle: "@dbrooks_mfg",
    social_headline: "VP Manufacturing · Arbor Nutrition",
    platform: "twitter",
    signal_type: "event_page_rsvp",
    icp_score: 88,
    icp_match_status: "strong",
    signal_score: 88,
    post_content:
      "Registered for PACK EXPO International 2026! Can’t wait to check out the robotics showcase and connect with fellow manufacturing leaders.",
    scraped_at: new Date(Date.now() - 3600000 * 24 * 5).toISOString(),
    signal_date: new Date(Date.now() - 3600000 * 24 * 5).toISOString(),
    social_profile_url: "https://x.com",
    avatar_url: "",
    enrichment_status: null,
    review_status: "pending",
  },
  {
    id: "sample-4",
    author_kind: "person",
    social_name: "Olivia Park",
    social_handle: "@olivia_meridian",
    social_headline: "Head of Packaging · Meridian Foods",
    platform: "linkedin",
    signal_type: "hashtag_post",
    icp_score: 86,
    icp_match_status: "partial",
    signal_score: 86,
    post_content:
      "Planning our team itinerary for PACK EXPO. Any breakthrough packaging automation demos we shouldn't miss this year?",
    scraped_at: new Date(Date.now() - 3600000 * 24 * 6).toISOString(),
    signal_date: new Date(Date.now() - 3600000 * 24 * 6).toISOString(),
    social_profile_url: "https://linkedin.com",
    avatar_url: "",
    enrichment_status: null,
    review_status: "pending",
  },
];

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
  const [isSampleMode, setIsSampleMode] = useState(false);
  const [sampleSignals, setSampleSignals] = useState(SAMPLE_SIGNALS);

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
    const failure = describeScrapeFailure(result);
    showScrapeResult(failure, processed);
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
      showScrapeResult(describeScrapeFailure(data), data.processed ?? 0);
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

  const effectiveSignals = isSampleMode ? sampleSignals : signals;
  const effectiveTotalCount = isSampleMode ? sampleSignals.length : signalsTotalCount;
  const effectivePendingCount = isSampleMode ? sampleSignals.length : pendingCount;
  const effectiveTotalFound = isSampleMode ? sampleSignals.length : totalFound;
  const effectiveHasAnySignals = isSampleMode ? true : totalFound > 0;

  const signalsTotalPages = Math.max(
    1,
    Math.ceil(effectiveTotalCount / signalsPageSize),
  );
  const signalsPageStart = effectiveTotalCount
    ? (signalsPage - 1) * signalsPageSize + 1
    : 0;
  const signalsRangeEnd = Math.min(
    signalsPage * signalsPageSize,
    effectiveTotalCount,
  );
  const hasAnySignals = effectiveHasAnySignals;
  const intelligenceCount = intelligenceEntities.length;
  const filterEmptyMessage = "No matches found for the applied filters.";

  const selectableOnPage = effectiveSignals.filter((signal) => !signal.enrichment_status);

  const paginationProps = {
    currentPage: signalsPage,
    totalPages: signalsTotalPages,
    totalCount: effectiveTotalCount,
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
    <div className="mx-auto w-full max-w-7xl space-y-5">
      {/* Header: title + status on the left, actions on the right */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-gray-900">Pre-event signals</h2>
            <span
              className={cn(
                "inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-medium",
                config?.is_active
                  ? "border-emerald-200 bg-emerald-50 text-emerald-800"
                  : isConfigured(config)
                    ? "border-amber-200 bg-amber-50 text-amber-800"
                    : "border-gray-200 bg-gray-50 text-gray-600",
              )}
            >
              <span
                className={cn(
                  "h-1.5 w-1.5 rounded-full",
                  config?.is_active
                    ? "bg-emerald-500 animate-pulse"
                    : isConfigured(config)
                      ? "bg-amber-500"
                      : "bg-gray-400",
                )}
              />
              {statusLabel}
            </span>
          </div>
          {scrapeInProgress ? (
            <p className="mt-1 flex items-center gap-1.5 text-xs text-blue-700">
              <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              Scraping for signals… this can take a few minutes.
            </p>
          ) : lastScrapeSummary ? (
            <p className="mt-1 text-xs text-gray-500">{lastScrapeSummary}</p>
          ) : null}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            variant="outline"
            size="icon"
            className="h-9 w-9"
            onClick={loadAll}
            aria-label="Refresh"
            title="Refresh"
          >
            <RefreshCw className="h-4 w-4" />
          </Button>
          <Button
            variant="outline"
            className="h-9 gap-1.5"
            onClick={importDirectoryIntelligence}
            disabled={importingIntelligence}
          >
            <Download className={cn("h-4 w-4", importingIntelligence && "animate-pulse")} />
            {importingIntelligence ? "Importing…" : "Import intelligence"}
          </Button>
          {isConfigured(config) ? (
            <Button
              variant="outline"
              className="h-9 gap-1.5"
              onClick={() => setScheduledMonitoring(!config?.is_active)}
              disabled={saving}
            >
              <CalendarClock className="h-4 w-4" />
              {config?.is_active ? "Stop schedule" : "Enable schedule"}
            </Button>
          ) : null}
          <Button
            variant="outline"
            className="h-9 gap-1.5"
            onClick={runScrape}
            disabled={scrapeInProgress}
          >
            <Play className="h-4 w-4" />
            {scrapeInProgress ? "Running…" : "Run once"}
          </Button>
          <Button className="h-9 gap-1.5" onClick={openConfigure}>
            <Settings className="h-4 w-4" />
            Configure
          </Button>
        </div>
      </div>

      <EventMetricGrid columns={5}>
        <EventMetricTile
          label="Signals found"
          value={effectiveTotalFound}
          icon={Radio}
          sublabel="Public posts & mentions"
        />
        <EventMetricTile
          label="Awaiting enrich"
          value={effectivePendingCount}
          icon={Hourglass}
          sublabel="Pending profile lookup"
        />
        <EventMetricTile
          label="Enriched review"
          value={isSampleMode ? 0 : enrichedCount}
          icon={UserCheck}
          sublabel="Ready for lead conversion"
        />
        <EventMetricTile
          label="Approved leads"
          value={summary?.approved_count ?? 0}
          icon={Sparkles}
          sublabel="Syncs to workspace CRM"
        />
        <EventMetricTile
          label="Credits"
          value={creditsAvailable}
          icon={Coins}
          sublabel="For verified email & phone"
        />
      </EventMetricGrid>

      <div className="flex flex-wrap items-end justify-between gap-3 border-b border-gray-200">
        <div className="-mb-px flex gap-1" role="tablist">
          {[
            { id: "signals", label: "Signals", count: pendingCount },
            { id: "enriched", label: "Enriched", count: enrichedCount },
            { id: "intelligence", label: "Intelligence", count: intelligenceCount },
          ].map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={viewTab === tab.id}
              onClick={() => {
                setSignalsPage(1);
                setViewTab(tab.id);
              }}
              className={cn(
                "flex items-center gap-2 border-b-2 px-3 pb-2.5 pt-1 text-sm font-medium transition-colors",
                viewTab === tab.id
                  ? "border-primary text-gray-900"
                  : "border-transparent text-gray-500 hover:text-gray-800",
              )}
            >
              {tab.label}
              {tab.count > 0 ? (
                <span
                  className={cn(
                    "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                    viewTab === tab.id ? "bg-primary/10 text-primary" : "bg-gray-100 text-gray-600",
                  )}
                >
                  {tab.count}
                </span>
              ) : null}
            </button>
          ))}
        </div>
        <div className="flex items-center gap-3 pb-2">
          {hasAnySignals && viewTab !== "intelligence" ? (
            <span className="text-xs tabular-nums text-gray-500">
              {signalsTotalCount} {viewTab === "enriched" ? "enriched " : ""}signal
              {signalsTotalCount !== 1 ? "s" : ""}
              {signalsTotalPages > 1 ? ` · page ${signalsPage} of ${signalsTotalPages}` : ""}
            </span>
          ) : null}
          {viewTab === "enriched" ? (
            <div className="inline-flex rounded-lg border border-gray-200 bg-gray-50 p-0.5">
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
                      "flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium transition-colors",
                      authorKindTab === tab.value
                        ? "bg-white text-gray-900 shadow-sm"
                        : "text-gray-500 hover:text-gray-800",
                    )}
                  >
                    {tab.label}
                    {count > 0 ? (
                      <span className="tabular-nums text-gray-400">{count}</span>
                    ) : null}
                  </button>
                );
              })}
            </div>
          ) : null}
        </div>
      </div>

      {viewTab === "enriched" && signalsTotalCount > 0 && (
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-3 rounded-lg bg-gray-50 px-4 py-2">
          <p className="text-sm text-gray-600">
            {authorKindTab === "company"
              ? "Company profiles enriched for event intelligence — not added as leads."
              : `${signalsTotalCount} enriched contact${
                  signalsTotalCount !== 1 ? "s" : ""
                } ready for review`}
          </p>
          {authorKindTab === "person" ? (
            <Button className="h-8" onClick={bulkApproveEnriched} disabled={bulkApproving || selectedIds.size === 0}>
              Approve selected ({selectedIds.size})
            </Button>
          ) : null}
        </div>
      )}

      {viewTab === "signals" && pendingCount > 0 && (
        <div className="flex min-h-11 flex-wrap items-center justify-between gap-3 rounded-lg bg-gray-50 px-4 py-2">
          <p className="text-sm text-gray-600">
            {pendingCount} signal{pendingCount !== 1 ? "s" : ""} awaiting enrichment
          </p>
          <div className="flex flex-wrap gap-2">
            {selectedIds.size > 0 && (
              <Button variant="outline" className="h-8" onClick={openEnrichSelected}>
                Enrich selected ({selectedIds.size})
              </Button>
            )}
            {selectableOnPage.length > 1 && (
              <Button className="h-8" onClick={openEnrichPage}>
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
            className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 shadow-2xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            {STATUS_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
          <select
            value={filterSignalType}
            onChange={(e) => setFilterSignalType(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 shadow-2xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          >
            {SIGNAL_TYPE_FILTERS.map((f) => (
              <option key={f.value} value={f.value}>{f.label}</option>
            ))}
          </select>
          <select
            value={filterIcp}
            onChange={(e) => setFilterIcp(e.target.value)}
            className="h-9 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 shadow-2xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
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
            className="h-9 w-28 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-700 shadow-2xs focus:border-primary focus:outline-none focus:ring-2 focus:ring-primary/20"
          />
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
          totalCount={effectiveTotalFound}
          eventName={eventName}
          suggestedHashtags={suggestedHashtags}
          onConfigure={openConfigure}
          onQuickStart={quickStartWithHashtags}
          onRunScrape={runScrape}
          scraping={scrapeInProgress}
          starting={starting}
          onToggleSampleData={() => setIsSampleMode((prev) => !prev)}
          isSampleData={isSampleMode}
        />
      ) : viewTab === "signals" ? (
        <div className="space-y-3">
          {isSampleMode && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-primary/30 bg-primary/5 p-3.5 text-xs text-gray-800 shadow-2xs">
              <div className="flex items-center gap-2">
                <Sparkles className="h-4 w-4 shrink-0 text-primary" />
                <span>
                  <strong>Interactive Preview Mode:</strong> Exploring sample pre-event signals for {eventName || "the event"}. Test filters, scores, and enrich preview.
                </span>
              </div>
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  variant="ghost"
                  className="h-7 text-xs text-gray-600 hover:text-gray-900"
                  onClick={() => setIsSampleMode(false)}
                >
                  Exit preview
                </Button>
                <Button size="sm" className="h-7 text-xs gap-1.5" onClick={runScrape}>
                  <Play className="h-3 w-3" /> Start live scan
                </Button>
              </div>
            </div>
          )}
          <SignalsTable
            signals={effectiveSignals}
            selectedIds={selectedIds}
            onToggleSelect={toggleSelect}
            onToggleSelectAll={toggleSelectAll}
            allSelected={allSelected}
            enrichingId={enrichingId}
            onEnrich={
              isSampleMode
                ? (s) => toast.success(`Enriched contact for ${s.social_name} · 2 credits`)
                : openEnrichOne
            }
            onDismiss={
              isSampleMode
                ? (id) => setSampleSignals((prev) => prev.filter((s) => s.id !== id))
                : dismissSignal
            }
            pagination={paginationProps}
            emptyMessage={
              effectiveSignals.length === 0 ? filterEmptyMessage : undefined
            }
          />
        </div>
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
