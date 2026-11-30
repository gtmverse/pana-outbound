// @ts-nocheck
/**
 * List-mode audience for an email sequence:
 *  - AudienceSourcePicker: pick who matches (an event's leads, a Contacts view,
 *    or custom filters).
 *  - AudienceListTable: page through every match with Not added / In campaign
 *    / All tabs; selection persists across pages and "select all" can cover
 *    every not-added match, not just the visible page.
 */
import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import toast from "react-hot-toast";
import { CalendarDays, ListFilter, SlidersHorizontal, Trash2, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { InlineLoader } from "@/components/ui/loader";
import {
  SettingsEntityTableShell,
  SettingsEntityTableHead,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
} from "@/components/settings/settings-entity-ui";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import { SettingsListPagination } from "@/components/settings/settings-list-pagination";
import {
  DEFAULT_PAGE_SIZE,
  PAGE_SIZE_OPTIONS,
} from "@/components/ui/table-list-pagination";
import { CampaignAudienceFilter } from "@/components/email-campaigns/CampaignAudienceFilter";
import { apiClient } from "@/lib/apiClient";
import { cn } from "@/lib/utils";

/** Lead ids sent per enroll request when adding a large manual selection. */
const ENROLL_CHUNK_SIZE = 500;

/* ------------------------------------------------------------------ */
/* Who matches                                                         */
/* ------------------------------------------------------------------ */

const SOURCES = [
  { id: "event", label: "Event", icon: CalendarDays, hint: "Everyone captured at an event" },
  { id: "view", label: "Contacts view", icon: ListFilter, hint: "A saved Contacts list" },
  { id: "custom", label: "Custom filters", icon: SlidersHorizontal, hint: "Status, source, lifecycle…" },
];

/** Keys that control campaign behaviour, not who matches. */
const BEHAVIOUR_KEYS = ["exit_on_registration", "audience_sync"];

function behaviourKeys(conditions = {}) {
  const out = {};
  for (const key of BEHAVIOUR_KEYS) {
    if (key in conditions) out[key] = conditions[key];
  }
  return out;
}

export function audienceSourceOf(conditions = {}) {
  if (["event", "view", "custom"].includes(conditions.audience_source)) {
    return conditions.audience_source;
  }
  // Campaigns saved before the source picker existed.
  if (conditions.view_id) return "view";
  const filterKeys = Object.keys(conditions).filter(
    (k) => !BEHAVIOUR_KEYS.includes(k) && k !== "view_title" && k !== "audience_source",
  );
  if (filterKeys.length === 0) return "view";
  return "custom";
}

export function AudienceSourcePicker({
  conditions,
  onChange,
  events = [],
  statuses = [],
  workspaceId,
  userId,
  disabled = false,
}) {
  const [source, setSource] = useState(() => audienceSourceOf(conditions));

  // Follow the saved conditions (e.g. another tab or a reload changed them).
  const savedSource = audienceSourceOf(conditions);
  useEffect(() => {
    setSource(savedSource);
  }, [savedSource]);

  const sortedEvents = useMemo(
    () =>
      [...events].sort((a, b) =>
        String(b.start_date || "").localeCompare(String(a.start_date || "")),
      ),
    [events],
  );

  const pickEvent = (eventId) => {
    const ev = events.find((e) => String(e.id) === String(eventId));
    onChange({
      ...behaviourKeys(conditions),
      // Picking an event means "everyone from it": keep adding new leads
      // captured there while Active. The switch below can turn this off.
      audience_sync: true,
      audience_source: "event",
      event_id: String(eventId),
      view_title: ev?.name ? `Event: ${ev.name}` : "Event",
    });
  };

  const switchSource = (next) => {
    if (disabled || next === source) return;
    setSource(next);
    if (next === "event") {
      // Saved once an event is chosen; nothing to filter on until then.
      return;
    }
    const base = behaviourKeys(conditions);
    if (next === "view") {
      // CampaignAudienceFilter (viewsOnly) fills in the default view.
      onChange({ ...base, audience_source: "view" });
      return;
    }
    onChange({ ...base, audience_source: "custom", view_title: "Custom filters" });
  };

  return (
    <div className="space-y-3">
      <div
        className="grid gap-2 sm:grid-cols-3"
        role="radiogroup"
        aria-label="Who matches"
      >
        {SOURCES.map((s) => {
          const Icon = s.icon;
          const active = source === s.id;
          return (
            <button
              key={s.id}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => switchSource(s.id)}
              className={cn(
                "flex items-start gap-2.5 rounded-lg border px-3 py-2.5 text-left transition-colors",
                "disabled:cursor-not-allowed disabled:opacity-60",
                active
                  ? "border-primary bg-primary/5 ring-1 ring-primary/30"
                  : "hover:bg-muted/50",
              )}
            >
              <Icon
                className={cn(
                  "mt-0.5 h-4 w-4 shrink-0",
                  active ? "text-primary" : "text-muted-foreground",
                )}
              />
              <span className="min-w-0">
                <span className="block text-sm font-medium">{s.label}</span>
                <span className="block text-xs text-muted-foreground">{s.hint}</span>
              </span>
            </button>
          );
        })}
      </div>

      {source === "event" ? (
        <div className="max-w-md space-y-1.5">
          <Label htmlFor="audience-event">Event</Label>
          <Select
            value={conditions.audience_source === "event" ? String(conditions.event_id || "") : ""}
            onValueChange={pickEvent}
            disabled={disabled}
          >
            <SelectTrigger id="audience-event">
              <SelectValue placeholder="Select an event" />
            </SelectTrigger>
            <SelectContent className="max-h-72">
              {sortedEvents.length === 0 ? (
                <div className="px-3 py-2 text-sm text-muted-foreground">No events yet</div>
              ) : (
                sortedEvents.map((ev) => (
                  <SelectItem key={ev.id} value={String(ev.id)}>
                    {ev.name || "Untitled event"}
                  </SelectItem>
                ))
              )}
            </SelectContent>
          </Select>
          <p className="text-xs text-muted-foreground">
            Every lead captured at this event, including ones linked to it later.
          </p>
        </div>
      ) : null}

      {source === "view" ? (
        <CampaignAudienceFilter
          value={conditions}
          onChange={(next) =>
            onChange({ ...next, ...behaviourKeys(conditions), audience_source: "view" })
          }
          events={events}
          statuses={statuses}
          hideConsent
          workspaceId={workspaceId}
          userId={userId}
          disabled={disabled}
          viewsOnly
        />
      ) : null}

      {source === "custom" ? (
        <CampaignAudienceFilter
          value={conditions}
          onChange={(next) =>
            onChange({ ...next, ...behaviourKeys(conditions), audience_source: "custom" })
          }
          events={events}
          statuses={statuses}
          hideConsent
          workspaceId={workspaceId}
          userId={userId}
          disabled={disabled}
          prioritizeViews={false}
        />
      ) : null}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* Audience table                                                      */
/* ------------------------------------------------------------------ */

function statusBadge(status) {
  return (
    <span
      className={cn(
        "rounded-full px-2 py-0.5 text-[11px] font-medium capitalize",
        status === "active" && "bg-emerald-50 text-emerald-700",
        status === "replied" && "bg-sky-50 text-sky-700",
        status === "bounced" && "bg-red-50 text-red-700",
        !["active", "replied", "bounced"].includes(status) && "bg-muted text-muted-foreground",
      )}
    >
      {status || "—"}
    </span>
  );
}

function toggleInSet(setter, id, checked) {
  setter((prev) => {
    const next = new Set(prev);
    if (checked) next.add(id);
    else next.delete(id);
    return next;
  });
}

export function AudienceListTable({
  workspaceId,
  sequence,
  canManage,
  requireConsent,
  enrolledTotal = 0,
  enrollingAll = false,
  onEnrollAll,
  onEnrollSelected,
  onRemoveEnrollments,
  onIncludeWithoutConsent = null,
}) {
  const sequenceId = sequence?.id;
  const conditionsKey = JSON.stringify(sequence?.trigger_conditions || {});
  const [tab, setTab] = useState("not_added");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [addIds, setAddIds] = useState(() => new Set());
  const [removeIds, setRemoveIds] = useState(() => new Set());
  const [allMatching, setAllMatching] = useState(false);
  const [adding, setAdding] = useState(false);
  const [removing, setRemoving] = useState(false);

  // New audience → start over.
  useEffect(() => {
    setPage(1);
    setAddIds(new Set());
    setRemoveIds(new Set());
    setAllMatching(false);
  }, [sequenceId, conditionsKey, requireConsent]);

  useEffect(() => {
    setPage(1);
  }, [tab]);

  const offset = (page - 1) * pageSize;

  // Keys start with "seq-audience-preview" + sequence id so the panel's
  // enrollment-cache refresh reloads them after any add/remove.
  const { data: countsData, isLoading: loadingCounts } = useSWR(
    workspaceId && sequenceId
      ? ["seq-audience-preview", workspaceId, sequenceId, conditionsKey, requireConsent, "counts"]
      : null,
    () =>
      apiClient.previewSequenceAudience(workspaceId, sequenceId, {
        sample_size: 1,
        require_consent: requireConsent,
      }),
    { keepPreviousData: true },
  );
  const counts = countsData?.counts || {
    all: countsData?.count ?? 0,
    added: 0,
    not_added: countsData?.count ?? 0,
  };

  const hiddenByConsent = Number(countsData?.hidden_by_consent) || 0;

  const isEnrolledTab = tab === "added";
  const { data: pageData, isLoading: loadingPage, isValidating } = useSWR(
    workspaceId && sequenceId
      ? isEnrolledTab
        ? ["seq-audience-preview", workspaceId, sequenceId, "enrolled", page, pageSize]
        : ["seq-audience-preview", workspaceId, sequenceId, conditionsKey, requireConsent, tab, page, pageSize]
      : null,
    () =>
      isEnrolledTab
        ? apiClient.getSequenceEnrollments(workspaceId, sequenceId, {
            limit: pageSize,
            offset,
          })
        : apiClient.previewSequenceAudience(workspaceId, sequenceId, {
            sample_size: pageSize,
            offset,
            require_consent: requireConsent,
            membership: tab,
          }),
    { keepPreviousData: true },
  );

  // keepPreviousData can hand back the last tab's response for a moment.
  const pageMatchesTab = Boolean(
    pageData &&
      (isEnrolledTab
        ? !("sample" in pageData)
        : "sample" in pageData && (pageData.membership ?? tab) === tab),
  );

  // One row shape for both sources: { id (lead), name, email, company, enrollment }.
  const rows = useMemo(() => {
    if (!pageData || !pageMatchesTab) return [];
    if (isEnrolledTab) {
      const list = Array.isArray(pageData) ? pageData : pageData.results || [];
      return list.map((e) => ({
        id: String(e.lead),
        name: e.lead_name,
        email: e.lead_email,
        company: e.lead_company || "",
        enrollment: { id: String(e.id), status: e.status, current_step_order: e.current_step_order },
      }));
    }
    return (pageData.sample || []).map((lead) => ({
      id: String(lead.id),
      name: lead.display_name,
      email: lead.email,
      company: lead.company,
      enrollment: lead.enrollment
        ? { ...lead.enrollment, id: String(lead.enrollment.id) }
        : null,
    }));
  }, [pageData, isEnrolledTab, pageMatchesTab]);

  const tabTotal = isEnrolledTab
    ? Number((pageMatchesTab && pageData?.total) ?? enrolledTotal ?? 0)
    : Number(
        (pageMatchesTab ? pageData?.count : null) ??
          (tab === "all" ? counts.all : counts.not_added),
      );
  const totalPages = Math.max(1, Math.ceil(tabTotal / pageSize));
  const notAddedTotal = counts.not_added ?? 0;
  const inCampaignTotal = Math.max(Number(enrolledTotal) || 0, counts.added ?? 0);

  const isRowChecked = (row) =>
    row.enrollment
      ? removeIds.has(row.enrollment.id)
      : allMatching || addIds.has(row.id);

  const toggleRow = (row, checked) => {
    if (row.enrollment) {
      toggleInSet(setRemoveIds, row.enrollment.id, checked);
      return;
    }
    if (allMatching) {
      // Leaving "all matching": keep this page selected minus the unticked row.
      setAllMatching(false);
      setAddIds(
        new Set(rows.filter((r) => !r.enrollment && r.id !== row.id).map((r) => r.id)),
      );
      return;
    }
    toggleInSet(setAddIds, row.id, checked);
  };

  const pageAllChecked = rows.length > 0 && rows.every(isRowChecked);
  const togglePage = (checked) => {
    if (!checked && allMatching) setAllMatching(false);
    for (const row of rows) {
      if (row.enrollment) toggleInSet(setRemoveIds, row.enrollment.id, checked);
      else if (!allMatching || !checked) toggleInSet(setAddIds, row.id, checked);
    }
  };

  const pageNotAddedIds = rows.filter((r) => !r.enrollment).map((r) => r.id);
  const pageFullySelectedForAdd =
    pageNotAddedIds.length > 0 && pageNotAddedIds.every((id) => addIds.has(id));
  const canOfferAllMatching =
    canManage &&
    !isEnrolledTab &&
    !allMatching &&
    pageFullySelectedForAdd &&
    notAddedTotal > addIds.size;

  const clearSelection = () => {
    setAllMatching(false);
    setAddIds(new Set());
    setRemoveIds(new Set());
  };

  const addSelected = async () => {
    if (!canManage) return;
    if (allMatching) {
      await onEnrollAll?.();
      clearSelection();
      return;
    }
    if (addIds.size === 0) return;
    setAdding(true);
    try {
      const ids = Array.from(addIds);
      let added = 0;
      let skipped = 0;
      for (let i = 0; i < ids.length; i += ENROLL_CHUNK_SIZE) {
        const result = await onEnrollSelected(ids.slice(i, i + ENROLL_CHUNK_SIZE));
        added += result?.added ?? 0;
        skipped += result?.skipped ?? 0;
      }
      if (added > 0) {
        toast.success(
          `Added ${added} lead${added === 1 ? "" : "s"}` +
            (skipped ? ` (${skipped} already in campaign or not eligible)` : ""),
        );
      } else {
        toast.error("Could not add (already in campaign, missing consent, or ineligible)");
      }
      setAddIds(new Set());
    } catch (err) {
      toast.error(err?.message || "Failed to add selected people");
    } finally {
      setAdding(false);
    }
  };

  const removeSelected = async () => {
    if (!canManage || removeIds.size === 0) return;
    setRemoving(true);
    try {
      await onRemoveEnrollments(Array.from(removeIds));
      setRemoveIds(new Set());
    } finally {
      setRemoving(false);
    }
  };

  const selectedAddCount = allMatching ? notAddedTotal : addIds.size;
  const busy = adding || removing || enrollingAll;
  const showLoader = !pageMatchesTab && (loadingPage || isValidating || !pageData);

  const tabs = [
    { id: "not_added", label: "Not added", count: notAddedTotal },
    { id: "added", label: "In campaign", count: inCampaignTotal },
    { id: "all", label: "All matches", count: counts.all ?? 0 },
  ];

  return (
    <div className="overflow-hidden rounded-lg border bg-card">
      {/* Summary + bulk actions */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b px-3 py-2.5">
        <div className="min-w-0">
          <p className="text-sm font-medium tabular-nums">
            {loadingCounts && !countsData ? "Counting matches…" : `${counts.all ?? 0} match this audience`}
          </p>
          <p className="text-xs text-muted-foreground tabular-nums">
            {inCampaignTotal} in campaign
            {notAddedTotal > 0 ? (
              <span className="text-amber-700"> · {notAddedTotal} not added yet</span>
            ) : counts.all ? (
              " · everyone is added"
            ) : null}
          </p>
        </div>
        {canManage ? (
          <div className="flex flex-wrap items-center gap-2">
            {removeIds.size > 0 ? (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                className="gap-1.5"
                onClick={removeSelected}
              >
                <Trash2 className="h-3.5 w-3.5" />
                {removing ? "Removing…" : `Remove (${removeIds.size})`}
              </Button>
            ) : null}
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={busy || selectedAddCount < 1}
              onClick={addSelected}
            >
              {adding || (allMatching && enrollingAll)
                ? "Adding…"
                : `Add selected (${selectedAddCount})`}
            </Button>
            <Button
              type="button"
              size="sm"
              disabled={busy || notAddedTotal < 1}
              onClick={async () => {
                await onEnrollAll?.();
                clearSelection();
              }}
            >
              {enrollingAll
                ? "Adding…"
                : notAddedTotal > 0
                  ? `Add all (${notAddedTotal})`
                  : "All added"}
            </Button>
          </div>
        ) : null}
      </div>

      {hiddenByConsent > 0 ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-amber-50 px-3 py-2 text-sm text-amber-900">
          <span>
            {hiddenByConsent === 1
              ? "1 more lead matches but"
              : `${hiddenByConsent} more leads match but`}{" "}
            {hiddenByConsent === 1 ? "hasn't" : "haven't"} given marketing consent, so{" "}
            {hiddenByConsent === 1 ? "it's" : "they're"} left out.
          </span>
          {canManage && onIncludeWithoutConsent ? (
            <button
              type="button"
              className="font-medium underline underline-offset-2 hover:no-underline"
              onClick={onIncludeWithoutConsent}
            >
              Include them
            </button>
          ) : null}
        </div>
      ) : null}

      {/* Tabs */}
      <div className="flex flex-wrap gap-1 border-b px-2 py-1.5" role="tablist">
        {tabs.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            onClick={() => setTab(t.id)}
            className={cn(
              "rounded-md px-2.5 py-1 text-sm font-medium transition-colors",
              tab === t.id
                ? "bg-primary/10 text-foreground"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            )}
          >
            {t.label}
            <span className="ml-1.5 text-xs tabular-nums text-muted-foreground">{t.count}</span>
          </button>
        ))}
      </div>

      {/* Selection banner */}
      {canManage && (allMatching || canOfferAllMatching || addIds.size > 0 || removeIds.size > 0) ? (
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-b bg-primary/5 px-3 py-2 text-sm">
          {allMatching ? (
            <span>
              All <strong className="tabular-nums">{notAddedTotal}</strong> not-added leads are
              selected.
            </span>
          ) : (
            <span className="tabular-nums">
              {addIds.size > 0 ? `${addIds.size} selected to add` : null}
              {addIds.size > 0 && removeIds.size > 0 ? " · " : null}
              {removeIds.size > 0 ? `${removeIds.size} selected to remove` : null}
            </span>
          )}
          {canOfferAllMatching ? (
            <button
              type="button"
              className="font-medium text-primary underline-offset-2 hover:underline"
              onClick={() => {
                setAllMatching(true);
                setAddIds(new Set());
              }}
            >
              Select all {notAddedTotal} not added
            </button>
          ) : null}
          <button
            type="button"
            className="ml-auto inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
            onClick={clearSelection}
          >
            <X className="h-3 w-3" />
            Clear selection
          </button>
        </div>
      ) : null}

      {/* Rows */}
      {showLoader ? (
        <div className="px-3 py-8">
          <InlineLoader />
        </div>
      ) : (
        <SettingsEntityTableShell className="rounded-none border-0 shadow-none">
          <TableHeader>
            <TableRow>
              {canManage ? (
                <SettingsEntityTableHead className="w-10">
                  <Checkbox
                    checked={pageAllChecked}
                    onCheckedChange={(checked) => togglePage(Boolean(checked))}
                    aria-label="Select everyone on this page"
                  />
                </SettingsEntityTableHead>
              ) : null}
              <SettingsEntityTableHead>Lead</SettingsEntityTableHead>
              <SettingsEntityTableHead>Company</SettingsEntityTableHead>
              <SettingsEntityTableHead>Status</SettingsEntityTableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {rows.length === 0 ? (
              <SettingsEntityEmptyRow
                colSpan={canManage ? 4 : 3}
                message={
                  tab === "not_added"
                    ? counts.all
                      ? "Everyone who matches is already in this campaign."
                      : "No leads match this audience."
                    : tab === "added"
                      ? "No one in this campaign yet."
                      : "No leads match this audience."
                }
              />
            ) : (
              rows.map((row) => (
                <TableRow key={`${row.id}-${row.enrollment?.id || ""}`}>
                  {canManage ? (
                    <SettingsEntityTableCell>
                      <Checkbox
                        checked={isRowChecked(row)}
                        onCheckedChange={(value) => toggleRow(row, Boolean(value))}
                        aria-label={`Select ${row.name || row.email || "lead"}`}
                      />
                    </SettingsEntityTableCell>
                  ) : null}
                  <SettingsEntityTableCell>
                    <div className="min-w-0">
                      <p className="truncate font-medium">{row.name || row.email || "—"}</p>
                      <p className="truncate text-xs text-muted-foreground">{row.email || ""}</p>
                    </div>
                  </SettingsEntityTableCell>
                  <SettingsEntityTableCell>{row.company || "—"}</SettingsEntityTableCell>
                  <SettingsEntityTableCell>
                    {row.enrollment ? (
                      <span className="flex items-center gap-1.5">
                        {statusBadge(row.enrollment.status)}
                        {row.enrollment.current_step_order ? (
                          <span className="text-xs text-muted-foreground">
                            Step {row.enrollment.current_step_order}
                          </span>
                        ) : null}
                      </span>
                    ) : (
                      <span className="rounded-full border border-dashed px-2 py-0.5 text-[11px] font-medium text-muted-foreground">
                        Not added
                      </span>
                    )}
                  </SettingsEntityTableCell>
                </TableRow>
              ))
            )}
          </TableBody>
        </SettingsEntityTableShell>
      )}

      {tabTotal > PAGE_SIZE_OPTIONS[0] ? (
        <div className="border-t px-3 py-2">
          <SettingsListPagination
            rangeStart={tabTotal === 0 ? 0 : offset + 1}
            rangeEnd={Math.min(offset + pageSize, tabTotal)}
            totalCount={tabTotal}
            currentPage={page}
            totalPages={totalPages}
            onPageChange={setPage}
            pageSize={pageSize}
            onPageSizeChange={(size) => {
              setPageSize(size);
              setPage(1);
            }}
            itemLabel="lead"
          />
        </div>
      ) : null}
    </div>
  );
}
