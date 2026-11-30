import { useState } from "react";
import useSWR from "swr";
import {
  Search,
  Filter,
  ChevronDown,
  Download,
  Upload,
  Check,
  MoreVertical,
  Pencil,
  Copy,
  Trash2,
  Loader2,
  User,
  CloudUpload,
  ScanLine,
  ArrowDownUp,
  Sparkles,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { UserAvatar } from "@/components/ui/user-avatar";
import apiClient from "@/lib/apiClient";
import { DEFAULT_LEADS_VIEW_LABEL } from "@/lib/leads-table-views";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { LeadsColumnSettingsPopover } from "@/components/leads/LeadsColumnSettingsPopover";
import { operatorNeedsValue } from "@/lib/filters/types";
import type { LeadCustomFieldFilterDefinition } from "@/lib/leads-custom-field-filters";
import { countActiveLeadFilterChips } from "@/lib/leads-active-filter-chips";
import { LEAD_SORT_OPTIONS } from "@/lib/leads-sort-options";
import { SortDropdown } from "@/components/ui/sort-dropdown";

interface LeadsToolbarProps {
  hasUnsavedViewChanges: boolean;
  /** Saving can't update the active view (built-in), so it creates a new one. */
  unsavedSaveCreatesNewView?: boolean;
  activeViewLabel: string;
  activeViewId: string;
  defaultViewId: string;
  /** Built-in predefined views (All Leads, Hot Leads, etc.). */
  predefinedViews?: { id: string; title: string }[];
  savedViews: any[];
  viewActionsId: string | null;
  setViewActionsId: (id: string | null) => void;
  onDiscardUnsavedViewChanges: () => void;
  onUnsavedViewSave: () => void;
  onApplyPredefinedView: (view: { id: string; title: string }) => void;
  onApplySavedView: (view: any) => void;
  onEditView: (viewId: string) => void;
  onDuplicateView: (view: any) => void;
  onDeleteView: (view: any) => void;
  columns: any[];
  workingColumnVisibility: Record<string, boolean>;
  workingColumnDisplayOrder: string[];
  workingColumnLabels?: Record<string, string>;
  onColumnVisibilityChange: (columnId: string, checked: boolean) => void;
  onColumnOrderChange: (nextOrder: string[]) => void;
  onColumnLabelChange: (columnId: string, label: string) => void;
  onSelectAllColumns: () => void;
  onDeselectAllColumns: () => void;
  onResetColumns: () => void;
  search: string;
  setSearch: (value: string) => void;
  ordering?: string;
  onOrderingChange?: (ordering: string) => void;
  onOpenImport: () => void;
  onOpenCardScan?: () => void;
  onExportSelected: () => void;
  onExportAllMatching: () => void;
  exporting?: boolean;
  totalLeadCount?: number;
  filters: Record<string, string>;
  filterableCustomFields?: LeadCustomFieldFilterDefinition[];
  industries: string[];
  hasActiveFilters: boolean;
  onFilterChange: (key: string, value: string) => void;
  onClearFilters: () => void;
  /** Active condition filters — used for the Filters badge count. */
  conditionFilters?: import("@/lib/filters/types").FilterCondition[];
  /** Opens / adds a condition filter row above the table. */
  onAddCondition?: () => void;
  /** Built-in “all rows” view label; prefer `listing_view_defaults.leads.label` from the API when loaded. */
  builtInViewLabel?: string;
  workspaceId: string;
  /** Sub-teams for “Sub-team” filter (Phase 3). */
  teams?: { team_id: string; name: string }[];
  /** Workspace events for event filter. */
  workspaceEvents?: { id: string; name?: string }[];
  canImport?: boolean;
  selectedLeadIds?: string[];
  onBulkDeleteLeads?: () => void;
  /** Opens the bulk Enrich dialog for the selected leads. */
  onBulkEnrich?: () => void;
  canBulkAssign?: boolean;
  bulkAssigning?: boolean;
  onBulkAssign?: (userId: string | null) => void | Promise<void>;
  hubspotConnected?: boolean;
  bulkPushingHubspot?: boolean;
  onBulkPushHubspot?: () => void | Promise<void>;
  pipedriveConnected?: boolean;
  bulkPushingPipedrive?: boolean;
  onBulkPushPipedrive?: () => void | Promise<void>;
  zohoCrmConnected?: boolean;
  bulkPushingZohoCrm?: boolean;
  onBulkPushZohoCrm?: () => void | Promise<void>;
  dynamicsConnected?: boolean;
  bulkPushingDynamics?: boolean;
  onBulkPushDynamics?: () => void | Promise<void>;
  attioConnected?: boolean;
  bulkPushingAttio?: boolean;
  onBulkPushAttio?: () => void | Promise<void>;
}

export function LeadsToolbar({
  hasUnsavedViewChanges,
  unsavedSaveCreatesNewView = false,
  activeViewLabel,
  activeViewId,
  defaultViewId,
  builtInViewLabel = DEFAULT_LEADS_VIEW_LABEL,
  predefinedViews = [],
  workspaceId,
  teams = [],
  workspaceEvents = [],
  savedViews,
  viewActionsId,
  setViewActionsId,
  onDiscardUnsavedViewChanges,
  onUnsavedViewSave,
  onApplyPredefinedView,
  onApplySavedView,
  onEditView,
  onDuplicateView,
  onDeleteView,
  columns,
  workingColumnVisibility,
  workingColumnDisplayOrder,
  workingColumnLabels = {},
  onColumnVisibilityChange,
  onColumnOrderChange,
  onColumnLabelChange,
  onSelectAllColumns,
  onDeselectAllColumns,
  onResetColumns,
  search,
  setSearch,
  ordering = "-captured_at",
  onOrderingChange,
  onOpenImport,
  onOpenCardScan,
  onExportSelected,
  onExportAllMatching,
  exporting = false,
  totalLeadCount = 0,
  filters,
  filterableCustomFields = [],
  industries,
  hasActiveFilters,
  onFilterChange,
  onClearFilters,
  conditionFilters = [],
  onAddCondition,
  canImport = true,
  selectedLeadIds = [],
  onBulkDeleteLeads,
  onBulkEnrich,
  canBulkAssign = false,
  bulkAssigning = false,
  onBulkAssign,
  hubspotConnected = false,
  bulkPushingHubspot = false,
  onBulkPushHubspot,
  pipedriveConnected = false,
  bulkPushingPipedrive = false,
  onBulkPushPipedrive,
  zohoCrmConnected = false,
  bulkPushingZohoCrm = false,
  onBulkPushZohoCrm,
  dynamicsConnected = false,
  bulkPushingDynamics = false,
  onBulkPushDynamics,
  attioConnected = false,
  bulkPushingAttio = false,
  onBulkPushAttio,
}: LeadsToolbarProps) {
  const selectedCount = selectedLeadIds.length;
  const bulkPushingCrm = bulkPushingHubspot || bulkPushingPipedrive || bulkPushingZohoCrm || bulkPushingDynamics || bulkPushingAttio;
  const showBulkPushMenu =
    selectedCount > 0 &&
    ((hubspotConnected && onBulkPushHubspot) ||
      (pipedriveConnected && onBulkPushPipedrive) ||
      (zohoCrmConnected && onBulkPushZohoCrm) ||
      (dynamicsConnected && onBulkPushDynamics) ||
      (attioConnected && onBulkPushAttio));

  const { data: membersRaw } = useSWR(
    workspaceId && canBulkAssign && selectedCount > 0
      ? `workspace-members-leads-bulk-${workspaceId}`
      : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );
  const assigneeMembers = Array.isArray(membersRaw)
    ? membersRaw
    : membersRaw?.results || membersRaw?.data || [];

  const conditionFilterCount = conditionFilters.filter(
    (c) =>
      !operatorNeedsValue(c.operator) || Boolean(String(c.value || "").trim()),
  ).length;
  const showBulkAssign = selectedCount > 0 && canBulkAssign && onBulkAssign;
  const showBulkDelete = selectedCount > 0 && Boolean(onBulkDeleteLeads);
  const showBulkEnrich = selectedCount > 0 && Boolean(onBulkEnrich);
  const showBulkActions =
    showBulkEnrich || showBulkAssign || showBulkPushMenu || showBulkDelete;

  return (
    <div className="mb-4 flex w-full min-w-0 flex-col gap-2">
      <div className="flex w-full min-w-0 flex-wrap items-center gap-2">
      <div className="relative min-w-[200px] w-full sm:w-72 sm:max-w-xs sm:shrink-0">
        <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
        <input
          type="search"
          placeholder="Search leads..."
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          autoComplete="off"
          className="h-9 w-full rounded-md border border-[#e5e7eb] bg-white pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-300 focus:outline-none focus:ring-1 focus:ring-gray-200"
        />
      </div>

      <div className="flex min-w-0 flex-wrap items-center gap-2 sm:ml-auto">
        {hasUnsavedViewChanges && (
          <>
            <button
              type="button"
              className="h-9 rounded-xl border border-gray-200 bg-white px-3 text-xs font-semibold text-gray-700 transition-all hover:bg-gray-50"
              onClick={onDiscardUnsavedViewChanges}
            >
              Discard changes
            </button>
            <button
              type="button"
              className="h-9 rounded-xl border border-primary/25 bg-primary/10 px-3 text-xs font-semibold text-primary transition-all hover:bg-primary/15"
              onClick={onUnsavedViewSave}
            >
              {unsavedSaveCreatesNewView ? "Save view as " : "Save"}
            </button>
          </>
        )}

        <DropdownMenu modal={false}>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="flex h-9 shrink-0 items-center gap-2 rounded-md border border-[#e5e7eb] bg-white px-3 text-sm font-medium text-gray-700 shadow-none transition-colors hover:bg-gray-50"
              aria-label="Table views"
            >
              <span className="truncate">{activeViewLabel}</span>
              <ChevronDown className="w-4 h-4 shrink-0 opacity-60" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="start" className="w-72">
            <DropdownMenuLabel className="text-xs text-gray-400 font-bold uppercase tracking-wider">
              Views
            </DropdownMenuLabel>
            {predefinedViews.map((view) => (
              <DropdownMenuItem
                key={view.id}
                className="gap-2"
                onSelect={() => onApplyPredefinedView(view)}
              >
                {activeViewId === view.id ? (
                  <Check className="h-4 w-4 shrink-0 text-primary" />
                ) : (
                  <span className="inline-block w-4 shrink-0" />
                )}
                {view.id === defaultViewId ? builtInViewLabel : view.title}
              </DropdownMenuItem>
            ))}
            {savedViews.length > 0 ? (
              <>
                <DropdownMenuSeparator />
                <DropdownMenuLabel className="text-xs text-gray-400 font-bold uppercase tracking-wider">
                  Custom views
                </DropdownMenuLabel>
              </>
            ) : null}
            {savedViews.map((v) => (
              <div
                key={v.id}
                className="flex w-full max-w-full items-center gap-0.5"
              >
                <DropdownMenuItem
                  className="min-w-0 flex-1 gap-2 pr-0"
                  onSelect={() => onApplySavedView(v)}
                >
                  {activeViewId === v.id ? (
                    <Check className="h-4 w-4 shrink-0 text-primary" />
                  ) : (
                    <span className="inline-block w-4 shrink-0" />
                  )}
                  <span className="truncate">{v.title}</span>
                </DropdownMenuItem>
                <Popover
                  open={viewActionsId === v.id}
                  onOpenChange={(open) => setViewActionsId(open ? v.id : null)}
                >
                  <PopoverTrigger asChild>
                    <button
                      type="button"
                      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-gray-500 outline-none hover:bg-gray-100 hover:text-gray-900 focus-visible:ring-2 focus-visible:ring-ring/40"
                      onPointerDown={(e) => e.preventDefault()}
                      aria-label={`Actions for ${v.title}`}
                    >
                      <MoreVertical className="h-4 w-4" />
                    </button>
                  </PopoverTrigger>
                  <PopoverContent
                    className="w-44 p-1"
                    align="end"
                    side="right"
                    sideOffset={6}
                    onOpenAutoFocus={(e) => e.preventDefault()}
                  >
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-gray-900 hover:bg-gray-100"
                      onClick={() => onEditView(v.id)}
                    >
                      <Pencil className="h-3.5 w-3.5 shrink-0" />
                      Edit
                    </button>
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-gray-900 hover:bg-gray-100"
                      onClick={() => onDuplicateView(v)}
                    >
                      <Copy className="h-3.5 w-3.5 shrink-0" />
                      Duplicate
                    </button>
                    <div className="my-1 h-px bg-gray-100" />
                    <button
                      type="button"
                      className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-red-600 hover:bg-red-50"
                      onClick={() => onDeleteView(v)}
                    >
                      <Trash2 className="h-3.5 w-3.5 shrink-0" />
                      Delete
                    </button>
                  </PopoverContent>
                </Popover>
              </div>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>

        <LeadsColumnSettingsPopover
          columns={columns}
          visibility={workingColumnVisibility}
          displayOrder={workingColumnDisplayOrder}
          labels={workingColumnLabels}
          onVisibilityChange={onColumnVisibilityChange}
          onOrderChange={onColumnOrderChange}
          onLabelChange={onColumnLabelChange}
          onSelectAll={onSelectAllColumns}
          onDeselectAll={onDeselectAllColumns}
          onReset={onResetColumns}
          resetLabel={builtInViewLabel}
        />

        {onOrderingChange ? (
          <SortDropdown
            ordering={ordering}
            options={LEAD_SORT_OPTIONS}
            onOrderingChange={onOrderingChange}
          />
        ) : null}
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <button
              type="button"
              className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#e5e7eb] bg-white text-gray-700 shadow-none transition-colors hover:bg-gray-50"
              aria-label={canImport ? "Import / Export leads" : "Export leads"}
            >
              <ArrowDownUp className="h-4 w-4" />
            </button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-56">
            {canImport ? (
              <DropdownMenuItem onSelect={onOpenImport}>
                <Upload className="mr-2 h-4 w-4 text-gray-500" />
                Import CSV
              </DropdownMenuItem>
            ) : null}
            {canImport && onOpenCardScan ? (
              <DropdownMenuItem onSelect={onOpenCardScan}>
                <ScanLine className="mr-2 h-4 w-4 text-gray-500" />
                Scan cards & badges
              </DropdownMenuItem>
            ) : null}
            {canImport ? <DropdownMenuSeparator /> : null}
            <DropdownMenuItem
              disabled={exporting || selectedCount === 0}
              onSelect={onExportSelected}
            >
              {exporting ? (
                <Loader2 className="mr-2 h-4 w-4 animate-spin text-gray-500" />
              ) : (
                <Download className="mr-2 h-4 w-4 text-gray-500" />
              )}
              {selectedCount > 0
                ? `Export selected (${selectedCount})`
                : "Export selected"}
            </DropdownMenuItem>
            <DropdownMenuItem
              disabled={exporting || totalLeadCount === 0}
              onSelect={onExportAllMatching}
            >
              <Download className="mr-2 h-4 w-4 text-gray-500" />
              {totalLeadCount > 0
                ? `Export all matching (${totalLeadCount})`
                : "Export all matching"}
            </DropdownMenuItem>
          </DropdownMenuContent>
        </DropdownMenu>

        <button
          type="button"
          onClick={onAddCondition}
          className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-[#e5e7eb] bg-white px-3 text-sm font-medium text-gray-700 shadow-none transition-colors hover:bg-gray-50"
        >
          <Filter className="h-4 w-4" />
          Filters
          {conditionFilterCount + countActiveLeadFilterChips(filters) > 0 && (
            <span className="ml-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-gray-900 px-1 text-[10px] font-semibold text-white">
              {conditionFilterCount + countActiveLeadFilterChips(filters)}
            </span>
          )}
        </button>

      </div>
      </div>

        {showBulkActions ? (
          <div className="flex w-full flex-nowrap items-center justify-end gap-2">
            {showBulkEnrich ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 shrink-0 gap-1.5 border-orange-200 text-orange-600 hover:bg-orange-50 hover:text-orange-700"
                onClick={onBulkEnrich}
              >
                <Sparkles className="h-4 w-4" />
                {`Enrich (${selectedCount})`}
              </Button>
            ) : null}
            {showBulkAssign ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={bulkAssigning}
                    className="h-9 shrink-0 gap-1.5 border-[#e5e7eb] text-gray-700 hover:bg-gray-50"
                  >
                    {bulkAssigning ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <User className="h-4 w-4" />
                    )}
                    {`Assign (${selectedCount})`}
                    <ChevronDown className="h-4 w-4 opacity-50" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-64 max-h-64 overflow-y-auto">
                  <DropdownMenuLabel className="text-xs font-bold uppercase tracking-wider text-gray-400">
                    Assign to
                  </DropdownMenuLabel>
                  <DropdownMenuItem
                    className="cursor-pointer gap-2"
                    onSelect={() => void onBulkAssign(null)}
                  >
                    <UserAvatar name="Unassigned" size="xs" className="shrink-0 opacity-60" />
                    <span className="text-gray-500">Unassigned</span>
                  </DropdownMenuItem>
                  {assigneeMembers.map(
                    (member: {
                      user: string;
                      user_name?: string;
                      user_email?: string;
                      user_avatar_url?: string;
                    }) => (
                      <DropdownMenuItem
                        key={member.user}
                        className="cursor-pointer gap-2"
                        onSelect={() => void onBulkAssign(member.user)}
                      >
                        <UserAvatar
                          name={member.user_name || member.user_email}
                          email={member.user_email}
                          toneSeed={member.user_email || member.user_name}
                          src={member.user_avatar_url}
                          size="xs"
                          className="shrink-0"
                        />
                        <div className="min-w-0">
                          <p className="truncate text-sm">
                            {member.user_name || member.user_email}
                          </p>
                          {member.user_email ? (
                            <p className="truncate text-xs text-gray-400">
                              {member.user_email}
                            </p>
                          ) : null}
                        </div>
                      </DropdownMenuItem>
                    ),
                  )}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}

            {showBulkPushMenu ? (
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={bulkPushingCrm}
                    className="h-9 shrink-0 gap-1.5 border-gray-200 text-gray-700 hover:bg-gray-50"
                  >
                    {bulkPushingCrm ? (
                      <Loader2 className="h-4 w-4 animate-spin" />
                    ) : (
                      <CloudUpload className="h-4 w-4" />
                    )}
                    {`Push to (${selectedCount})`}
                    <ChevronDown className="h-4 w-4 opacity-50" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="end" className="w-44">
                  {hubspotConnected && onBulkPushHubspot ? (
                    <DropdownMenuItem
                      className="cursor-pointer text-[#ff7a59] focus:text-[#e56a4a]"
                      disabled={bulkPushingHubspot}
                      onSelect={() => void onBulkPushHubspot()}
                    >
                      HubSpot
                    </DropdownMenuItem>
                  ) : null}
                  {pipedriveConnected && onBulkPushPipedrive ? (
                    <DropdownMenuItem
                      className="cursor-pointer text-green-700 focus:text-green-800"
                      disabled={bulkPushingPipedrive}
                      onSelect={() => void onBulkPushPipedrive()}
                    >
                      Pipedrive
                    </DropdownMenuItem>
                  ) : null}
                  {zohoCrmConnected && onBulkPushZohoCrm ? (
                    <DropdownMenuItem
                      className="cursor-pointer text-[#006beb] focus:text-[#0055b8]"
                      disabled={bulkPushingZohoCrm}
                      onSelect={() => void onBulkPushZohoCrm()}
                    >
                      Zoho CRM
                    </DropdownMenuItem>
                  ) : null}
                  {dynamicsConnected && onBulkPushDynamics ? (
                    <DropdownMenuItem
                      className="cursor-pointer text-gray-700 focus:text-gray-900"
                      disabled={bulkPushingDynamics}
                      onSelect={() => void onBulkPushDynamics()}
                    >
                      Microsoft Dynamics 365
                    </DropdownMenuItem>
                  ) : null}
                  {attioConnected && onBulkPushAttio ? (
                    <DropdownMenuItem
                      className="cursor-pointer text-[#3135FF] focus:text-[#2528cc]"
                      disabled={bulkPushingAttio}
                      onSelect={() => void onBulkPushAttio()}
                    >
                      Attio
                    </DropdownMenuItem>
                  ) : null}
                </DropdownMenuContent>
              </DropdownMenu>
            ) : null}

            {showBulkDelete ? (
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="h-9 shrink-0 gap-1.5 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700"
                onClick={onBulkDeleteLeads}
              >
                <Trash2 className="h-4 w-4" />
                {`Delete (${selectedCount})`}
              </Button>
            ) : null}
          </div>
        ) : null}
    </div>
  );
}
