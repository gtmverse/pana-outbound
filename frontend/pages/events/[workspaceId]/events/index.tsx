// @ts-nocheck
import { useState, useEffect, useCallback } from "react";
import { useRouter } from "next/router";
import MainLayout from "@/components/main-layout";
import { SectionLoader } from "@/components/ui/loader";
import { listEvents } from "@/lib/eventsService";
import apiClient from "@/lib/apiClient";
import useSWR from "swr";
import { useHeader } from "@/lib/HeaderContext";
import {
  HiOutlineCalendarDays,
  HiOutlineFunnel,
  HiOutlineMagnifyingGlass,
  HiOutlineSquares2X2,
  HiOutlineViewColumns,
} from "react-icons/hi2";
import { ChevronDown, Table as TableIcon, X } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSub,
  DropdownMenuPortal,
  DropdownMenuSubTrigger,
  DropdownMenuSubContent,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import ListView from "@/components/events/list-view";
import CardView from "@/components/events/card-view";
import EventsTableView from "@/components/events/table-view";
import { CreateEventTrigger } from "@/components/events/create-event-trigger";
import { EventsReports } from "@/components/events/EventsReports";
import { ModuleReportAccessDenied } from "@/components/reports/module-report-access-denied";
import { mergeShallowQuery } from "@/lib/workspacePath";
import { usePermissions } from "@/lib/permissions";
import { objectivesFromApi } from "@/lib/eventGoals";
import { cn } from "@/lib/utils";
import { SortDropdown } from "@/components/ui/sort-dropdown";
import { useListOrdering } from "@/hooks/useListOrdering";
import { parseOrdering } from "@/lib/list-ordering";
import {
  DEFAULT_EVENTS_ORDERING,
  EVENTS_ASC_FIRST_FIELDS,
  EVENTS_SORT_OPTIONS,
} from "@/lib/events-sort-options";

/** Read filter/search/view state from URL query params with safe defaults. */
function parseQuery(query) {
  const segmentRaw = typeof query.segment === "string" ? query.segment : "all";
  const segment =
    segmentRaw === "active"
      ? "active"
      : segmentRaw === "completed"
        ? "completed"
        : segmentRaw === "reports"
          ? "reports"
          : "all";
  return {
    search: typeof query.search === "string" ? query.search : "",
    segment,
    objective: typeof query.objective === "string" ? query.objective : "all",
    event_type:
      typeof query.event_type === "string" ? query.event_type : "all",
    category: typeof query.category === "string" ? query.category : "all",
    team_id: typeof query.team_id === "string" ? query.team_id : "all",
    participation:
      query.participation === "owned" || query.participation === "sponsored"
        ? query.participation
        : "all",
    ordering:
      typeof query.ordering === "string" ? query.ordering : DEFAULT_EVENTS_ORDERING,
    view:
      query.view === "list"
        ? "list"
        : query.view === "table"
          ? "table"
          : "card",
  };
}

const TOOLBAR_BTN =
  "inline-flex h-9 items-center gap-1.5 rounded-md border border-[#e5e7eb] bg-white px-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50 hover:text-gray-900";

const EVENTS_ORDERING_OPTIONS = {
  defaultOrdering: DEFAULT_EVENTS_ORDERING,
  ascFirstFields: EVENTS_ASC_FIRST_FIELDS,
  defaultNewFieldDirection: "desc" as const,
};

function getEventSortPrimitive(event, field) {
  if (!event) return null;
  const v = event[field];
  if (field === "created_at" || field === "start_date") {
    if (!v) return null;
    const t = new Date(v).getTime();
    return Number.isFinite(t) ? t : null;
  }
  if (field === "name") {
    return String(v ?? "").toLowerCase();
  }
  if (field === "actual_leads") {
    return Number(event.actual_leads ?? 0) || 0;
  }
  if (field === "effective_allocated_budget") {
    return Number(event.effective_allocated_budget ?? event.allocated_budget ?? 0) || 0;
  }
  if (field === "roi") {
    return Number(event.roi ?? 0) || 0;
  }
  // Fallback numeric sort
  return typeof v === "number" ? v : Number(v ?? 0) || 0;
}

