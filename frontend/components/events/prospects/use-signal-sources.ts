import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import toast from "react-hot-toast";
import apiClient from "@/lib/apiClient";
import { DEFAULT_SCRAPE_FREQUENCY_HOURS } from "@/components/events/pre-event-signals/constants";
import {
  describeLastScrape,
  describeScrapeFailure,
  isConfigured,
  suggestHashtagsFromEventName,
} from "@/components/events/pre-event-signals/utils";

export type SignalConfigForm = {
  hashtags: string[];
  twitter_search_terms: string[];
  speaker_handles: string[];
  linkedin_event_url: string;
  scrape_frequency_hours: number;
  is_active: boolean;
  auto_dismiss_below_icp: string;
};

const EMPTY_FORM: SignalConfigForm = {
  hashtags: [],
  twitter_search_terms: [],
  speaker_handles: [],
  linkedin_event_url: "",
  scrape_frequency_hours: DEFAULT_SCRAPE_FREQUENCY_HOURS,
  is_active: false,
  auto_dismiss_below_icp: "",
};

const unwrap = (res: any) => res?.data ?? res;

/** One toast slot per scan: the result replaces "Scan started" instead of stacking. */
const SCAN_TOAST_ID = "signal-scan-status";

/**
 * Where an event's prospects come from: social listening (hashtag scans),
 * the event directory import, and the scoring feedback that tunes both.
 * `onChanged` runs whenever new prospects may have landed.
 */
