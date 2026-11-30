import { formatRelativeTime } from "@/components/events/pre-event-signals/utils";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import useSWR from "swr";
import toast from "react-hot-toast";
import {
  Download,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  MapPin,
  MoreHorizontal,
  Radio,
  RefreshCw,
  Target,
  UserPlus,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetDescription, SheetHeader, SheetTitle } from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { IcpProfileSelect, useIcpProfiles } from "@/components/events/icp-profile-select";
import { useCompetitors } from "@/components/settings/icp/competitors-manager";
import apiClient from "@/lib/apiClient";
import { updateEvent } from "@/lib/eventsService";
import { copyTextToClipboard } from "@/lib/copyToClipboard";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import { isIcpProfilesUiEnabled } from "@/lib/icpProfilesFeature";
import {
  buildCompanies,
  contactFromEntity,
  contactFromSignal,
  contactFromSuggestion,
  dedupeContacts,
  draftOutreachEmail,
  sortContacts,
  type ProspectCompany,
  type ProspectContact,
} from "@/lib/eventProspects";
import { ProspectSources, ScoringInsights, SignalConfigSheet } from "./prospect-sources";
import { useSignalSources } from "./use-signal-sources";
import { ProspectInsights, type PeoplePreset } from "./prospect-insights";
import { EMPTY_PEOPLE_FILTERS, ProspectPeople, filterPeople, type PeopleFilters } from "./prospect-people";
import { ProspectCompanies } from "./prospect-companies";
import { ProspectPersonSheet } from "./prospect-person-sheet";
import { ProspectFirstRun } from "./prospect-first-run";

type View = "insights" | "companies" | "people";
type Modal = "unlock" | "leads" | "email" | null;

const SIGNALS_FETCH_SIZE = 100;
/** Safety cap on signal pages loaded for the Prospects tab (100 per page). */
const SIGNALS_MAX_PAGES = 30;
const CREDITS_PER_UNLOCK = 2;

const RELAXED_FILTER_LABELS: Record<string, string> = {
  currently_using_any_of_technology_uids: "technologies",
  organization_industries: "industries",
  revenue_range: "revenue",
  organization_num_employees_ranges: "company size",
};

const norm = (v: string) => v.toLowerCase().replace(/[^a-z0-9]/g, "");

function daysUntil(iso?: string | null): number | null {
  if (!iso) return null;
  const t = Date.parse(iso);
  if (Number.isNaN(t)) return null;
  const start = new Date(t);
  const today = new Date();
  const a = Date.UTC(start.getFullYear(), start.getMonth(), start.getDate());
  const b = Date.UTC(today.getFullYear(), today.getMonth(), today.getDate());
  return Math.round((a - b) / 86_400_000);
}

