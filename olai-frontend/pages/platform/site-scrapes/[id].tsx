// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/router";
import useSWR, { mutate } from "swr";
import {
  Check,
  ExternalLink,
  Loader2,
  RefreshCw,
  RotateCcw,
  Trash2,
  X,
} from "lucide-react";
import toast from "react-hot-toast";
import PlatformLayout from "@/components/platform/platform-layout";
import PlatformRouteGuard from "@/components/platform/platform-route-guard";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { DirectoryEntrySearch } from "@/components/platform/directory-entry-search";

const RUNNING = new Set(["pending", "crawling", "classifying", "extracting"]);

function EntityTable({
  entities,
  canEdit,
  jobId,
  onReviewed,
  showEnglish,
  selectedIds,
  onSelectedIdsChange,
}) {
  if (!entities.length) {
    return (
      <p className="py-8 text-center text-sm text-gray-500">
        No entities in this tab yet.
      </p>
    );
  }

  const ids = entities.map((e) => e.id);
  const allSelected = ids.length > 0 && ids.every((id) => selectedIds.has(id));
  const someSelected = ids.some((id) => selectedIds.has(id));

  const toggleAll = (checked) => {
    const next = new Set(selectedIds);
    if (checked) ids.forEach((id) => next.add(id));
    else ids.forEach((id) => next.delete(id));
    onSelectedIdsChange?.(next);
  };

  const toggleOne = (id, checked) => {
    const next = new Set(selectedIds);
    if (checked) next.add(id);
    else next.delete(id);
    onSelectedIdsChange?.(next);
  };

  const review = async (entityId, review_status) => {
    try {
      await apiClient.reviewSiteScrapeEntity(jobId, entityId, review_status);
      toast.success(review_status === "confirmed" ? "Confirmed" : "Rejected");
      onReviewed?.();
    } catch (err) {
      toast.error(err?.message || "Review failed");
    }
  };

  const display = (row, field) => {
    const original = row[field] || "";
    if (!showEnglish) return original || "—";
    const en = row[`${field}_en`] || "";
    if (en && en !== original) {
      return (
        <div>
          <div>{original || "—"}</div>
          {original ? (
            <div className="text-xs text-gray-500">{en}</div>
          ) : (
            <div>{en}</div>
          )}
        </div>
      );
    }
    return original || en || "—";
  };

  return (
    <Table>
      <TableHeader>
        <TableRow>
          {canEdit ? (
            <TableHead className="w-10">
              <input
                type="checkbox"
                aria-label="Select all on this tab"
                checked={allSelected}
                ref={(el) => {
                  if (el) el.indeterminate = someSelected && !allSelected;
                }}
                onChange={(e) => toggleAll(e.target.checked)}
              />
            </TableHead>
          ) : null}
          <TableHead className="w-14">Photo</TableHead>
          <TableHead>Lang</TableHead>
          <TableHead>Name</TableHead>
          <TableHead>Title / Tier</TableHead>
          <TableHead>Company</TableHead>
          <TableHead>Social</TableHead>
          <TableHead>Confidence</TableHead>
          <TableHead>Review</TableHead>
          <TableHead>Evidence</TableHead>
          {canEdit ? <TableHead /> : null}
        </TableRow>
      </TableHeader>
      <TableBody>
        {entities.map((row) => (
          <TableRow
            key={row.id}
            className={selectedIds.has(row.id) ? "bg-violet-50/50" : undefined}
          >
            {canEdit ? (
              <TableCell>
                <input
                  type="checkbox"
                  aria-label={`Select ${row.name}`}
                  checked={selectedIds.has(row.id)}
                  onChange={(e) => toggleOne(row.id, e.target.checked)}
                />
              </TableCell>
            ) : null}
            <TableCell>
              {row.photo_url ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={row.photo_url}
                  alt=""
                  className="h-10 w-10 rounded object-contain bg-gray-50"
                  loading="lazy"
                  referrerPolicy="no-referrer"
                />
              ) : (
                <div className="h-10 w-10 rounded bg-gray-100" />
              )}
            </TableCell>
            <TableCell>
              {row.language ? (
                <Badge variant="outline" className="uppercase">
                  {row.language}
                </Badge>
              ) : (
                "—"
              )}
            </TableCell>
            <TableCell className="font-medium">{display(row, "name")}</TableCell>
            <TableCell className="text-sm text-gray-600">
              {row.title || row.tier
                ? display(row, row.title ? "title" : "tier")
                : "—"}
            </TableCell>
            <TableCell className="text-sm">{display(row, "company")}</TableCell>
            <TableCell className="text-sm">
              <div className="flex flex-col gap-1">
                {row.linkedin_url ? (
                  <a
                    href={row.linkedin_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-violet-700 hover:underline"
                  >
                    LinkedIn <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {row.website ? (
                  <a
                    href={row.website}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-gray-600 hover:underline"
                  >
                    Website <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {row.twitter_url ? (
                  <a
                    href={row.twitter_url}
                    target="_blank"
                    rel="noreferrer"
                    className="inline-flex items-center gap-1 text-gray-600 hover:underline"
                  >
                    X/Twitter <ExternalLink className="h-3 w-3" />
                  </a>
                ) : null}
                {!row.linkedin_url && !row.website && !row.twitter_url
                  ? "—"
                  : null}
              </div>
            </TableCell>
            <TableCell>
              {typeof row.confidence === "number"
                ? `${Math.round(row.confidence * 100)}%`
                : "—"}
            </TableCell>
            <TableCell>
              <Badge
                variant={
                  row.review_status === "confirmed"
                    ? "default"
                    : row.review_status === "rejected"
                      ? "destructive"
                      : "secondary"
                }
              >
                {row.review_status}
              </Badge>
            </TableCell>
            <TableCell className="max-w-[220px] truncate text-xs text-gray-500">
              {row.evidence_snippet || "—"}
            </TableCell>
            {canEdit ? (
              <TableCell className="whitespace-nowrap text-right">
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  title="Confirm"
                  onClick={() => review(row.id, "confirmed")}
                >
                  <Check className="h-4 w-4 text-green-600" />
                </Button>
                <Button
                  type="button"
                  size="icon"
                  variant="ghost"
                  title="Reject"
                  onClick={() => review(row.id, "rejected")}
                >
                  <X className="h-4 w-4 text-red-600" />
                </Button>
              </TableCell>
            ) : null}
          </TableRow>
        ))}
      </TableBody>
    </Table>
  );
}

function SiteScrapeDetailPage() {
  const router = useRouter();
  const jobId = router.query.id;

  const { data: access } = useSWR("platform-access", () =>
    apiClient.getPlatformAccess(),
  );
  const canEdit = ["editor", "admin"].includes(access?.role);

  const { data: job, isLoading } = useSWR(
    jobId ? ["platform-site-scrape", jobId] : null,
    () => apiClient.getSiteScrape(jobId),
    {
      refreshInterval: (latest) =>
        latest && RUNNING.has(latest.status) ? 2500 : 0,
    },
  );

  const [retrying, setRetrying] = useState(false);
  const [selectedPageId, setSelectedPageId] = useState(null);
  const [showEnglish, setShowEnglish] = useState(true);
  const [entityTab, setEntityTab] = useState("speaker");
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [directoryEntryId, setDirectoryEntryId] = useState("");
  const [targetEventId, setTargetEventId] = useState("");
  const [publishing, setPublishing] = useState(false);
  const [directoryHydrated, setDirectoryHydrated] = useState(false);
  const [selectedIds, setSelectedIds] = useState(() => new Set());
  const [bulkReviewing, setBulkReviewing] = useState(false);

  const entities = job?.entities || [];
  const pages = job?.pages || [];

  // Hydrate attach targets once from job
  useEffect(() => {
    if (!job || directoryHydrated) return;
    setDirectoryEntryId(job.directory_entry_id || "");
    setTargetEventId(job.target_event_id || "");
    setDirectoryHydrated(true);
  }, [job, directoryHydrated]);
  const speakers = useMemo(
    () => entities.filter((e) => e.entity_type === "speaker"),
    [entities],
  );
  const sponsors = useMemo(
    () => entities.filter((e) => e.entity_type === "sponsor"),
    [entities],
  );
  const exhibitors = useMemo(
    () => entities.filter((e) => e.entity_type === "exhibitor"),
    [entities],
  );
  const attendees = useMemo(
    () => entities.filter((e) => e.entity_type === "attendee"),
    [entities],
  );
  const others = useMemo(
    () => entities.filter((e) => e.entity_type === "other"),
    [entities],
  );

  const selectedPage =
    pages.find((p) => p.id === selectedPageId) || pages[0] || null;

  const refresh = () => mutate(["platform-site-scrape", jobId]);

  const retryJob = async (full) => {
    setRetrying(true);
    try {
      await apiClient.retrySiteScrape(jobId, { full });
      toast.success(full ? "Full re-crawl queued" : "Re-extract queued");
      await refresh();
      mutate("platform-site-scrapes");
    } catch (err) {
      toast.error(err?.message || "Retry failed");
    } finally {
      setRetrying(false);
    }
  };

  const confirmDelete = async () => {
    setDeleting(true);
    try {
      await apiClient.deleteSiteScrape(jobId);
      toast.success("Scrape deleted");
      mutate("platform-site-scrapes");
      router.push("/platform/site-scrapes");
    } catch (err) {
      toast.error(err?.message || "Delete failed");
    } finally {
      setDeleting(false);
    }
  };

  const confirmedCount = useMemo(
    () => entities.filter((e) => e.review_status === "confirmed").length,
    [entities],
  );
  const pendingCount = useMemo(
    () => entities.filter((e) => e.review_status === "pending").length,
    [entities],
  );

  const tabEntities = useMemo(() => {
    if (entityTab === "speaker") return speakers;
    if (entityTab === "sponsor") return sponsors;
    if (entityTab === "exhibitor") return exhibitors;
    if (entityTab === "attendee") return attendees;
    return others;
  }, [entityTab, speakers, sponsors, exhibitors, attendees, others]);

  const bulkReview = async ({
    review_status,
    entity_ids,
    all_pending,
    entity_type,
  }) => {
    setBulkReviewing(true);
    try {
      const result = await apiClient.bulkReviewSiteScrapeEntities(jobId, {
        review_status,
        ...(entity_ids ? { entity_ids } : {}),
        ...(all_pending ? { all_pending: true } : {}),
        ...(entity_type ? { entity_type } : {}),
      });
      const n = result?.updated ?? 0;
      toast.success(
        review_status === "confirmed"
          ? `Confirmed ${n} entit${n === 1 ? "y" : "ies"}`
          : `Rejected ${n} entit${n === 1 ? "y" : "ies"}`,
      );
      setSelectedIds(new Set());
      await refresh();
      return n;
    } catch (err) {
      toast.error(err?.message || "Bulk review failed");
      return 0;
    } finally {
      setBulkReviewing(false);
    }
  };

  const confirmSelected = () => {
    const ids = [...selectedIds];
    if (!ids.length) {
      toast.error("Select one or more entities first");
      return;
    }
    return bulkReview({ review_status: "confirmed", entity_ids: ids });
  };

  const rejectSelected = () => {
    const ids = [...selectedIds];
    if (!ids.length) {
      toast.error("Select one or more entities first");
      return;
    }
    return bulkReview({ review_status: "rejected", entity_ids: ids });
  };

  const confirmAllPending = () =>
    bulkReview({ review_status: "confirmed", all_pending: true });

  const confirmAllPendingAndPublish = async () => {
    const dirId = (directoryEntryId || "").trim();
    const evtId = (targetEventId || "").trim();
    if (!dirId && !evtId) {
      toast.error("Select a directory event and/or enter a workspace event ID");
      return;
    }
    if (pendingCount > 0) {
      const n = await bulkReview({
        review_status: "confirmed",
        all_pending: true,
      });
      if (n === 0 && confirmedCount === 0) return;
    }
    // refresh() already ran; publish next
    await publishIntelligence();
  };

  const publishIntelligence = async () => {
    const dirId = (directoryEntryId || "").trim();
    const evtId = (targetEventId || "").trim();
    if (!dirId && !evtId) {
      toast.error("Select a directory event and/or enter a workspace event ID");
      return;
    }
    setPublishing(true);
    try {
      await apiClient.attachSiteScrape(jobId, {
        directory_entry_id: dirId || null,
        event_id: evtId || null,
      });
      const result = await apiClient.publishSiteScrape(jobId, {
        ...(dirId ? { directory_entry_id: dirId } : {}),
        ...(evtId ? { event_id: evtId } : {}),
        seed_signal_handles: true,
      });
      toast.success(
        `Published ${result.entity_count || 0} entities` +
          (result.handles_added
            ? ` · ${result.handles_added} speaker handle(s) seeded`
            : ""),
      );
      await refresh();
    } catch (err) {
      toast.error(err?.message || "Publish failed");
    } finally {
      setPublishing(false);
    }
  };

  return (
    <PlatformLayout title="Scrape detail">
      <div className="mb-4 flex shrink-0 flex-wrap items-center gap-3">
        <Link
          href="/platform/site-scrapes"
          className="text-sm text-gray-600 hover:text-gray-900"
        >
          ← All scrapes
        </Link>
        {job ? (
          <>
            <Badge variant={RUNNING.has(job.status) ? "outline" : "default"}>
              {job.status}
            </Badge>
            {RUNNING.has(job.status) ? (
              <span className="inline-flex items-center gap-1.5 text-sm text-gray-500">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {job.stats?.phase || "running"}…
              </span>
            ) : null}
            {canEdit && !RUNNING.has(job.status) ? (
              <>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                  disabled={retrying}
                  onClick={() => retryJob(true)}
                >
                  {retrying ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  Re-run crawl
                </Button>
                {pages.length > 0 ? (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="gap-1.5"
                    disabled={retrying}
                    onClick={() => retryJob(false)}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Re-extract
                  </Button>
                ) : null}
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 text-red-600 hover:text-red-700"
                  disabled={retrying || deleting}
                  onClick={() => setDeleteOpen(true)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Delete
                </Button>
              </>
            ) : null}
          </>
        ) : null}
      </div>

      {isLoading || !job ? (
        <div className="flex items-center justify-center py-20 text-gray-500">
          <Loader2 className="mr-2 h-4 w-4 animate-spin" />
          Loading job…
        </div>
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-4 overflow-hidden">
          <div className="rounded-lg border border-gray-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <a
                  href={job.seed_url}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex max-w-full items-center gap-1.5 truncate text-sm font-medium text-violet-700 hover:underline"
                >
                  {job.seed_url}
                  <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                </a>
                <p className="mt-1 text-xs text-gray-500">
                  {job.page_count ?? pages.length} pages ·{" "}
                  {speakers.length} speakers · {sponsors.length} sponsors ·{" "}
                  {exhibitors.length} exhibitors · {attendees.length} attendees
                  · {others.length} other
                  {job.stats?.browser_fetches
                    ? ` · ${job.stats.browser_fetches} browser renders`
                    : ""}
                  {Array.isArray(job.stats?.languages) &&
                  job.stats.languages.length
                    ? ` · langs: ${job.stats.languages.join(", ")}`
                    : ""}
                  {job.started_by_email
                    ? ` · by ${job.started_by_email}`
                    : ""}
                </p>
              </div>
              {job.error_message ? (
                <p className="max-w-md text-sm text-red-600">{job.error_message}</p>
              ) : null}
            </div>
          </div>

          {canEdit && !RUNNING.has(job.status) ? (
            <div className="rounded-lg border border-violet-100 bg-violet-50/60 p-4">
              <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <p className="text-sm font-medium text-gray-900">
                    Publish to event intelligence
                  </p>
                  <p className="text-xs text-gray-600">
                    Select entities below (or confirm all pending), then publish
                    to the directory event. Speakers with LinkedIn URLs seed
                    pre-event signal handles.
                  </p>
                </div>
                <div className="flex flex-col items-end gap-1">
                  <Badge variant="outline">
                    {confirmedCount} confirmed
                  </Badge>
                  {pendingCount > 0 ? (
                    <span className="text-xs text-amber-700">
                      {pendingCount} still pending
                    </span>
                  ) : null}
                </div>
              </div>
              <div className="mt-3 grid gap-3 md:grid-cols-2">
                <div className="block text-xs text-gray-700">
                  Directory event
                  <DirectoryEntrySearch
                    valueId={directoryEntryId}
                    onSelect={(entry) => setDirectoryEntryId(entry.id)}
                    onClear={() => setDirectoryEntryId("")}
                    placeholder="Search by event name…"
                  />
                </div>
                <label className="block text-xs text-gray-700">
                  Workspace event ID
                  <input
                    type="text"
                    value={targetEventId}
                    onChange={(e) => setTargetEventId(e.target.value)}
                    placeholder="Optional — publish directly into an event"
                    className="mt-1 w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm"
                  />
                </label>
              </div>
              {job.published_at ? (
                <p className="mt-2 text-xs text-gray-500">
                  Last published{" "}
                  {new Date(job.published_at).toLocaleString()}
                  {job.publish_stats?.entity_count != null
                    ? ` · ${job.publish_stats.entity_count} entities`
                    : ""}
                </p>
              ) : null}
              <div className="mt-3 flex flex-wrap gap-2">
                {pendingCount > 0 ? (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    disabled={bulkReviewing || publishing}
                    onClick={confirmAllPending}
                  >
                    {bulkReviewing ? (
                      <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Check className="mr-1.5 h-3.5 w-3.5" />
                    )}
                    Confirm all pending ({pendingCount})
                  </Button>
                ) : null}
                <Button
                  type="button"
                  size="sm"
                  disabled={
                    publishing ||
                    bulkReviewing ||
                    (!directoryEntryId && !targetEventId) ||
                    (confirmedCount === 0 && pendingCount === 0)
                  }
                  onClick={
                    confirmedCount === 0 && pendingCount > 0
                      ? confirmAllPendingAndPublish
                      : publishIntelligence
                  }
                >
                  {publishing || bulkReviewing ? (
                    <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  ) : null}
                  {confirmedCount === 0 && pendingCount > 0
                    ? "Confirm all & publish"
                    : "Publish confirmed entities"}
                </Button>
              </div>
            </div>
          ) : null}

          <Tabs defaultValue="entities" className="flex min-h-0 flex-1 flex-col">
            <TabsList className="shrink-0">
              <TabsTrigger value="entities">
                Entities ({entities.length})
              </TabsTrigger>
              <TabsTrigger value="pages">Pages ({pages.length})</TabsTrigger>
              <TabsTrigger value="debug">Debug</TabsTrigger>
            </TabsList>

            <TabsContent
              value="entities"
              className="mt-3 flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-gray-200 bg-white"
            >
              <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-gray-100 px-3 pt-2">
                <div className="inline-flex h-10 items-center justify-center rounded-md bg-muted p-1 text-muted-foreground">
                  {(
                    [
                      ["speaker", `Speakers (${speakers.length})`],
                      ["sponsor", `Sponsors (${sponsors.length})`],
                      ["exhibitor", `Exhibitors (${exhibitors.length})`],
                      ["attendee", `Attendees (${attendees.length})`],
                      ["other", `Others (${others.length})`],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      role="tab"
                      aria-selected={entityTab === value}
                      className={
                        entityTab === value
                          ? "inline-flex items-center justify-center whitespace-nowrap rounded-sm bg-primary/10 px-3 py-1.5 text-sm font-medium text-primary shadow-sm"
                          : "inline-flex items-center justify-center whitespace-nowrap rounded-sm px-3 py-1.5 text-sm font-medium text-muted-foreground"
                      }
                      onClick={() => {
                        setEntityTab(value);
                        setSelectedIds(new Set());
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
                <div className="mb-2 flex flex-wrap items-center gap-2">
                  {canEdit ? (
                    <>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={bulkReviewing || selectedIds.size === 0}
                        onClick={confirmSelected}
                      >
                        <Check className="mr-1 h-3.5 w-3.5 text-green-600" />
                        Confirm selected
                        {selectedIds.size ? ` (${selectedIds.size})` : ""}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        disabled={bulkReviewing || selectedIds.size === 0}
                        onClick={rejectSelected}
                      >
                        <X className="mr-1 h-3.5 w-3.5 text-red-600" />
                        Reject selected
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        disabled={
                          bulkReviewing ||
                          !tabEntities.some((e) => e.review_status === "pending")
                        }
                        onClick={() =>
                          bulkReview({
                            review_status: "confirmed",
                            all_pending: true,
                            entity_type: entityTab,
                          })
                        }
                      >
                        Confirm all pending in tab
                      </Button>
                    </>
                  ) : null}
                  <label className="flex items-center gap-2 text-xs text-gray-600">
                    <input
                      type="checkbox"
                      checked={showEnglish}
                      onChange={(e) => setShowEnglish(e.target.checked)}
                    />
                    Show English under original
                  </label>
                </div>
              </div>
              <div className="min-h-0 flex-1 overflow-auto">
                <EntityTable
                  entities={tabEntities}
                  canEdit={canEdit}
                  jobId={jobId}
                  onReviewed={refresh}
                  showEnglish={showEnglish}
                  selectedIds={selectedIds}
                  onSelectedIdsChange={setSelectedIds}
                />
              </div>
            </TabsContent>

            <TabsContent
              value="pages"
              className="mt-3 grid min-h-0 flex-1 gap-3 overflow-hidden md:grid-cols-2"
            >
              <div className="overflow-auto rounded-lg border border-gray-200 bg-white">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead>Type</TableHead>
                      <TableHead>Lang</TableHead>
                      <TableHead>Fetch</TableHead>
                      <TableHead>Title / URL</TableHead>
                      <TableHead>HTTP</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {pages.length === 0 ? (
                      <TableRow>
                        <TableCell
                          colSpan={5}
                          className="py-8 text-center text-gray-500"
                        >
                          No pages crawled yet.
                        </TableCell>
                      </TableRow>
                    ) : (
                      pages.map((page) => (
                        <TableRow
                          key={page.id}
                          className={
                            selectedPage?.id === page.id
                              ? "bg-violet-50"
                              : "cursor-pointer"
                          }
                          onClick={() => setSelectedPageId(page.id)}
                        >
                          <TableCell>
                            <Badge variant="secondary">{page.page_type}</Badge>
                          </TableCell>
                          <TableCell>
                            {page.language ? (
                              <Badge variant="outline" className="uppercase">
                                {page.language}
                              </Badge>
                            ) : (
                              "—"
                            )}
                          </TableCell>
                          <TableCell className="text-xs text-gray-500">
                            {page.classify_meta?.fetch_mode || "static"}
                          </TableCell>
                          <TableCell className="max-w-[240px]">
                            <div className="truncate text-sm font-medium">
                              {page.title || "Untitled"}
                            </div>
                            <div className="truncate text-xs text-gray-500">
                              {page.url}
                            </div>
                          </TableCell>
                          <TableCell>{page.http_status ?? "—"}</TableCell>
                        </TableRow>
                      ))
                    )}
                  </TableBody>
                </Table>
              </div>
              <div className="overflow-auto rounded-lg border border-gray-200 bg-white p-4">
                {selectedPage ? (
                  <>
                    <div className="mb-2 flex items-center justify-between gap-2">
                      <div>
                        <div className="text-sm font-medium">
                          {selectedPage.title || "Page text"}
                        </div>
                        <a
                          href={selectedPage.url}
                          target="_blank"
                          rel="noreferrer"
                          className="text-xs text-violet-700 hover:underline"
                        >
                          {selectedPage.url}
                        </a>
                      </div>
                      <Badge variant="outline">{selectedPage.page_type}</Badge>
                    </div>
                    <pre className="whitespace-pre-wrap break-words font-mono text-xs text-gray-700">
                      {selectedPage.raw_markdown || "(empty)"}
                    </pre>
                  </>
                ) : (
                  <p className="text-sm text-gray-500">Select a page.</p>
                )}
              </div>
            </TabsContent>

            <TabsContent
              value="debug"
              className="mt-3 min-h-0 flex-1 overflow-auto rounded-lg border border-gray-200 bg-white p-4"
            >
              <h3 className="mb-2 text-sm font-semibold text-gray-900">
                Job stats
              </h3>
              <pre className="overflow-auto rounded bg-gray-50 p-3 font-mono text-xs text-gray-800">
                {JSON.stringify(
                  {
                    status: job.status,
                    options: job.options,
                    stats: job.stats,
                    error_message: job.error_message,
                    created_at: job.created_at,
                    completed_at: job.completed_at,
                  },
                  null,
                  2,
                )}
              </pre>
              {selectedPage?.classify_meta ? (
                <>
                  <h3 className="mb-2 mt-4 text-sm font-semibold text-gray-900">
                    Selected page classify_meta
                  </h3>
                  <pre className="overflow-auto rounded bg-gray-50 p-3 font-mono text-xs text-gray-800">
                    {JSON.stringify(selectedPage.classify_meta, null, 2)}
                  </pre>
                </>
              ) : null}
            </TabsContent>
          </Tabs>
        </div>
      )}

      <DeleteDialog
        open={deleteOpen}
        onOpenChange={setDeleteOpen}
        onConfirm={confirmDelete}
        isLoading={deleting}
        title="Delete scrape?"
        description={
          job
            ? `Delete scrape for ${job.seed_url}? Pages and extracted entities will be removed.`
            : "Delete this scrape job?"
        }
      />
    </PlatformLayout>
  );
}

export default function SiteScrapeDetailPageWrapper() {
  return (
    <PlatformRouteGuard>
      <SiteScrapeDetailPage />
    </PlatformRouteGuard>
  );
}