export function useSignalSources({
  workspaceId,
  eventId,
  eventName,
  eventStatus,
  onChanged,
}: {
  workspaceId: string;
  eventId: string;
  eventName?: string;
  eventStatus?: string;
  onChanged: () => unknown;
}) {
  const basePath = `/v1/${workspaceId}/events/${eventId}`;
  const workspaceSignalsPath = `/v1/${workspaceId}/signals`;

  const [config, setConfig] = useState<any>(null);
  const [configForm, setConfigForm] = useState<SignalConfigForm>(EMPTY_FORM);
  const [sheetOpen, setSheetOpen] = useState(false);
  const [saving, setSaving] = useState(false);
  const [scraping, setScraping] = useState(false);
  const [scrapePending, setScrapePending] = useState(false);
  const [importing, setImporting] = useState(false);
  const [accuracyReport, setAccuracyReport] = useState<any>(null);
  const [weightSuggestions, setWeightSuggestions] = useState<Record<string, any> | null>(null);
  const [applyingWeights, setApplyingWeights] = useState(false);
  const scrapeBaselineRef = useRef<string | null>(null);
  const onChangedRef = useRef(onChanged);
  onChangedRef.current = onChanged;

  const suggestedHashtags = useMemo(() => suggestHashtagsFromEventName(eventName), [eventName]);

  const applyConfig = useCallback(
    (data: any) => {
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
    },
    [suggestedHashtags],
  );

  const fetchConfig = useCallback(async () => {
    applyConfig(unwrap(await apiClient.get(`${basePath}/signal-config/`)));
  }, [applyConfig, basePath]);

  useEffect(() => {
    if (!workspaceId || !eventId) return;
    fetchConfig().catch(() => {});
    apiClient
      .get(`${workspaceSignalsPath}/weight-suggestions/`)
      .then((res: any) => setWeightSuggestions(res?.data?.suggestions ?? res?.suggestions ?? null))
      .catch(() => setWeightSuggestions(null));
  }, [workspaceId, eventId, fetchConfig, workspaceSignalsPath]);

  useEffect(() => {
    if (eventStatus !== "completed" || !workspaceId || !eventId) {
      setAccuracyReport(null);
      return;
    }
    apiClient
      .get(`${basePath}/signals/accuracy-report/`)
      .then((res: any) => setAccuracyReport(unwrap(res)))
      .catch(() => setAccuracyReport(null));
  }, [eventStatus, workspaceId, eventId, basePath]);

  const buildPayload = (overrides: Partial<Record<string, unknown>> = {}) => ({
    hashtags: configForm.hashtags,
    twitter_search_terms: config?.twitter_search_terms ?? configForm.twitter_search_terms ?? [],
    speaker_handles: config?.speaker_handles ?? configForm.speaker_handles ?? [],
    linkedin_event_url: config?.linkedin_event_url ?? configForm.linkedin_event_url ?? "",
    scrape_frequency_hours: configForm.scrape_frequency_hours,
    is_active: configForm.is_active,
    auto_dismiss_below_icp:
      configForm.auto_dismiss_below_icp === "" ? null : Number(configForm.auto_dismiss_below_icp),
    ...overrides,
  });

  /** "Save (manual only)" turns the schedule off; "Save & schedule" turns it on. */
  const saveConfig = async (enableSchedule = false) => {
    const isActive = Boolean(enableSchedule);
    try {
      setSaving(true);
      await apiClient.post(`${basePath}/signal-config/`, buildPayload({ is_active: isActive }));
      toast.success(
        isActive
          ? "Scheduled monitoring saved"
          : "Sources saved. Scans run only when you start them.",
      );
      await fetchConfig();
      if (isActive) setSheetOpen(false);
    } catch {
      toast.error("Failed to save sources");
    } finally {
      setSaving(false);
    }
  };

  const setScheduled = async (enabled: boolean) => {
    try {
      setSaving(true);
      await apiClient.post(`${basePath}/signal-config/`, buildPayload({ is_active: enabled }));
      toast.success(enabled ? "Scheduled monitoring on" : "Scheduled monitoring off");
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
    setSheetOpen(true);
  };

  /** Save suggested hashtags first when nothing is configured yet, without turning on the schedule. */
  const ensureConfigured = async () => {
    if (isConfigured(config)) return { ok: true, hashtags: null as string[] | null };
    const hashtags = suggestedHashtags.length ? suggestedHashtags : configForm.hashtags;
    if (!hashtags?.length) return { ok: false, hashtags: null };
    await apiClient.post(
      `${basePath}/signal-config/`,
      buildPayload({
        hashtags,
        scrape_frequency_hours: config?.scrape_frequency_hours ?? DEFAULT_SCRAPE_FREQUENCY_HOURS,
        is_active: false,
      }),
    );
    await fetchConfig();
    return { ok: true, hashtags };
  };

  /** Kick off a scrape and report its result; the config must already be saved. */
  const startScrape = async (baseline: string | null) => {
    scrapeBaselineRef.current = baseline;
    const data = unwrap(await apiClient.post(`${basePath}/signals/run-scrape/`));
    if (data?.status === "completed") {
      const failure = describeScrapeFailure(data);
      const processed = data.processed ?? 0;
      if (failure) toast.error(failure, { id: SCAN_TOAST_ID });
      else
        toast.success(
          processed > 0
            ? `Scan complete: ${processed} post${processed === 1 ? "" : "s"} checked`
            : "Scan complete: no new posts",
          { id: SCAN_TOAST_ID },
        );
      await Promise.all([fetchConfig(), onChangedRef.current()]);
    } else {
      setScrapePending(true);
      toast.success("Scan started. New prospects will appear shortly.", { id: SCAN_TOAST_ID });
    }
  };

  const runScan = async () => {
    try {
      setScraping(true);
      const ensured = await ensureConfigured();
      if (!ensured.ok) {
        toast.error("Add hashtags to monitor first");
        openConfigure();
        return;
      }
      if (ensured.hashtags) {
        toast.success(`Scanning ${ensured.hashtags.slice(0, 3).join(", ")}`);
      }
      await startScrape(config?.last_scraped_at ?? null);
    } catch {
      toast.error("Failed to start scan");
    } finally {
      setScraping(false);
    }
  };

  /** First-run setup: save the hashtags as edited, optionally schedule, then scan right away. */
  const startWatching = async (schedule: boolean) => {
    const hashtags = configForm.hashtags.map((h) => h.trim()).filter(Boolean);
    if (!hashtags.length) {
      toast.error("Add at least one hashtag to watch");
      return false;
    }
    try {
      setScraping(true);
      await apiClient.post(
        `${basePath}/signal-config/`,
        buildPayload({ hashtags, is_active: schedule }),
      );
      await fetchConfig();
      await startScrape(config?.last_scraped_at ?? null);
      return true;
    } catch {
      toast.error("Could not start watching. Check the hashtags and try again.");
      return false;
    } finally {
      setScraping(false);
    }
  };

  // Background scans: watch last_scraped_at until it moves past the baseline.
  useEffect(() => {
    if (!scrapePending) return undefined;
    let stopped = false;
    const check = async () => {
      const data = unwrap(await apiClient.get(`${basePath}/signal-config/`));
      const scrapedAt = data?.last_scraped_at ?? null;
      if (stopped || !scrapedAt || scrapedAt === scrapeBaselineRef.current) return;
      stopped = true;
      applyConfig(data);
      setScrapePending(false);
      await onChangedRef.current();
      const failure = describeScrapeFailure(data?.last_scrape_result);
      const processed = data?.last_scrape_result?.processed ?? 0;
      // Same id as the "Scan started" toast, so the result replaces it.
      if (failure) toast.error(failure, { id: SCAN_TOAST_ID });
      else
        toast.success(
          processed > 0
            ? `Scan complete: ${processed} post${processed === 1 ? "" : "s"} checked`
            : "Scan complete: no new posts",
          { id: SCAN_TOAST_ID },
        );
    };
    const poll = setInterval(() => check().catch(() => {}), 4000);
    check().catch(() => {});
    const timeout = setTimeout(() => {
      setScrapePending(false);
      toast.error("The scan is taking longer than expected. Refresh in a minute.", { id: SCAN_TOAST_ID });
    }, 600_000);
    return () => {
      stopped = true;
      clearInterval(poll);
      clearTimeout(timeout);
    };
  }, [scrapePending, basePath, applyConfig]);

  const importDirectory = async () => {
    setImporting(true);
    try {
      const result: any = await apiClient.importEventIntelligenceFromDirectory(
        workspaceId,
        eventId,
        { seed_signal_handles: true },
      );
      toast.success(
        `Imported ${result?.entity_count || 0} speakers, exhibitors & sponsors` +
          (result?.handles_added ? ` · ${result.handles_added} speaker handle(s) now monitored` : ""),
      );
      await Promise.all([fetchConfig(), onChangedRef.current()]);
    } catch (err: any) {
      toast.error(err?.message || "Nothing to import yet. Publish the event from Site scrapes first.");
    } finally {
      setImporting(false);
    }
  };

  const applyWeights = async (types: string[]) => {
    if (!weightSuggestions || !types.length) return;
    const overrides: Record<string, unknown> = {};
    types.forEach((type) => {
      overrides[type] = weightSuggestions[type]?.suggested;
    });
    setApplyingWeights(true);
    try {
      await apiClient.post(`${workspaceSignalsPath}/apply-weight-overrides/`, overrides);
      toast.success("Scoring weights updated");
    } catch {
      toast.error("Failed to apply weights");
    } finally {
      setApplyingWeights(false);
    }
  };

  const configured = isConfigured(config);
  return {
    config,
    configured,
    configForm,
    setConfigForm,
    sheetOpen,
    setSheetOpen,
    openConfigure,
    saving,
    saveConfig,
    setScheduled,
    runScan,
    startWatching,
    scanning: scraping || scrapePending,
    lastScanSummary: describeLastScrape(config),
    /** When the last scan ran and how many posts it checked, for Prospecting's own wording. */
    lastScan: config?.last_scraped_at
      ? {
          at: config.last_scraped_at as string,
          posts: (config.last_scrape_result?.processed ?? null) as number | null,
        }
      : null,
    suggestedHashtags,
    importDirectory,
    importing,
    accuracyReport,
    weightSuggestions,
    applyWeights,
    applyingWeights,
  };
}

export type SignalSources = ReturnType<typeof useSignalSources>;
