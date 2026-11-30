// @ts-nocheck
import { useState } from "react";
import Link from "next/link";
import useSWR, { mutate } from "swr";
import { Loader2, Plus, RefreshCw, RotateCcw, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import PlatformLayout from "@/components/platform/platform-layout";
import PlatformRouteGuard from "@/components/platform/platform-route-guard";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { Badge } from "@/components/ui/badge";
import { DeleteDialog } from "@/components/ui/delete-dialog";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";

const STATUS_VARIANT = {
  pending: "secondary",
  crawling: "outline",
  classifying: "outline",
  extracting: "outline",
  completed: "default",
  failed: "destructive",
};

const RUNNING = new Set(["pending", "crawling", "classifying", "extracting"]);

function formatCounts(counts) {
  if (!counts) return "—";
  const parts = [];
  if (counts.speaker) parts.push(`${counts.speaker} speakers`);
  if (counts.sponsor) parts.push(`${counts.sponsor} sponsors`);
  if (counts.exhibitor) parts.push(`${counts.exhibitor} exhibitors`);
  if (counts.attendee) parts.push(`${counts.attendee} attendees`);
  if (counts.other) parts.push(`${counts.other} other`);
  return parts.length ? parts.join(" · ") : "0 entities";
}

function pathOf(url) {
  try {
    return new URL(url).pathname || url;
  } catch {
    return url;
  }
}

/** Reject this app / localhost — common when the address bar is pasted by mistake. */
function scrapeUrlBlockReason(raw) {
  const trimmed = (raw || "").trim();
  if (!trimmed) return "Event website URL is required";
  let parsed;
  try {
    const withScheme = /^https?:\/\//i.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    parsed = new URL(withScheme);
  } catch {
    return "Enter a valid event website URL (e.g. https://example.com/event)";
  }
  const host = (parsed.hostname || "").toLowerCase();
  if (
    host === "localhost" ||
    host === "127.0.0.1" ||
    host === "0.0.0.0" ||
    host === "[::1]" ||
    host.endsWith(".localhost")
  ) {
    return "That URL is localhost (this app), not an event website. Paste the public event domain.";
  }
  if (typeof window !== "undefined") {
    const appHost = (window.location.hostname || "").toLowerCase();
    if (
      appHost &&
      host.replace(/^www\./, "") === appHost.replace(/^www\./, "")
    ) {
      return "That URL is this application, not an external event site.";
    }
  }
  return "";
}

function SiteScrapesPage() {
  const { data: access } = useSWR("platform-access", () =>
    apiClient.getPlatformAccess(),
  );
  const canEdit = ["editor", "admin"].includes(access?.role);

  const { data, isLoading } = useSWR("platform-site-scrapes", () =>
    apiClient.listSiteScrapes(),
  );
  const jobs = data?.results || data || [];

  const [open, setOpen] = useState(false);
  const [step, setStep] = useState("url"); // url | pages
  const [url, setUrl] = useState("");
  const [maxPages, setMaxPages] = useState(15);
  const [extractSpeakers, setExtractSpeakers] = useState(true);
  const [extractSponsors, setExtractSponsors] = useState(true);
  const [extractExhibitors, setExtractExhibitors] = useState(true);
  const [extractAttendees, setExtractAttendees] = useState(true);
  const [extractOther, setExtractOther] = useState(true);
  const [useBrowser, setUseBrowser] = useState(true);
  const [translateToEnglish, setTranslateToEnglish] = useState(true);
  const [followInternalLinks, setFollowInternalLinks] = useState(false);
  const [discovering, setDiscovering] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [candidates, setCandidates] = useState([]);
  const [selectedUrls, setSelectedUrls] = useState(() => new Set());
  const [discoverNote, setDiscoverNote] = useState("");
  const [busyId, setBusyId] = useState(null);
  const [deleteJob, setDeleteJob] = useState(null);
  const [deleting, setDeleting] = useState(false);

  const refreshList = () => mutate("platform-site-scrapes");

  const resetDialog = () => {
    setStep("url");
    setUrl("");
    setCandidates([]);
    setSelectedUrls(new Set());
    setDiscoverNote("");
    setDiscovering(false);
    setSubmitting(false);
    setFollowInternalLinks(false);
  };

  const handleOpenChange = (next) => {
    setOpen(next);
    if (!next) resetDialog();
  };

  const discoverPages = async () => {
    const blocked = scrapeUrlBlockReason(url);
    if (blocked) {
      toast.error(blocked);
      return;
    }
    setDiscovering(true);
    try {
      const result = await apiClient.discoverSiteScrapeLinks({
        url: url.trim(),
        use_browser: useBrowser,
      });
      if (result?.error && !(result?.candidates || []).length) {
        toast.error(result.error);
        return;
      }
      const rows = result?.candidates || [];
      if (!rows.length) {
        toast.error(result?.error || "No same-domain links found on that page");
        return;
      }
      const preselected = new Set(
        rows.filter((r) => r.recommended).map((r) => r.url),
      );
      if (preselected.size === 0 && rows[0]?.url) {
        preselected.add(rows[0].url);
      }
      setCandidates(rows);
      setSelectedUrls(preselected);
      setDiscoverNote(result?.note || "");
      if (result?.seed_url) setUrl(result.seed_url);
      setStep("pages");
    } catch (err) {
      toast.error(
        err?.message ||
          "Failed to discover pages — the site may be slow or blocking requests",
      );
    } finally {
      setDiscovering(false);
    }
  };

  const toggleUrl = (pageUrl, checked) => {
    setSelectedUrls((prev) => {
      const next = new Set(prev);
      if (checked) next.add(pageUrl);
      else next.delete(pageUrl);
      return next;
    });
  };

  const selectRecommended = () => {
    setSelectedUrls(
      new Set(candidates.filter((r) => r.recommended).map((r) => r.url)),
    );
  };

  const selectAllPageLinks = () => {
    setSelectedUrls(
      new Set(
        candidates
          .filter((r) =>
            ["page_link", "sitemap", "both", "seed"].includes(r.source),
          )
          .map((r) => r.url),
      ),
    );
  };

  const sourceLabel = (source) => {
    switch (source) {
      case "both":
        return "link+sitemap";
      case "sitemap":
        return "sitemap";
      case "page_link":
        return "link";
      case "seed":
        return "seed";
      case "path_guess":
        return "guess";
      default:
        return source || "—";
    }
  };

  const startScrape = async (urlsOverride = null) => {
    const blocked = scrapeUrlBlockReason(url);
    if (blocked) {
      toast.error(blocked);
      return;
    }
    const seed = url.trim();
    const follow = followInternalLinks;
    const selected = follow
      ? urlsOverride != null
        ? [...urlsOverride]
        : [...selectedUrls]
      : [seed];
    if (follow && !selected.length) {
      toast.error("Select at least one page to scrape");
      return;
    }
    setSubmitting(true);
    try {
      const job = await apiClient.createSiteScrape({
        url: seed,
        max_pages: follow ? Number(maxPages) || 15 : 1,
        extract_speakers: extractSpeakers,
        extract_sponsors: extractSponsors,
        extract_exhibitors: extractExhibitors,
        extract_attendees: extractAttendees,
        extract_other: extractOther,
        use_browser: useBrowser,
        translate_to_english: translateToEnglish,
        follow_internal_links: follow,
        selected_urls: selected,
      });
      toast.success(
        follow
          ? `Scrape started · ${selected.length} page${selected.length === 1 ? "" : "s"}`
          : "Scrape started · seed page only",
      );
      handleOpenChange(false);
      await refreshList();
      if (job?.id) {
        window.location.href = `/platform/site-scrapes/${job.id}`;
      }
    } catch (err) {
      toast.error(err?.message || "Failed to start scrape");
    } finally {
      setSubmitting(false);
    }
  };

  const rerunJob = async (job, full) => {
    setBusyId(job.id);
    try {
      await apiClient.retrySiteScrape(job.id, { full });
      toast.success(full ? "Full re-crawl queued" : "Re-extract queued");
      await refreshList();
    } catch (err) {
      toast.error(err?.message || "Retry failed");
    } finally {
      setBusyId(null);
    }
  };

  const confirmDelete = async () => {
    if (!deleteJob) return;
    setDeleting(true);
    try {
      await apiClient.deleteSiteScrape(deleteJob.id);
      toast.success("Scrape deleted");
      setDeleteJob(null);
      await refreshList();
    } catch (err) {
      toast.error(err?.message || "Delete failed");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <PlatformLayout title="Site scraper">
      <div className="mb-4 flex items-start justify-between gap-4">
        <div>
          <p className="text-sm text-gray-600">
            Paste an event page URL to extract speakers / sponsors / exhibitors with
            AI. By default only that page is scraped; enable internal links when you
            want to discover and pick more pages. Prefer a visual pick on the live
            site? Load the Chrome extension from{" "}
            <code className="rounded bg-gray-100 px-1 text-xs">
              extensions/event-site-capture
            </code>
            .
          </p>
        </div>
        {canEdit ? (
          <Button type="button" className="shrink-0 gap-1.5" onClick={() => setOpen(true)}>
            <Plus className="h-4 w-4" />
            New scrape
          </Button>
        ) : null}
      </div>

      <div className="min-h-0 flex-1 overflow-auto rounded-lg border border-gray-200 bg-white">
        {isLoading ? (
          <div className="flex items-center justify-center py-16 text-gray-500">
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Loading jobs…
          </div>
        ) : (
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>URL</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Pages</TableHead>
                <TableHead>Entities</TableHead>
                <TableHead>Started</TableHead>
                <TableHead className="text-right">Actions</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {jobs.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={6} className="py-10 text-center text-gray-500">
                    No scrapes yet. Paste an event website URL to get started.
                  </TableCell>
                </TableRow>
              ) : (
                jobs.map((job) => {
                  const running = RUNNING.has(job.status);
                  const busy = busyId === job.id;
                  return (
                    <TableRow key={job.id}>
                      <TableCell className="max-w-[280px]">
                        <Link
                          href={`/platform/site-scrapes/${job.id}`}
                          className="line-clamp-2 text-sm font-medium text-blue-700 hover:underline"
                        >
                          {job.seed_url}
                        </Link>
                      </TableCell>
                      <TableCell>
                        <Badge variant={STATUS_VARIANT[job.status] || "secondary"}>
                          {job.status}
                        </Badge>
                      </TableCell>
                      <TableCell>{job.page_count ?? "—"}</TableCell>
                      <TableCell className="text-sm text-gray-600">
                        {formatCounts(job.entity_counts)}
                      </TableCell>
                      <TableCell className="whitespace-nowrap text-sm text-gray-500">
                        {job.created_at
                          ? new Date(job.created_at).toLocaleString()
                          : "—"}
                      </TableCell>
                      <TableCell className="text-right">
                        <div className="flex justify-end gap-1">
                          {canEdit ? (
                            <>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                title="Full re-crawl"
                                disabled={running || busy}
                                onClick={() => rerunJob(job, true)}
                              >
                                {busy ? (
                                  <Loader2 className="h-4 w-4 animate-spin" />
                                ) : (
                                  <RotateCcw className="h-4 w-4" />
                                )}
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                title="Re-extract only"
                                disabled={running || busy || !(job.page_count > 0)}
                                onClick={() => rerunJob(job, false)}
                              >
                                <RefreshCw className="h-4 w-4" />
                              </Button>
                              <Button
                                type="button"
                                size="icon"
                                variant="ghost"
                                title="Delete"
                                disabled={busy}
                                onClick={() => setDeleteJob(job)}
                              >
                                <Trash2 className="h-4 w-4 text-red-600" />
                              </Button>
                            </>
                          ) : null}
                        </div>
                      </TableCell>
                    </TableRow>
                  );
                })
              )}
            </TableBody>
          </Table>
        )}
      </div>

      <Dialog open={open} onOpenChange={handleOpenChange}>
        <DialogContent className="flex max-h-[90vh] flex-col sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>
              {step === "url" ? "New site scrape" : "Choose pages to scrape"}
            </DialogTitle>
            <DialogDescription>
              {step === "url"
                ? "By default we scrape only the URL you paste. Turn on internal links to discover and pick additional same-domain pages."
                : discoverNote ||
                  "Select pages from links and/or sitemap. Recommended high-value pages are pre-checked; path guesses stay optional."}
            </DialogDescription>
          </DialogHeader>

          {step === "url" ? (
            <div className="space-y-4 py-2">
              <div className="space-y-2">
                <Label htmlFor="scrape-url">Event website URL</Label>
                <Input
                  id="scrape-url"
                  name="event-website-url"
                  autoComplete="off"
                  spellCheck={false}
                  placeholder="https://example.com/conference-2026"
                  value={url}
                  onChange={(e) => setUrl(e.target.value)}
                />
              </div>
              <div className="space-y-2 rounded-md border border-gray-200 bg-gray-50 p-3">
                <label className="flex items-start gap-2 text-sm">
                  <Checkbox
                    className="mt-0.5"
                    checked={followInternalLinks}
                    onCheckedChange={(v) => setFollowInternalLinks(Boolean(v))}
                  />
                  <span>
                    <span className="font-medium">Scrape internal links</span>
                    <span className="mt-0.5 block text-xs font-normal text-gray-600">
                      Off by default. When enabled, find same-domain links/sitemap
                      pages and choose which to crawl.
                    </span>
                  </span>
                </label>
                {followInternalLinks ? (
                  <div className="mt-2 space-y-1 pl-6">
                    <Label htmlFor="max-pages">Max pages</Label>
                    <Input
                      id="max-pages"
                      type="number"
                      min={1}
                      max={30}
                      value={maxPages}
                      onChange={(e) => setMaxPages(e.target.value)}
                    />
                  </div>
                ) : null}
              </div>
              <div className="space-y-2">
                <Label>Extract</Label>
                <div className="flex flex-col gap-2">
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={extractSpeakers}
                      onCheckedChange={(v) => setExtractSpeakers(Boolean(v))}
                    />
                    Speakers
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={extractSponsors}
                      onCheckedChange={(v) => setExtractSponsors(Boolean(v))}
                    />
                    Sponsors
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={extractExhibitors}
                      onCheckedChange={(v) => setExtractExhibitors(Boolean(v))}
                    />
                    Exhibitors
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={extractAttendees}
                      onCheckedChange={(v) => setExtractAttendees(Boolean(v))}
                    />
                    Attendees
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={extractOther}
                      onCheckedChange={(v) => setExtractOther(Boolean(v))}
                    />
                    Others (organizers, media, committee)
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={useBrowser}
                      onCheckedChange={(v) => setUseBrowser(Boolean(v))}
                    />
                    Use browser for JS-loaded pages
                  </label>
                  <label className="flex items-center gap-2 text-sm">
                    <Checkbox
                      checked={translateToEnglish}
                      onCheckedChange={(v) => setTranslateToEnglish(Boolean(v))}
                    />
                    Also translate fields to English
                  </label>
                </div>
              </div>
              <div className="flex justify-end gap-2 pt-2">
                <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                  Cancel
                </Button>
                {followInternalLinks ? (
                  <Button type="button" disabled={discovering} onClick={discoverPages}>
                    {discovering ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Finding pages…
                      </>
                    ) : (
                      "Find pages"
                    )}
                  </Button>
                ) : (
                  <Button
                    type="button"
                    disabled={submitting || !url.trim()}
                    onClick={() => startScrape()}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Starting…
                      </>
                    ) : (
                      "Start scrape"
                    )}
                  </Button>
                )}
              </div>
            </div>
          ) : (
            <div className="flex min-h-0 flex-1 flex-col gap-3 py-2">
              <div className="flex flex-wrap items-center gap-2 text-sm">
                <span className="text-gray-600">
                  {selectedUrls.size} selected · {candidates.length} candidates
                </span>
                <Button type="button" size="sm" variant="outline" onClick={selectRecommended}>
                  Recommended
                </Button>
                <Button type="button" size="sm" variant="outline" onClick={selectAllPageLinks}>
                  All links + sitemap
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setSelectedUrls(new Set())}
                >
                  Clear
                </Button>
              </div>
              <div className="min-h-0 max-h-[50vh] flex-1 overflow-auto rounded-md border border-gray-200">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10" />
                      <TableHead>Page</TableHead>
                      <TableHead>Type</TableHead>
                      <TableHead>Source</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {candidates.map((row) => {
                      const checked = selectedUrls.has(row.url);
                      return (
                        <TableRow key={row.url}>
                          <TableCell>
                            <Checkbox
                              checked={checked}
                              onCheckedChange={(v) => toggleUrl(row.url, Boolean(v))}
                            />
                          </TableCell>
                          <TableCell className="max-w-[320px]">
                            <div className="truncate text-sm font-medium">
                              {row.label || pathOf(row.url)}
                            </div>
                            <div className="truncate text-xs text-gray-500" title={row.url}>
                              {pathOf(row.url)}
                            </div>
                          </TableCell>
                          <TableCell>
                            <Badge variant="secondary">{row.suggested_type || "unknown"}</Badge>
                            {row.recommended ? (
                              <span className="ml-1 text-xs text-emerald-700">rec</span>
                            ) : null}
                          </TableCell>
                          <TableCell className="text-xs text-gray-500">
                            {sourceLabel(row.source)}
                            {row.in_sitemap && row.source === "page_link" ? (
                              <span className="ml-1 text-emerald-700">✓</span>
                            ) : null}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
              <div className="flex justify-between gap-2 pt-1">
                <Button type="button" variant="outline" onClick={() => setStep("url")}>
                  Back
                </Button>
                <div className="flex gap-2">
                  <Button type="button" variant="outline" onClick={() => handleOpenChange(false)}>
                    Cancel
                  </Button>
                  <Button
                    type="button"
                    disabled={submitting || selectedUrls.size === 0}
                    onClick={startScrape}
                  >
                    {submitting ? (
                      <>
                        <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                        Starting…
                      </>
                    ) : (
                      `Scrape ${selectedUrls.size} page${selectedUrls.size === 1 ? "" : "s"}`
                    )}
                  </Button>
                </div>
              </div>
            </div>
          )}
        </DialogContent>
      </Dialog>

      <DeleteDialog
        open={Boolean(deleteJob)}
        onOpenChange={(v) => !v && setDeleteJob(null)}
        onConfirm={confirmDelete}
        isLoading={deleting}
        title="Delete scrape?"
        description={
          deleteJob
            ? `Delete scrape for ${deleteJob.seed_url}? Pages and extracted entities will be removed.`
            : ""
        }
      />
    </PlatformLayout>
  );
}

export default function SiteScrapesPageWrapper() {
  return (
    <PlatformRouteGuard>
      <SiteScrapesPage />
    </PlatformRouteGuard>
  );
}