function sortEvents(events, ordering) {
  const { sortField, sortDirection } = parseOrdering(
    ordering,
    DEFAULT_EVENTS_ORDERING,
  );
  const desc = sortDirection === "desc";

  const safeList = Array.isArray(events) ? [...events] : [];

  safeList.sort((a, b) => {
    const aVal = getEventSortPrimitive(a, sortField);
    const bVal = getEventSortPrimitive(b, sortField);

    // Nulls last in both directions.
    if (aVal == null && bVal == null) return 0;
    if (aVal == null) return 1;
    if (bVal == null) return -1;

    if (typeof aVal === "string" && typeof bVal === "string") {
      return desc ? bVal.localeCompare(aVal) : aVal.localeCompare(bVal);
    }

    const diff = Number(aVal) - Number(bVal);
    return desc ? -diff : diff;
  });

  return safeList;
}

export default function EventsList() {
  const router = useRouter();
  const { setActions, clearHeader } = useHeader();
  const [events, setEvents] = useState([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const parsed = router.isReady ? parseQuery(router.query) : parseQuery({});
  const search = parsed.search;
  const segment = parsed.segment;
  const filters = {
    objective: parsed.objective,
    event_type: parsed.event_type,
    category: parsed.category,
    team_id: parsed.team_id,
    participation: parsed.participation,
  };
  const viewMode = parsed.view;
  const ordering = parsed.ordering;

  const pushQuery = useCallback(
    (patch) => {
      if (!router.isReady) return;
      const current = parseQuery(router.query);
      const next = { ...current, ...patch };
      const qs = {};
      if (next.search) qs.search = next.search;
      if (next.segment === "all") qs.segment = "all";
      else if (next.segment === "active") qs.segment = "active";
      else if (next.segment === "completed") qs.segment = "completed";
      else if (next.segment === "reports") qs.segment = "reports";
      if (next.objective !== "all") qs.objective = next.objective;
      if (next.event_type !== "all") qs.event_type = next.event_type;
      if (next.category !== "all") qs.category = next.category;
      if (next.team_id !== "all") qs.team_id = next.team_id;
      if (next.participation !== "all") qs.participation = next.participation;
      if (next.ordering && next.ordering !== DEFAULT_EVENTS_ORDERING) {
        qs.ordering = next.ordering;
      }
      if (next.view !== "card") qs.view = next.view;
      router.push(
        {
          pathname: router.pathname,
          query: mergeShallowQuery(router.pathname, router.query, qs),
        },
        undefined,
        { shallow: true },
      );
    },
    [router],
  );

  const handleOrderingChange = useCallback(
    (nextOrdering: string) => {
      pushQuery({ ordering: nextOrdering });
    },
    [pushQuery],
  );

  const { sortField, sortDirection, handleSortClick } = useListOrdering(
    ordering,
    handleOrderingChange,
    EVENTS_ORDERING_OPTIONS,
  );

  const setViewMode = (value) => pushQuery({ view: value });
  const handleFilterChange = (key, value) => pushQuery({ [key]: value });
  const clearFilters = () => {
    if (!router.isReady) return;
    setSearchInput("");
    router.push(
      {
        pathname: router.pathname,
        query: mergeShallowQuery(router.pathname, router.query, {}),
      },
      undefined,
      { shallow: true },
    );
  };

  const [searchInput, setSearchInput] = useState(search);
  useEffect(() => {
    setSearchInput(search);
  }, [search]);

  const [debouncedSearch, setDebouncedSearch] = useState(search);
  useEffect(() => {
    if (segment === "reports") return;
    const timer = setTimeout(() => {
      setDebouncedSearch(searchInput);
      pushQuery({ search: searchInput });
    }, 500);
    return () => clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [searchInput, segment]);

  const { data: userData, isLoading: userLoading } = useSWR("user-profile", () =>
    apiClient.getMe(),
  );
  const workspaceId = userData?.active_workspace?.id;

  const { canCreate, canDelete, canView, canEdit } = usePermissions(workspaceId);

  const permissions = {
    canCreate: canCreate("event"),
    canEdit: canEdit("event"),
    canDelete: canDelete("event"),
    canView: canView("event"),
  };

  useEffect(() => {
    if (!workspaceId) return;
    if (permissions.canCreate) {
      setActions(
        <CreateEventTrigger workspaceId={workspaceId} size="sm" className="gap-1.5">
          Create event
        </CreateEventTrigger>,
      );
    } else {
      setActions(null);
    }
    return () => setActions(null);
  }, [workspaceId, permissions.canCreate, setActions]);

  useEffect(() => {
    return () => clearHeader();
  }, [clearHeader]);

  const { data: objectivesRaw } = useSWR(
    workspaceId ? `objectives-${workspaceId}` : null,
    () => apiClient.fetch(`/v1/${workspaceId}/event-objectives/`),
  );
  const objectivesList = objectivesFromApi(objectivesRaw);

  const { data: eventTypes } = useSWR(
    workspaceId ? `event-types-${workspaceId}` : null,
    () => apiClient.getEventTypes(workspaceId),
  );
  const eventTypesList = Array.isArray(eventTypes)
    ? eventTypes
    : eventTypes?.results || [];

  const { data: categoriesRaw } = useSWR(
    workspaceId ? `event-categories-${workspaceId}` : null,
    () => apiClient.getCategories(workspaceId),
  );
  const categoriesList = Array.isArray(categoriesRaw)
    ? categoriesRaw
    : categoriesRaw?.results || [];

  const { data: teamsRaw } = useSWR(
    workspaceId ? `event-teams-${workspaceId}` : null,
    () => apiClient.listTeams(workspaceId),
  );
  const teamsList = Array.isArray(teamsRaw)
    ? teamsRaw
    : teamsRaw?.results || [];

  useEffect(() => {
    if (userLoading) return;
    if (segment === "reports") {
      setLoading(false);
      return;
    }

    if (!workspaceId) {
      setEvents([]);
      setLoading(false);
      return;
    }

    fetchEvents();
  }, [
    userLoading,
    workspaceId,
    debouncedSearch,
    segment,
    filters.objective,
    filters.event_type,
    filters.category,
    filters.team_id,
    filters.participation,
  ]);

  async function fetchEvents() {
    try {
      setLoading(true);
      const query = {
        search: debouncedSearch,
        segment,
        ...filters,
      };
      let data;
      try {
        data = await listEvents(workspaceId, query);
      } catch (error) {
        // A backend restart or blip (5xx / network) usually clears on retry.
        const status = (error as { status?: number })?.status;
        if (status && status < 500) throw error;
        await new Promise((resolve) => setTimeout(resolve, 800));
        data = await listEvents(workspaceId, query);
      }
      setLoadError(null);
      if (Array.isArray(data)) {
        setEvents(data);
      } else if (data.results) {
        setEvents(data.results);
      } else {
        setEvents([]);
      }
    } catch (error) {
      console.warn("Failed to fetch events", error);
      setEvents([]);
      setLoadError(
        (error as Error)?.message || "Couldn't load events. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }

  const activeFilterCount = Object.values(filters).filter(
    (v) => v !== "all",
  ).length;
  const hasActiveFilters =
    activeFilterCount > 0 || search !== "";

  const isReportsTab = segment === "reports";
  const sortedEvents = sortEvents(events, ordering);

  return (
    <div className="flex min-h-[calc(100vh-3.5rem)] w-full flex-col bg-white">
      <div
        className={cn(
          "mx-auto flex w-full flex-1 flex-col py-4",
          isReportsTab || viewMode === "table"
            ? "px-4 lg:px-6"
            : "max-w-7xl px-5",
        )}
      >
        {/* List controls — segment tabs live in the top header (like Expenses). */}
        {!isReportsTab ? (
          <div className="mb-4 flex flex-col gap-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="relative min-w-[200px] w-full sm:w-72 sm:max-w-xs">
              <HiOutlineMagnifyingGlass
                className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400"
                aria-hidden
              />
              <input
                type="search"
                placeholder="Search events…"
                value={searchInput}
                onChange={(e) => setSearchInput(e.target.value)}
                autoComplete="off"
                className="h-9 w-full rounded-md border border-[#e5e7eb] bg-white pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-300 focus:outline-none focus:ring-1 focus:ring-gray-200"
              />
            </div>

              <div className="flex flex-wrap items-center justify-end gap-2">
                <SortDropdown
                  ordering={ordering}
                  options={EVENTS_SORT_OPTIONS}
                  onOrderingChange={handleOrderingChange}
                />

                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" className={TOOLBAR_BTN}>
                      {viewMode === "card" ? (
                        <HiOutlineSquares2X2 className="h-4 w-4 text-gray-500" />
                      ) : viewMode === "table" ? (
                        <TableIcon className="h-4 w-4 text-gray-500" />
                      ) : (
                        <HiOutlineViewColumns className="h-4 w-4 text-gray-500" />
                      )}
                      {viewMode === "card" ? "Grid" : viewMode === "table" ? "Table" : "List"}
                      <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-44 p-1">
                    <DropdownMenuItem
                      onSelect={() => setViewMode("card")}
                      className={cn(
                        viewMode === "card" && "bg-gray-100 font-medium",
                      )}
                    >
                      <HiOutlineSquares2X2 className="mr-2 h-4 w-4" />
                      Grid
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => setViewMode("table")}
                      className={cn(
                        viewMode === "table" && "bg-gray-100 font-medium",
                      )}
                    >
                      <TableIcon className="mr-2 h-4 w-4" />
                      Table
                    </DropdownMenuItem>
                    <DropdownMenuItem
                      onSelect={() => setViewMode("list")}
                      className={cn(
                        viewMode === "list" && "bg-gray-100 font-medium",
                      )}
                    >
                      <HiOutlineViewColumns className="mr-2 h-4 w-4" />
                      List
                    </DropdownMenuItem>
                  </DropdownMenuContent>
                </DropdownMenu>
                <DropdownMenu>
                  <DropdownMenuTrigger asChild>
                    <button type="button" className={TOOLBAR_BTN}>
                      <HiOutlineFunnel className="h-4 w-4 text-gray-500" />
                      Filters
                      {activeFilterCount > 0 && (
                        <span className="flex h-4 min-w-4 items-center justify-center rounded-full bg-gray-900 px-1 text-[10px] font-semibold text-white">
                          {activeFilterCount}
                        </span>
                      )}
                      <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
                    </button>
                  </DropdownMenuTrigger>
                  <DropdownMenuContent align="end" className="w-64 p-2">
                <DropdownMenuLabel className="px-2 py-1.5 text-xs font-medium text-gray-500">
                  Event filters
                </DropdownMenuLabel>

                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>Participation</DropdownMenuSubTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuSubContent className="w-56">
                      <DropdownMenuItem
                        onSelect={() =>
                          handleFilterChange("participation", "all")
                        }
                      >
                        All events
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() =>
                          handleFilterChange("participation", "owned")
                        }
                      >
                        Owned
                      </DropdownMenuItem>
                      <DropdownMenuItem
                        onSelect={() =>
                          handleFilterChange("participation", "sponsored")
                        }
                      >
                        Sponsored
                      </DropdownMenuItem>
                    </DropdownMenuSubContent>
                  </DropdownMenuPortal>
                </DropdownMenuSub>

                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>Objective</DropdownMenuSubTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuSubContent className="max-h-64 w-56 overflow-y-auto">
                      <DropdownMenuItem
                        onSelect={() => handleFilterChange("objective", "all")}
                      >
                        All objectives
                      </DropdownMenuItem>
                      {objectivesList.map((o) => (
                        <DropdownMenuItem
                          key={o.id}
                          onSelect={() =>
                            handleFilterChange("objective", o.key)
                          }
                        >
                          <div className="flex items-center gap-2">
                            {o.color ? (
                              <div
                                className="h-2 w-2 rounded-full"
                                style={{ backgroundColor: o.color }}
                              />
                            ) : null}
                            {o.name}
                          </div>
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuPortal>
                </DropdownMenuSub>

                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>Event type</DropdownMenuSubTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuSubContent className="max-h-64 w-56 overflow-y-auto">
                      <DropdownMenuItem
                        onSelect={() =>
                          handleFilterChange("event_type", "all")
                        }
                      >
                        All types
                      </DropdownMenuItem>
                      {eventTypesList.map((t) => (
                        <DropdownMenuItem
                          key={t.type_id}
                          onSelect={() =>
                            handleFilterChange("event_type", t.type_id)
                          }
                        >
                          {t.name}
                        </DropdownMenuItem>
                      ))}
                    </DropdownMenuSubContent>
                  </DropdownMenuPortal>
                </DropdownMenuSub>

                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>Category</DropdownMenuSubTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuSubContent className="max-h-64 w-56 overflow-y-auto">
                      <DropdownMenuItem
                        onSelect={() => handleFilterChange("category", "all")}
                      >
                        All categories
                      </DropdownMenuItem>
                      {categoriesList.map((c) => {
                        const id = String(c.id ?? c.category_id ?? "");
                        if (!id) return null;
                        return (
                          <DropdownMenuItem
                            key={id}
                            onSelect={() => handleFilterChange("category", id)}
                          >
                            {c.name || c.title || "Category"}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuSubContent>
                  </DropdownMenuPortal>
                </DropdownMenuSub>

                <DropdownMenuSub>
                  <DropdownMenuSubTrigger>Team</DropdownMenuSubTrigger>
                  <DropdownMenuPortal>
                    <DropdownMenuSubContent className="max-h-64 w-56 overflow-y-auto">
                      <DropdownMenuItem
                        onSelect={() => handleFilterChange("team_id", "all")}
                      >
                        All teams
                      </DropdownMenuItem>
                      {teamsList.map((t) => {
                        const id = String(t.team_id ?? t.id ?? "");
                        if (!id) return null;
                        return (
                          <DropdownMenuItem
                            key={id}
                            onSelect={() => handleFilterChange("team_id", id)}
                          >
                            {t.name || t.team_name || "Team"}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuSubContent>
                  </DropdownMenuPortal>
                </DropdownMenuSub>

                {hasActiveFilters && (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem
                      onSelect={clearFilters}
                      className="justify-center text-red-600 focus:bg-red-50 focus:text-red-600"
                    >
                      Clear all filters
                    </DropdownMenuItem>
                  </>
                )}
                  </DropdownMenuContent>
                </DropdownMenu>
              </div>
            </div>
          </div>
        ) : null}

        {isReportsTab && workspaceId ? (
          permissions.canView ? (
            <EventsReports workspaceId={workspaceId} />
          ) : (
            <ModuleReportAccessDenied moduleLabel="event reports" />
          )
        ) : (
          <>
        {!isReportsTab && hasActiveFilters && (
          <div className="mb-4 flex flex-wrap items-center gap-2">
            {Object.entries(filters).map(([key, value]) => {
              if (value === "all") return null;

              let displayValue = value;
              let filterLabel = "Filter";
              if (key === "objective") {
                filterLabel = "Objective";
                displayValue =
                  objectivesList.find((o) => o.key === value)?.name ||
                  value;
              } else if (key === "event_type") {
                filterLabel = "Type";
                displayValue =
                  eventTypesList.find((t) => t.type_id === value)?.name ||
                  value;
              } else if (key === "category") {
                filterLabel = "Category";
                displayValue =
                  categoriesList.find((c) => String(c.id ?? c.category_id) === value)
                    ?.name ||
                  categoriesList.find((c) => String(c.id ?? c.category_id) === value)
                    ?.title ||
                  value;
              } else if (key === "team_id") {
                filterLabel = "Team";
                displayValue =
                  teamsList.find((t) => String(t.team_id ?? t.id) === value)
                    ?.name ||
                  teamsList.find((t) => String(t.team_id ?? t.id) === value)
                    ?.team_name ||
                  value;
              } else if (key === "participation") {
                filterLabel = "Participation";
                displayValue =
                  value === "owned"
                    ? "Owned"
                    : value === "sponsored"
                      ? "Sponsored"
                      : value;
              }

              return (
                <button
                  key={key}
                  type="button"
                  onClick={() => handleFilterChange(key, "all")}
                  className="inline-flex items-center gap-1.5 rounded-md border border-[#e5e7eb] bg-gray-50 px-2 py-1 text-xs text-gray-600 transition-colors hover:bg-gray-100"
                >
                  <span className="text-gray-400">{filterLabel}:</span>
                  <span className="font-medium text-gray-800">
                    {displayValue}
                  </span>
                  <X className="h-3 w-3 text-gray-400" />
                </button>
              );
            })}

            {search && (
              <button
                type="button"
                onClick={() => {
                  setSearchInput("");
                  pushQuery({ search: "" });
                }}
                className="inline-flex items-center gap-1.5 rounded-md border border-[#e5e7eb] bg-gray-50 px-2 py-1 text-xs text-gray-600 transition-colors hover:bg-gray-100"
              >
                <HiOutlineMagnifyingGlass className="h-3 w-3 text-gray-400" />
                <span className="font-medium">&quot;{search}&quot;</span>
                <X className="h-3 w-3 text-gray-400" />
              </button>
            )}

            <button
              type="button"
              onClick={clearFilters}
              className="text-xs font-medium text-gray-500 transition-colors hover:text-gray-800"
            >
              Clear all
            </button>
          </div>
        )}

        {loading || userLoading ? (
          <div className="flex flex-1 items-center justify-center">
            <SectionLoader />
          </div>
        ) : loadError ? (
          <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
            <h3 className="mb-1 text-sm font-semibold text-gray-900">
              Couldn&apos;t load events
            </h3>
            <p className="mb-5 max-w-sm text-sm text-gray-500">{loadError}</p>
            <button
              type="button"
              onClick={() => fetchEvents()}
              className="h-9 rounded-md border border-gray-200 px-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
            >
              Retry
            </button>
          </div>
        ) : sortedEvents.length === 0 ? (
          <div className="flex flex-1 flex-col items-center justify-center px-4 text-center">
            <div className="mx-auto mb-4 flex h-14 w-14 items-center justify-center rounded-full bg-gray-100">
              <HiOutlineCalendarDays className="h-7 w-7 text-gray-400" />
            </div>
            <h3 className="mb-1 text-sm font-semibold text-gray-900">
              No events found
            </h3>
            <p className="max-w-sm text-sm text-gray-500">
              {hasActiveFilters
                ? "Try adjusting your search or filters."
                : "Events you create show up here."}
            </p>
          </div>
        ) : viewMode === "table" ? (
          <EventsTableView
            events={sortedEvents}
            workspaceId={workspaceId}
            permissions={permissions}
            onDeleteSuccess={fetchEvents}
            sortField={sortField}
            sortDirection={sortDirection}
            onSort={handleSortClick}
          />
        ) : viewMode === "list" ? (
          <ListView
            events={sortedEvents}
            workspaceId={workspaceId}
            onDeleteSuccess={fetchEvents}
            permissions={permissions}
          />
        ) : (
          <CardView
            events={sortedEvents}
            workspaceId={workspaceId}
            onDeleteSuccess={fetchEvents}
            permissions={permissions}
          />
        )}
          </>
        )}
      </div>
    </div>
  );
}

EventsList.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