export default function EventProspects({
  event,
  workspaceId,
  canEdit,
  onEventUpdated,
}: {
  event: any;
  workspaceId: string;
  canEdit: boolean;
  onEventUpdated?: () => void;
}) {
  const base = `/v1/${workspaceId}/events/${event.id}`;

  // Filters and sorting happen here across signals, listings and suggestions,
  // so load every page instead of just the first 100 signals.
  const signalsSWR = useSWR(["prospects-signals", event.id], async () => {
    const results: any[] = [];
    let total = 0;
    for (let page = 1; page <= SIGNALS_MAX_PAGES; page++) {
      const d: any = await apiClient.get(`${base}/signals/`, {
        params: { page_size: SIGNALS_FETCH_SIZE, sort: "score", page },
      });
      const rows = d?.results ?? (Array.isArray(d) ? d : []);
      results.push(...rows);
      total = d?.count ?? results.length;
      if (!d?.next || rows.length === 0) break;
    }
    return { results, count: total, truncated: results.length < total };
  });
  const summarySWR = useSWR(["prospects-signal-summary", event.id], () =>
    apiClient.get(`${base}/signals/summary/`),
  );
  const entitiesSWR = useSWR(["prospects-intelligence", event.id], () =>
    apiClient.get(`${base}/intelligence/`),
  );
  const suggestionsSWR = useSWR(["prospects-suggestions", event.id], () =>
    apiClient.get(`${base}/prospect-suggestions/`),
  );
  const { data: profiles = [] } = useIcpProfiles(workspaceId);
  const { data: competitors = [] } = useCompetitors(workspaceId);

  const [view, setView] = useState<View>("insights");
  const [peopleFilters, setPeopleFilters] = useState<PeopleFilters>(EMPTY_PEOPLE_FILTERS);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [detailKey, setDetailKey] = useState<string | null>(null);
  const [modal, setModal] = useState<Modal>(null);
  const [unlockKeys, setUnlockKeys] = useState<string[]>([]);
  const [emailKeys, setEmailKeys] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [pendingKeys, setPendingKeys] = useState<Set<string>>(new Set());
  const [findingNearby, setFindingNearby] = useState(false);
  const [sourcesOpen, setSourcesOpen] = useState(false);
  const [icpDialogOpen, setIcpDialogOpen] = useState(false);
  const [icpChoice, setIcpChoice] = useState<string | null>(event.icp_profile || null);
  const [enrichingCompany, setEnrichingCompany] = useState<string | null>(null);

  const allSignals: any[] = useMemo(() => {
    const d = signalsSWR.data;
    return d?.results ?? (Array.isArray(d) ? d : []);
  }, [signalsSWR.data]);
  const rawSignals = useMemo(() => allSignals.filter((s: any) => s.review_status !== "dismissed"), [allSignals]);

  const rawEntities: any[] = useMemo(
    () => (Array.isArray(entitiesSWR.data) ? entitiesSWR.data : entitiesSWR.data?.results ?? []),
    [entitiesSWR.data],
  );

  const activeProfile = useMemo(
    () => profiles.find((p) => p.id === event.icp_profile) ?? profiles.find((p) => p.is_default) ?? null,
    [profiles, event.icp_profile],
  );

  const rawSuggestions: any[] = useMemo(
    () => (Array.isArray(suggestionsSWR.data) ? suggestionsSWR.data : suggestionsSWR.data?.results ?? []),
    [suggestionsSWR.data],
  );

  const contacts = useMemo(() => {
    const fromSignals = rawSignals.filter((s) => s.author_kind !== "company").map(contactFromSignal);
    const fromEntities = rawEntities
      .filter((e) => e.entity_type === "speaker" || e.entity_type === "attendee")
      .map(contactFromEntity);
    // Suggestions come last so a signal or listing for the same person wins the dedupe.
    const fromSuggestions = rawSuggestions.map(contactFromSuggestion);
    return sortContacts(dedupeContacts([...fromSignals, ...fromEntities, ...fromSuggestions]));
  }, [rawSignals, rawEntities, rawSuggestions]);

  const companies: ProspectCompany[] = useMemo(
    () => buildCompanies(rawEntities, rawSignals, contacts, activeProfile, competitors),
    [rawEntities, rawSignals, contacts, activeProfile, competitors],
  );

  // Every post counts towards buzz, including ones later dismissed as irrelevant people.
  const signalDates = useMemo(
    () => allSignals.map((s: any) => s.signal_date || s.scraped_at).filter(Boolean),
    [allSignals],
  );

  const byKey = useMemo(() => new Map(contacts.map((c) => [c.key, c])), [contacts]);
  const detail = detailKey ? byKey.get(detailKey) ?? null : null;
  const visiblePeople = useMemo(() => filterPeople(contacts, peopleFilters), [contacts, peopleFilters]);
  const selectedContacts = useMemo(
    () => [...selected].map((k) => byKey.get(k)).filter(Boolean) as ProspectContact[],
    [selected, byKey],
  );
  const unlockTargets = unlockKeys.map((k) => byKey.get(k)).filter(Boolean) as ProspectContact[];
  const unlockable = unlockTargets.filter((c) => c.contactStatus === "hidden");
  const convertible = selectedContacts.filter((c) => c.canConvertToLead && c.contactStatus !== "lead");
  const selectedHidden = selectedContacts.filter((c) => c.contactStatus === "hidden");

  const loading = signalsSWR.isLoading || entitiesSWR.isLoading || suggestionsSWR.isLoading;
  const refresh = () =>
    Promise.all([signalsSWR.mutate(), entitiesSWR.mutate(), summarySWR.mutate(), suggestionsSWR.mutate()]);

  const sources = useSignalSources({
    workspaceId,
    eventId: event.id,
    eventName: event.name,
    eventStatus: event.status,
    onChanged: refresh,
  });
  const nearbyCount = contacts.filter((c) => c.source === "nearby").length;
  // The nearby ICP search needs to know where the event is.
  const eventLocationMissing = !String((event as any).city || "").trim() && !String((event as any).country || "").trim();

  // Reveals run in the background; keep refreshing until none are in flight.
  const hasEnriching =
    contacts.some((c) => c.contactStatus === "enriching") ||
    rawEntities.some((e) => ["pending", "in_progress"].includes(e.enrichment_status));
  useEffect(() => {
    if (!hasEnriching) return undefined;
    const poll = setInterval(() => void refresh(), 4000);
    return () => clearInterval(poll);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [hasEnriching]);

  // Drop selections that no longer exist (for example, after hiding people).
  useEffect(() => {
    setSelected((prev) => {
      const next = new Set([...prev].filter((k) => byKey.has(k)));
      return next.size === prev.size ? prev : next;
    });
  }, [byKey]);

  const markPending = (keys: string[], on: boolean) =>
    setPendingKeys((prev) => {
      const next = new Set(prev);
      keys.forEach((k) => (on ? next.add(k) : next.delete(k)));
      return next;
    });

  const toggle = (key: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const toggleRows = (rows: ProspectContact[], on: boolean) =>
    setSelected((prev) => {
      const next = new Set(prev);
      rows.forEach((c) => (on ? next.add(c.key) : next.delete(c.key)));
      return next;
    });

  const showPeople = (preset?: PeoplePreset) => {
    setPeopleFilters({
      ...EMPTY_PEOPLE_FILTERS,
      status: (preset?.status as PeopleFilters["status"]) ?? "all",
      fit: preset?.fit ?? [],
      tier: preset?.tier ?? [],
      company: preset?.company ?? null,
      sort: preset?.sort ?? "relevance",
    });
    setView("people");
  };

  /* ---------- Actions ---------- */

  const openReveal = (targets: ProspectContact[]) => {
    setUnlockKeys(targets.map((c) => c.key));
    setModal("unlock");
  };

  const runUnlock = async () => {
    const targets = unlockable;
    if (!targets.length) return;
    const fromSelection = targets.every((c) => selected.has(c.key));
    setBusy(true);
    try {
      const signalIds = targets.map((c) => c.signalId).filter(Boolean) as string[];
      const entityIds = targets.map((c) => c.entityId).filter(Boolean) as string[];
      const suggestionIds = targets.map((c) => c.suggestionId).filter(Boolean) as string[];
      if (signalIds.length === 1) await apiClient.post(`${base}/signals/${signalIds[0]}/enrich/`);
      else if (signalIds.length > 1) await apiClient.post(`${base}/signals/bulk-enrich/`, { signal_ids: signalIds });
      const results = await Promise.allSettled([
        ...entityIds.map((id) => apiClient.post(`${base}/intelligence/${id}/enrich/`)),
        ...suggestionIds.map((id) => apiClient.post(`${base}/prospect-suggestions/${id}/unlock/`)),
      ]);
      const failed = results.filter((r) => r.status === "rejected").length;
      const started = targets.length - failed;
      if (started) toast.success(`Revealing ${started} email${started === 1 ? "" : "s"}. This takes a few seconds.`);
      if (failed) toast.error(`${failed} could not be revealed. Try again in a moment.`);
      await refresh();
      if (fromSelection) setSelected(new Set());
      setModal(null);
    } catch (err: any) {
      toast.error(err?.message || "Could not reveal these emails");
    } finally {
      setBusy(false);
    }
  };

  const convertOne = (c: ProspectContact) =>
    c.suggestionId
      ? apiClient.post(`${base}/prospect-suggestions/${c.suggestionId}/convert-to-lead/`)
      : apiClient.post(`${base}/signals/${c.signalId}/convert-to-lead/`);

  const addLeads = async (targets: ProspectContact[]) => {
    const list = targets.filter((c) => c.canConvertToLead && c.contactStatus !== "lead");
    if (!list.length) return;
    const keys = list.map((c) => c.key);
    markPending(keys, true);
    try {
      const results = await Promise.allSettled(list.map(convertOne));
      const ok = results.filter((r) => r.status === "fulfilled").length;
      if (ok) toast.success(list.length === 1 && ok === 1 ? `${list[0].name} added to leads` : `${ok} people added to leads`);
      if (ok < list.length) toast.error(`${list.length - ok} could not be added. Try again in a moment.`);
      toggleRows(list, false);
      await refresh();
    } finally {
      markPending(keys, false);
    }
  };

  const runSaveAsLeads = async () => {
    setBusy(true);
    try {
      await addLeads(convertible);
      setModal(null);
    } finally {
      setBusy(false);
    }
  };

  /** Signals and nearby suggestions can be hidden; directory listings cannot. */
  const canHide = (c: ProspectContact) => Boolean(c.signalId || c.suggestionId) && c.contactStatus !== "lead";

  const hideOne = (c: ProspectContact) =>
    c.suggestionId
      ? apiClient.post(`${base}/prospect-suggestions/${c.suggestionId}/dismiss/`)
      : apiClient.patch(`${base}/signals/${c.signalId}/`, { review_status: "dismissed" });

  const hideContacts = async (targets: ProspectContact[]) => {
    const hideable = targets.filter(canHide);
    if (!hideable.length) return;
    const keys = hideable.map((c) => c.key);
    if (detailKey && keys.includes(detailKey)) setDetailKey(null);
    markPending(keys, true);
    try {
      const results = await Promise.allSettled(hideable.map(hideOne));
      const ok = results.filter((r) => r.status === "fulfilled").length;
      toast.success(
        hideable.length === 1 && ok === 1 ? `${hideable[0].name} hidden from this event` : `${ok} people hidden`,
      );
      if (ok < hideable.length) toast.error(`${hideable.length - ok} could not be hidden`);
      await refresh();
    } catch (err: any) {
      toast.error(err?.message || "Could not hide these people");
    } finally {
      markPending(keys, false);
    }
  };

  const enrichCompany = async (co: ProspectCompany) => {
    if (!co.entityId) return;
    setEnrichingCompany(co.key);
    try {
      await apiClient.post(`${base}/intelligence/${co.entityId}/enrich/`);
      toast.success(`Enriching ${co.name}`);
      await entitiesSWR.mutate();
    } catch (err: any) {
      toast.error(err?.message || "Could not enrich this company");
    } finally {
      setEnrichingCompany(null);
    }
  };

  const findNearbyIcps = async () => {
    setFindingNearby(true);
    try {
      const res: any = await apiClient.post(`${base}/prospect-suggestions/refresh/`, {});
      const found = res?.found ?? 0;
      const created = res?.created ?? 0;
      if (!found) {
        toast.error("No ICP matches found near the event. Try broadening the ICP profile.");
      } else {
        const where = res?.search_scope === "country" ? "in the event's country" : "in the event city";
        toast.success(
          created
            ? `Found ${created} new ICP match${created === 1 ? "" : "es"} ${where}`
            : `No new matches ${where}; existing suggestions are up to date`,
        );
        const relaxed = (res?.relaxed_filters ?? []).map((key: string) => RELAXED_FILTER_LABELS[key] || key).join(", ");
        if (relaxed) toast(`No exact matches, so these ICP filters were ignored: ${relaxed}`);
        setSourcesOpen(false);
        showPeople();
        setPeopleFilters({ ...EMPTY_PEOPLE_FILTERS, source: ["nearby"] });
      }
      await suggestionsSWR.mutate();
    } catch (err: any) {
      toast.error(err?.message || "Could not find nearby ICPs");
    } finally {
      setFindingNearby(false);
    }
  };

  const saveEventIcp = async () => {
    setBusy(true);
    try {
      await updateEvent(workspaceId, event.id, { icp_profile: icpChoice });
      toast.success("Event ICP updated");
      setIcpDialogOpen(false);
      onEventUpdated?.();
    } catch (err: any) {
      toast.error(err?.message || "Could not update event ICP");
    } finally {
      setBusy(false);
    }
  };

  const exportToCsv = () => {
    const target = selectedContacts.length ? selectedContacts : visiblePeople;
    if (target.length === 0) return toast.error("No people to export");
    const q = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const headers = [
      "Name", "Title", "Company", "Industry", "Company size", "Annual revenue", "Funding stage", "Location",
      "Found via", "Platform", "Evidence", "Confirmed", "Role at event", "ICP fit", "Fit label",
      "Attend likelihood", "Posts", "Reactions", "Last seen", "Status", "Email", "Phone", "Profile",
    ];
    const rows = target.map((c) =>
      [
        q(c.name),
        q(c.title),
        q(c.company),
        q(c.industry),
        q(c.companySize),
        q(c.annualRevenue),
        q(c.fundingStage),
        q(c.location),
        q(c.source),
        q(c.platform),
        q(c.relationship),
        c.confirmedParticipation ? "Yes" : "No",
        q(c.roleLabels?.join("; ")),
        c.fit ?? "",
        q(c.fitLabel),
        c.likelihood ?? "",
        c.postCount ?? "",
        c.engagementCount ?? "",
        q(c.signalDate || c.foundAt),
        q(c.contactStatus),
        q(c.email),
        q(c.phone),
        q(c.profileUrl),
      ].join(","),
    );
    const blob = new Blob([[headers.join(","), ...rows].join("\n")], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `prospects-${(event.name || "event").replace(/[^\w-]+/g, "-").toLowerCase()}.csv`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
    toast.success(`Exported ${target.length} ${target.length === 1 ? "person" : "people"}`);
  };

  const openEmail = (targets: ProspectContact[]) => {
    setEmailKeys(targets.map((c) => c.key));
    setModal("email");
  };
  const emailTargets = emailKeys.map((k) => byKey.get(k)).filter(Boolean) as ProspectContact[];
  const draft = draftOutreachEmail(event.name || "the event", emailTargets);

  /* ---------- Render ---------- */

  const config = sources.config;
  const hashtagCount: number = config?.hashtags?.length ?? 0;
  const sourcesLabel = sources.scanning
    ? "Scanning…"
    : sources.configured
      ? `Watching ${hashtagCount} hashtag${hashtagCount === 1 ? "" : "s"}`
      : "Sources not set up";
  const dotClass = sources.scanning
    ? "bg-blue-500 animate-pulse"
    : config?.is_active
      ? "bg-emerald-500"
      : sources.configured
        ? "bg-amber-500"
        : "bg-gray-300";
  const countdown = daysUntil(event.start_date);
  // Posts and people differ: one person can post several times, and company
  // pages are listed under Companies, so say both numbers instead of "signals".
  const postingPeople = contacts.filter((c) => c.source === "signal").length;
  const postingCompanies = rawSignals.filter((s: any) => s.author_kind === "company").length;
  const lastScan = sources.lastScan;
  const scanSummary = lastScan
    ? [
        `Last scan ${formatRelativeTime(lastScan.at)}`,
        lastScan.posts != null
          ? `${lastScan.posts} post${lastScan.posts === 1 ? "" : "s"} → ${postingPeople} ${postingPeople === 1 ? "person" : "people"}${
              postingCompanies ? `, ${postingCompanies} compan${postingCompanies === 1 ? "y" : "ies"}` : ""
            }`
          : "",
      ]
        .filter(Boolean)
        .join(" · ")
    : null;
  const scanSummaryHint =
    "Each person appears once, however many times they posted. Posts from company pages are listed under Companies.";
  const showFirstRun = !loading && contacts.length === 0 && companies.length === 0;
  // In the sources sheet, opening the hashtag editor closes the sheet first.
  const sheetSources = {
    ...sources,
    openConfigure: () => {
      setSourcesOpen(false);
      sources.openConfigure();
    },
  };

  const tabs: { id: View; label: string; count?: number }[] = [
    { id: "insights", label: "Insights" },
    { id: "companies", label: "Companies", count: companies.length },
    { id: "people", label: "People", count: contacts.length },
  ];

  return (
    <div className="w-full space-y-5 pb-24">
      {/* Header */}
      <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">Prospecting</h2>
            {countdown != null && countdown >= 0 ? (
              <span className="rounded-full bg-primary/10 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-primary">
                {countdown === 0 ? "Event starts today" : `${countdown} day${countdown === 1 ? "" : "s"} to go`}
              </span>
            ) : null}
          </div>
          <div className="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-gray-500">
            <span>Everyone worth meeting at this event, in one list.</span>
            {isIcpProfilesUiEnabled() ? (
              <span className="inline-flex items-center gap-1">
                <Target className="h-3.5 w-3.5 text-primary" />
                ICP: <strong className="font-medium text-gray-800 dark:text-gray-200">{activeProfile?.name ?? "Default ICP"}</strong>
                {canEdit && "icp_profile" in event ? (
                  <button
                    type="button"
                    className="font-medium text-primary hover:underline"
                    onClick={() => {
                      setIcpChoice(event.icp_profile || null);
                      setIcpDialogOpen(true);
                    }}
                  >
                    Change
                  </button>
                ) : null}
              </span>
            ) : null}
          </div>
        </div>

        {!showFirstRun ? (
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setSourcesOpen(true)}
              title={scanSummaryHint}
              className="inline-flex h-9 items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-800 shadow-2xs transition-colors hover:bg-gray-50 dark:border-gray-800 dark:bg-gray-950 dark:text-gray-200 dark:hover:bg-gray-900"
            >
              <span className={cn("h-2 w-2 rounded-full", dotClass)} />
              {sourcesLabel}
              {scanSummary && !sources.scanning ? (
                <span className="hidden text-xs text-gray-500 xl:inline">· {scanSummary}</span>
              ) : null}
            </button>
            {canEdit ? (
              <Button variant="outline" className="h-9 gap-1.5" onClick={sources.runScan} disabled={sources.scanning}>
                {sources.scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />}
                Scan now
              </Button>
            ) : null}
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="icon" className="h-9 w-9" aria-label="More actions">
                  <MoreHorizontal className="h-4 w-4" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="min-w-[12rem]">
                <DropdownMenuItem onClick={exportToCsv} disabled={contacts.length === 0} className="gap-2 text-sm">
                  <Download className="h-4 w-4 text-gray-500" /> Export people (CSV)
                </DropdownMenuItem>
                {canEdit ? (
                  <DropdownMenuItem
                    onClick={() =>
                      eventLocationMissing
                        ? toast.error("Add the event's city or country with Edit event first.")
                        : void findNearbyIcps()
                    }
                    disabled={findingNearby}
                    className="gap-2 text-sm"
                  >
                    <MapPin className="h-4 w-4 text-gray-500" /> Find ICP matches nearby
                  </DropdownMenuItem>
                ) : null}
                <DropdownMenuItem onClick={() => void refresh()} className="gap-2 text-sm">
                  <RefreshCw className="h-4 w-4 text-gray-500" /> Refresh
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        ) : null}
      </div>

      {signalsSWR.data?.truncated ? (
        <p className="rounded-lg bg-amber-50 px-3 py-2 text-xs text-amber-800 dark:bg-amber-950/40 dark:text-amber-300">
          Showing the top {allSignals.length} of {signalsSWR.data.count} signals by score.
        </p>
      ) : null}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-20 text-sm text-gray-500">
          <Loader2 className="h-5 w-5 animate-spin text-primary" /> Loading prospects…
        </div>
      ) : showFirstRun ? (
        <ProspectFirstRun eventName={event.name} sources={sources} canEdit={canEdit} />
      ) : (
        <>
          <div className="flex gap-1 overflow-x-auto border-b border-gray-200 dark:border-gray-800" role="tablist">
            {tabs.map((t) => (
              <button
                key={t.id}
                type="button"
                role="tab"
                aria-selected={view === t.id}
                onClick={() => setView(t.id)}
                className={cn(
                  "-mb-px flex items-center gap-2 whitespace-nowrap border-b-2 px-3 pb-2.5 pt-1 text-sm font-medium transition-colors",
                  view === t.id
                    ? "border-primary text-gray-900 dark:text-gray-100"
                    : "border-transparent text-gray-500 hover:text-gray-800 dark:hover:text-gray-200",
                )}
              >
                {t.label}
                {t.count != null ? (
                  <span
                    className={cn(
                      "rounded-full px-1.5 py-0.5 text-[10px] font-semibold tabular-nums",
                      view === t.id ? "bg-primary/10 text-primary" : "bg-gray-100 text-gray-600 dark:bg-gray-800 dark:text-gray-400",
                    )}
                  >
                    {t.count}
                  </span>
                ) : null}
              </button>
            ))}
          </div>

          {view === "insights" ? (
            <ProspectInsights
              contacts={contacts}
              companies={companies}
              signalDates={signalDates}
              onShowPeople={showPeople}
              onShowCompanies={() => setView("companies")}
              onOpenPerson={(c) => setDetailKey(c.key)}
            />
          ) : view === "companies" ? (
            <ProspectCompanies
              companies={companies}
              contacts={contacts}
              canEdit={canEdit}
              enrichingKey={enrichingCompany}
              onEnrich={(co) => void enrichCompany(co)}
              onViewPeople={(co) => showPeople({ company: co.name })}
            />
          ) : (
            <ProspectPeople
              contacts={contacts}
              visible={visiblePeople}
              filters={peopleFilters}
              onFiltersChange={setPeopleFilters}
              selected={selected}
              onToggle={toggle}
              onToggleAll={toggleRows}
              onOpen={(c) => setDetailKey(c.key)}
              onReveal={(c) => openReveal([c])}
              onAddLead={(c) => void addLeads([c])}
              onHide={(c) => void hideContacts([c])}
              canHide={canHide}
              canEdit={canEdit}
              pendingKeys={pendingKeys}
              nearby={{
                count: nearbyCount,
                finding: findingNearby,
                locationMissing: eventLocationMissing,
                onFind: () => void findNearbyIcps(),
              }}
            />
          )}
        </>
      )}

      {/* Bulk actions for selected people */}
      {selected.size > 0 && view === "people" ? (
        <div className="fixed bottom-6 left-1/2 z-40 flex max-w-[calc(100%-2rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-2 rounded-2xl bg-gray-900 py-2 pl-4 pr-2 text-sm text-white shadow-2xl dark:bg-gray-100 dark:text-gray-900">
          <span className="tabular-nums">
            <strong>{selected.size}</strong> selected
          </span>
          {canEdit && selectedHidden.length ? (
            <Button size="sm" variant="secondary" className="h-8 gap-1.5" onClick={() => openReveal(selectedHidden)}>
              <Mail className="h-3.5 w-3.5" /> Reveal {selectedHidden.length} · {selectedHidden.length * CREDITS_PER_UNLOCK} credits
            </Button>
          ) : null}
          {canEdit && convertible.length ? (
            <Button size="sm" className="h-8 gap-1.5" onClick={() => setModal("leads")}>
              <UserPlus className="h-3.5 w-3.5" /> Add {convertible.length} to leads
            </Button>
          ) : null}
          <Button size="sm" variant="secondary" className="h-8 gap-1.5" onClick={() => openEmail(selectedContacts)}>
            <Mail className="h-3.5 w-3.5" /> Draft email
          </Button>
          <Button size="sm" variant="secondary" className="h-8 gap-1.5" onClick={exportToCsv}>
            <Download className="h-3.5 w-3.5" /> Export
          </Button>
          {canEdit && selectedContacts.some(canHide) ? (
            <Button size="sm" variant="secondary" className="h-8 gap-1.5" onClick={() => void hideContacts(selectedContacts)}>
              <EyeOff className="h-3.5 w-3.5" /> Hide
            </Button>
          ) : null}
          <button
            type="button"
            onClick={() => setSelected(new Set())}
            aria-label="Clear selection"
            className="flex h-8 w-8 items-center justify-center rounded-lg hover:bg-white/10 dark:hover:bg-black/10"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      ) : null}

      <ProspectPersonSheet
        contact={detail}
        workspaceId={workspaceId}
        canEdit={canEdit}
        pending={detail ? pendingKeys.has(detail.key) : false}
        canHide={detail ? canHide(detail) : false}
        onClose={() => setDetailKey(null)}
        onReveal={(c) => openReveal([c])}
        onAddLead={(c) => void addLeads([c])}
        onHide={(c) => void hideContacts([c])}
        onDraftEmail={(c) => openEmail([c])}
      />

      {/* Sources */}
      <Sheet open={sourcesOpen} onOpenChange={setSourcesOpen}>
        <SheetContent className="w-full overflow-y-auto sm:max-w-md">
          <SheetHeader className="text-left">
            <SheetTitle>Signal sources</SheetTitle>
            <SheetDescription>Where this event&apos;s prospects come from.</SheetDescription>
          </SheetHeader>
          <div className="mt-5 space-y-4">
            <ProspectSources
              sources={sheetSources}
              canEdit={canEdit}
              directoryCount={rawEntities.length}
              nearbyCount={nearbyCount}
              findingNearby={findingNearby}
              onFindNearby={() => void findNearbyIcps()}
              layout="stack"
              withConfigSheet={false}
            />
            <ScoringInsights sources={sources} />
          </div>
        </SheetContent>
      </Sheet>
      <SignalConfigSheet sources={sources} />

      {/* Confirmations */}
      <Dialog open={modal !== null} onOpenChange={(o) => !o && !busy && setModal(null)}>
        <DialogContent className="sm:max-w-md">
          {modal === "unlock" ? (
            <>
              <DialogHeader>
                <DialogTitle className="flex items-center gap-2">
                  <KeyRound className="h-4 w-4 text-primary" />
                  Reveal {unlockable.length === 1 ? `${unlockable[0].name}'s email` : `${unlockable.length} emails`}
                </DialogTitle>
                <DialogDescription>
                  We look up a verified work email and direct phone for each person.
                </DialogDescription>
              </DialogHeader>
              <div className="flex items-center justify-between rounded-lg border border-gray-200 bg-gray-50/70 px-4 py-3 text-sm dark:border-gray-800 dark:bg-gray-900/60">
                <span className="text-gray-600 dark:text-gray-300">
                  {unlockable.length} × {CREDITS_PER_UNLOCK} credits
                </span>
                <span className="font-semibold tabular-nums text-gray-900 dark:text-gray-100">
                  {unlockable.length * CREDITS_PER_UNLOCK} credits
                </span>
              </div>
              <p className="text-xs text-gray-500">You&apos;re only charged when a contact is found.</p>
              <DialogFooter>
                <Button variant="outline" onClick={() => setModal(null)} disabled={busy}>
                  Cancel
                </Button>
                <Button onClick={runUnlock} disabled={busy || unlockable.length === 0} className="gap-1.5">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Reveal
                </Button>
              </DialogFooter>
            </>
          ) : null}

          {modal === "leads" ? (
            <>
              <DialogHeader>
                <DialogTitle>
                  Add {convertible.length} {convertible.length === 1 ? "person" : "people"} to leads
                </DialogTitle>
                <DialogDescription>
                  They&apos;re added to your CRM with their ICP score and event evidence, tagged with {event.name || "this event"}.
                </DialogDescription>
              </DialogHeader>
              {selectedContacts.length > convertible.length ? (
                <p className="text-xs text-gray-500">
                  {selectedContacts.length - convertible.length} selected can&apos;t be added yet: they&apos;re already leads, or need their
                  email revealed first.
                </p>
              ) : null}
              <DialogFooter>
                <Button variant="outline" onClick={() => setModal(null)} disabled={busy}>
                  Cancel
                </Button>
                <Button onClick={runSaveAsLeads} disabled={busy || convertible.length === 0} className="gap-1.5">
                  {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
                  Add to leads
                </Button>
              </DialogFooter>
            </>
          ) : null}

          {modal === "email" ? (
            <>
              <DialogHeader>
                <DialogTitle>Pre-event meeting invite</DialogTitle>
                <DialogDescription className="line-clamp-2">
                  To: {emailTargets.map((c) => c.name).join(", ") || "selected people"}
                </DialogDescription>
              </DialogHeader>
              <div className="space-y-2">
                <p className="rounded-md border border-gray-200 bg-gray-50/70 px-3 py-2 text-sm font-medium dark:border-gray-800 dark:bg-gray-900/60">
                  Subject: {draft.subject}
                </p>
                <pre className="whitespace-pre-wrap rounded-md border border-gray-200 p-3 font-sans text-sm leading-relaxed text-gray-800 dark:border-gray-800 dark:text-gray-200">
                  {draft.body}
                </pre>
                {draft.asksAboutAttendance ? (
                  <p className="text-xs text-gray-500">
                    Not everyone here has confirmed they&apos;re attending, so the draft asks instead of assuming.
                  </p>
                ) : null}
              </div>
              <DialogFooter className="gap-2 sm:gap-0">
                <Button
                  variant="outline"
                  onClick={() => copyTextToClipboard(`Subject: ${draft.subject}\n\n${draft.body}`, "Draft copied")}
                >
                  Copy draft
                </Button>
                <Button asChild>
                  <Link href={workspacePath(workspaceId, "/email-campaigns")}>Open email campaigns</Link>
                </Button>
              </DialogFooter>
            </>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Event ICP picker */}
      <Dialog open={icpDialogOpen} onOpenChange={(o) => !busy && setIcpDialogOpen(o)}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Event ICP profile</DialogTitle>
            <DialogDescription>
              Choose which ideal customer profile scores prospects for this event. Changing it re-scores company and title matches.
            </DialogDescription>
          </DialogHeader>
          <IcpProfileSelect workspaceId={workspaceId} value={icpChoice} onChange={setIcpChoice} />
          <p className="text-xs text-gray-500">
            Manage profiles in{" "}
            <Link href={workspacePath(workspaceId, "/settings/icp")} className="font-medium text-primary hover:underline">
              Ideal customer profiles
            </Link>
            .
          </p>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIcpDialogOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button onClick={saveEventIcp} disabled={busy} className="gap-1.5">
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : null}
              Save ICP
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
