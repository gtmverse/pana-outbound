import Link from "next/link";
import { useMemo, useState } from "react";
import {
  Mail,
  Search,
  Pencil,
  Trash2,
  AlertCircle,
  CloudUpload,
  Loader2,
  Tag,
} from "lucide-react";
import { SectionLoader, InlineLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { TableListPagination } from "@/components/ui/table-list-pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SortableTableHead } from "@/components/ui/sortable-table-head";
import { TooltipProvider } from "@/components/ui/tooltip";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { workspacePath } from "@/lib/workspacePath";
import { LeadsActiveFiltersBar } from "@/components/leads/LeadsActiveFiltersBar";
import LeadNotesSheet, {
  type LeadNotesSheetLead,
} from "@/components/leads/lead-notes-sheet";
import {
  LeadNotesTableCell,
  type LeadNotesPreview,
} from "@/components/leads/LeadNotesTableCell";
import type { LeadCustomFieldFilterDefinition } from "@/lib/leads-custom-field-filters";
import {
  LEAD_TABLE_SELECTED_ROW_BG,
  LEAD_TABLE_CHECKBOX_CLASS,
  leadTableStickyCellClass,
  leadTableActionsColumnLayout,
  leadTableNameStickyLeftClass,
  LEAD_TABLE_NAME_STICKY_DIVIDER,
} from "@/lib/leads-table-layout";
import { cn } from "@/lib/utils";
import { AgentAvatar } from "@/components/outbound/agents";
import { hasLeadCrmPush, leadCrmPushTooltip, canPushLeadToCrm, crmPushBlockedReason } from "@/lib/leadCrm";

function stickyRowCellClass(isSelected: boolean, edge: "left" | "right") {
  return leadTableStickyCellClass(isSelected, edge);
}

interface LeadsTableContentProps {
  loading: boolean;
  permissionsLoading?: boolean;
  accessDenied?: boolean;
  leads: any[];
  filters: Record<string, string>;
  search: string;
  hasActiveFilters: boolean;
  visibleColumnsOrdered: any[];
  sortField: string;
  sortDirection: "asc" | "desc";
  handleSortClick: (field: string) => void;
  renderLeadTableCell: (
    lead: any,
    col: any,
    rowOpts?: {
      rowSelected?: boolean;
      statusStickyRightClass?: string;
      nameStickyLeftClass?: string;
    },
  ) => React.ReactNode;
  onRowClick: (lead: any) => void;
  onFilterChange: (key: string, value: string) => void;
  clearFilters: () => void;
  setSearch: (value: string) => void;
  currentPage: number;
  pageSize: number;
  totalCount: number;
  onPrevPage: () => void;
  onNextPage: () => void;
  onPageSizeChange?: (pageSize: number) => void;
  workspaceId: string;
  permissions?: {
    canCreate: boolean;
    canView?: boolean;
    canEdit?: boolean;
    canDelete?: boolean;
  };
  onDeleteLead?: (lead: any) => void;
  contactsLimitReached?: boolean;
  hubspotConnected?: boolean;
  onPushLeadToHubspot?: (lead: any) => void | Promise<void>;
  pushingHubspotLeadId?: string | null;
  pipedriveConnected?: boolean;
  onPushLeadToPipedrive?: (lead: any) => void | Promise<void>;
  pushingPipedriveLeadId?: string | null;
  zohoCrmConnected?: boolean;
  onPushLeadToZohoCrm?: (lead: any) => void | Promise<void>;
  pushingZohoCrmLeadId?: string | null;
  dynamicsConnected?: boolean;
  onPushLeadToDynamics?: (lead: any) => void | Promise<void>;
  pushingDynamicsLeadId?: string | null;
  salesforceConnected?: boolean;
  onPushLeadToSalesforce?: (lead: any) => void | Promise<void>;
  pushingSalesforceLeadId?: string | null;
  attioConnected?: boolean;
  onPushLeadToAttio?: (lead: any) => void | Promise<void>;
  pushingAttioLeadId?: string | null;
  selectedLeadIds: string[];
  onToggleLeadSelection: (leadId: string) => void;
  onToggleAllLeadsOnPage: () => void;
  allOnPageSelected: boolean;
  someOnPageSelected: boolean;
  workspaceEvents?: Array<{ id: string; name?: string }>;
  teams?: Array<{ team_id: string; name?: string }>;
  leadStatuses?: Array<{ slug: string; name?: string; label?: string }>;
  filterableCustomFields?: LeadCustomFieldFilterDefinition[];
  onNotesPreviewChange?: (leadId: string, preview: LeadNotesPreview) => void;
  onRefreshLeadNotes?: (leadId: string) => void | Promise<void>;
}

export function LeadsTableContent({
  loading,
  permissionsLoading = false,
  accessDenied = false,
  leads,
  filters,
  search,
  hasActiveFilters,
  visibleColumnsOrdered,
  sortField,
  sortDirection,
  handleSortClick,
  renderLeadTableCell,
  onRowClick,
  onFilterChange,
  clearFilters,
  setSearch,
  currentPage,
  pageSize,
  totalCount,
  onPrevPage,
  onNextPage,
  onPageSizeChange,
  workspaceId,
  permissions,
  onDeleteLead,
  contactsLimitReached = false,
  hubspotConnected = false,
  onPushLeadToHubspot,
  pushingHubspotLeadId = null,
  pipedriveConnected = false,
  onPushLeadToPipedrive,
  pushingPipedriveLeadId = null,
  zohoCrmConnected = false,
  onPushLeadToZohoCrm,
  pushingZohoCrmLeadId = null,
  dynamicsConnected = false,
  onPushLeadToDynamics,
  pushingDynamicsLeadId = null,
  salesforceConnected = false,
  onPushLeadToSalesforce,
  pushingSalesforceLeadId = null,
  attioConnected = false,
  onPushLeadToAttio,
  pushingAttioLeadId = null,
  selectedLeadIds,
  onToggleLeadSelection,
  onToggleAllLeadsOnPage,
  allOnPageSelected,
  someOnPageSelected,
  workspaceEvents = [],
  teams = [],
  leadStatuses = [],
  filterableCustomFields = [],
  onNotesPreviewChange,
  onRefreshLeadNotes,
}: LeadsTableContentProps) {
  const [notesLead, setNotesLead] = useState<LeadNotesSheetLead | null>(null);
  const notesSheetOpen = Boolean(notesLead);

  const canEditLeads = Boolean(permissions?.canEdit);
  const canDeleteLeads = Boolean(permissions?.canDelete);
  const showPushMenu =
    canEditLeads &&
    ((hubspotConnected && onPushLeadToHubspot) ||
      (pipedriveConnected && onPushLeadToPipedrive) ||
      (zohoCrmConnected && onPushLeadToZohoCrm) ||
      (dynamicsConnected && onPushLeadToDynamics) ||
      (salesforceConnected && onPushLeadToSalesforce) ||
      (attioConnected && onPushLeadToAttio));

  const showRowActions =
    canEditLeads ||
    canDeleteLeads ||
    showPushMenu;

  const { widthClass: actionsColWidthClass, statusRightClass: statusStickyRightClass } =
    leadTableActionsColumnLayout({
      canEdit: canEditLeads,
      canDelete: Boolean(canDeleteLeads && onDeleteLead),
      showPushMenu,
    });

  const showHoverRowActions =
    canEditLeads || canDeleteLeads || showPushMenu;

  // Name is pinned to the left edge, so it always renders first; the rest scroll horizontally.
  const displayColumns = useMemo(() => {
    const nameCol = visibleColumnsOrdered.find((c) => c.id === "name");
    if (!nameCol) return visibleColumnsOrdered;
    return [nameCol, ...visibleColumnsOrdered.filter((c) => c.id !== "name")];
  }, [visibleColumnsOrdered]);
  const nameStickyLeftClass = leadTableNameStickyLeftClass(
    Boolean(permissions?.canDelete),
  );

  const showActiveFiltersBar = hasActiveFilters || Boolean(search?.trim());

  const activeFiltersBar = showActiveFiltersBar ? (
    <LeadsActiveFiltersBar
      filters={filters}
      search={search}
      onFilterChange={onFilterChange}
      onClearSearch={() => setSearch("")}
      onClearAll={clearFilters}
      events={workspaceEvents}
      teams={teams}
      statuses={leadStatuses}
      filterableCustomFields={filterableCustomFields}
    />
  ) : null;

  if (accessDenied) {
    return (
      <div className="flex min-h-[min(420px,65vh)] w-full flex-col items-center justify-center rounded-2xl border border-gray-200/80 bg-white px-4 py-12 text-center dark:border-border dark:bg-card">
        <div className="mb-4 flex h-12 w-12 items-center justify-center rounded-full border border-amber-200 bg-amber-50">
          <AlertCircle className="h-6 w-6 text-amber-600" aria-hidden />
        </div>
        <h3 className="text-base font-semibold text-gray-900">
          You don&apos;t have permission to view leads!
        </h3>
        <p className="mt-1 max-w-sm text-sm text-gray-500">
          Contact a workspace admin if you need access to leads in this
          workspace.
        </p>
      </div>
    );
  }

  if ((loading || permissionsLoading) && leads.length === 0) {
    return (
      <div className="space-y-4">
        {activeFiltersBar}
        <div
          className="flex min-h-[min(420px,65vh)] w-full flex-col items-center justify-center"
          role="status"
          aria-label="Loading leads"
        >
          <SectionLoader className="py-0" />
        </div>
      </div>
    );
  }

  if (leads.length === 0) {
    const filteredEmpty = showActiveFiltersBar;
    return (
      <div className="space-y-4">
        {activeFiltersBar}
        <div className="flex min-h-[min(420px,65vh)] w-full flex-col items-center justify-center rounded-2xl border border-dashed border-gray-200 bg-white px-4 py-12 text-center dark:border-border dark:bg-card">
          <AgentAvatar id="scout" size="lg" className="mb-4" />
          <h3 className="text-base font-semibold text-gray-900 dark:text-foreground">
            {filteredEmpty ? "No matching prospects" : "No prospects yet"}
          </h3>
          <p className="mt-1 max-w-sm text-sm text-muted-foreground">
            {filteredEmpty
              ? "Try a different search or clear the filters."
              : "Scout adds people here as it finds them for your segments. You can also add or import prospects."}
          </p>
          {filteredEmpty && (
            <Button
              type="button"
              variant="outline"
              className="mt-5 h-9 rounded-lg border-[#e5e7eb] text-sm font-medium text-gray-700 hover:bg-gray-50"
              onClick={clearFilters}
            >
              Clear filters
            </Button>
          )}
        </div>
      </div>
    );
  }

  return (
    <TooltipProvider delayDuration={200}>
      <div className="space-y-4">
        {activeFiltersBar}

        <div className="overflow-hidden rounded-2xl border border-gray-200/80 bg-white shadow-sm dark:border-border dark:bg-card">
          <div className="relative min-w-0 w-full">
            {loading && leads.length > 0 ? (
              <div
                className="absolute inset-0 z-40 flex items-center justify-center bg-white/75 backdrop-blur-[1px]"
                role="status"
                aria-live="polite"
                aria-label="Loading leads"
              >
                <div className="flex flex-col items-center gap-2">
                  <InlineLoader className="scale-150" />
                  <span className="text-sm font-medium text-gray-600">
                    Loading leads…
                  </span>
                </div>
              </div>
            ) : null}
            <Table
              containerClassName="rounded-none border-0"
              className={cn(
                loading &&
                  leads.length > 0 &&
                  "pointer-events-none select-none opacity-50",
              )}
            >
            <TableHeader className="bg-white dark:bg-card [&_tr]:border-gray-100">
              <TableRow>
                {permissions?.canDelete && (
                  <TableHead className="sticky left-0 z-20 w-10 bg-white px-3 dark:bg-card">
                    <Checkbox
                      className={LEAD_TABLE_CHECKBOX_CLASS}
                      checked={
                        allOnPageSelected
                          ? true
                          : someOnPageSelected
                            ? "indeterminate"
                            : false
                      }
                      onCheckedChange={onToggleAllLeadsOnPage}
                      aria-label="Select all leads on this page"
                    />
                  </TableHead>
                )}
                {displayColumns.map((col) => (
                  <TableHead
                    key={col.id}
                    className={cn(
                      col.headClassName,
                      col.id === "name" &&
                        cn(
                          "sticky z-20 min-w-[12rem] max-w-[18rem] bg-white dark:bg-card",
                          nameStickyLeftClass,
                          LEAD_TABLE_NAME_STICKY_DIVIDER,
                        ),
                      col.id === "status" &&
                        cn(
                          "sticky z-20 bg-white dark:bg-card",
                          showRowActions ? statusStickyRightClass : "right-0",
                        ),
                    )}
                  >
                    {col.originalLabel ? (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="inline-flex max-w-full">
                            {col.sortField ? (
                              <SortableTableHead
                                label={col.label}
                                field={col.sortField}
                                sortField={sortField}
                                sortDirection={sortDirection}
                                onSort={handleSortClick}
                                buttonClassName={col.headerButtonClassName}
                              />
                            ) : (
                              <span
                                className={
                                  col.headerButtonClassName || "text-sm"
                                }
                              >
                                {col.label}
                              </span>
                            )}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent
                          side="top"
                          className="border-gray-900 bg-gray-900 px-2.5 py-1.5 text-white"
                        >
                          <div className="flex items-start gap-1.5">
                            <Tag className="mt-0.5 h-3 w-3 shrink-0 text-gray-300" />
                            <div className="min-w-0">
                              <p className="text-[10px] leading-tight text-gray-300">
                                Column renamed
                              </p>
                              <p className="text-xs font-semibold leading-tight text-white">
                                {col.originalLabel}
                              </p>
                            </div>
                          </div>
                        </TooltipContent>
                      </Tooltip>
                    ) : col.sortField ? (
                      <SortableTableHead
                        label={col.label}
                        field={col.sortField}
                        sortField={sortField}
                        sortDirection={sortDirection}
                        onSort={handleSortClick}
                        buttonClassName={col.headerButtonClassName}
                      />
                    ) : (
                      <span className={col.headerButtonClassName || "text-sm"}>
                        {col.label}
                      </span>
                    )}
                  </TableHead>
                ))}
                {showRowActions && (
                  <TableHead
                    className={cn(
                      "sticky right-0 z-30 bg-white px-2 text-right dark:bg-card",
                      actionsColWidthClass,
                    )}
                  >
                    <span className="sr-only">Actions</span>
                  </TableHead>
                )}
              </TableRow>
            </TableHeader>
            <TableBody>
              {leads.map((lead) => {
                const leadId = String(lead.id);
                const isSelected = selectedLeadIds.includes(leadId);
                return (
                  <TableRow
                    key={lead.id}
                    onClick={() => onRowClick(lead)}
                    className={cn(
                      "group cursor-pointer transition-colors",
                      isSelected
                        ? cn(LEAD_TABLE_SELECTED_ROW_BG, "hover:bg-[color-mix(in_srgb,hsl(var(--primary))_6%,white)] dark:hover:bg-[color-mix(in_srgb,hsl(var(--primary))_10%,hsl(var(--card)))]")
                        : "hover:bg-gray-50/70 dark:hover:bg-muted/30",
                    )}
                  >
                    {permissions?.canDelete && (
                      <TableCell
                        className={cn(
                          "w-10 px-3 align-middle",
                          stickyRowCellClass(isSelected, "left"),
                        )}
                        onClick={(e) => e.stopPropagation()}
                      >
                        <Checkbox
                          className={LEAD_TABLE_CHECKBOX_CLASS}
                          checked={isSelected}
                          onCheckedChange={() => onToggleLeadSelection(leadId)}
                          aria-label={`Select ${lead.display_name || lead.email || "lead"}`}
                        />
                      </TableCell>
                    )}
                    {displayColumns.map((col) =>
                      col.id === "notes" ? (
                        <TableCell
                          key={col.id}
                          className="w-[13rem] min-w-[13rem] max-w-[16rem] overflow-visible px-2 py-2 text-gray-700"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <LeadNotesTableCell
                            lead={lead}
                            workspaceId={workspaceId}
                            canEdit={canEditLeads}
                            onOpenSheet={() => setNotesLead(lead)}
                            onPreviewChange={(preview) =>
                              onNotesPreviewChange?.(String(lead.id), preview)
                            }
                          />
                        </TableCell>
                      ) : (
                        renderLeadTableCell(lead, col, {
                          rowSelected: isSelected,
                          statusStickyRightClass,
                          nameStickyLeftClass,
                        })
                      ),
                    )}
                    {showRowActions && (
                      <TableCell
                        className={cn(
                          "px-1.5 text-right align-middle",
                          actionsColWidthClass,
                          stickyRowCellClass(isSelected, "right"),
                        )}
                        onClick={(e) => e.stopPropagation()}
                      >
                        {showHoverRowActions ? (
                          <div
                            className={cn(
                              "inline-flex items-center justify-end gap-0.5 rounded-lg border border-transparent p-0.5 transition-opacity",
                              "opacity-0 group-hover:opacity-100 group-focus-within:opacity-100",
                              "group-hover:border-gray-200 group-hover:bg-white group-hover:shadow-sm dark:group-hover:border-border dark:group-hover:bg-card",
                              "group-focus-within:border-gray-200 group-focus-within:bg-white group-focus-within:shadow-sm dark:group-focus-within:border-border dark:group-focus-within:bg-card",
                            )}
                          >
                          {canEditLeads && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <Link
                                  href={workspacePath(
                                    workspaceId,
                                    `/leads/edit/${lead.slug || lead.id}`,
                                  )}
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900"
                                  aria-label={`Edit ${lead.display_name || lead.email || "lead"}`}
                                >
                                  <Pencil className="h-4 w-4" />
                                </Link>
                              </TooltipTrigger>
                              <TooltipContent side="top">Edit lead</TooltipContent>
                            </Tooltip>
                          )}
                          {showPushMenu && (
                            <DropdownMenu>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <DropdownMenuTrigger asChild>
                                    <button
                                      type="button"
                                      className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-gray-100 hover:text-gray-900 disabled:opacity-50"
                                      aria-label={`Push ${lead.display_name || lead.email || "lead"} to CRM`}
                                      disabled={
                                        pushingHubspotLeadId === leadId ||
                                        pushingPipedriveLeadId === leadId ||
                                        pushingZohoCrmLeadId === leadId ||
                                        pushingDynamicsLeadId === leadId ||
                                        pushingSalesforceLeadId === leadId ||
                                        pushingAttioLeadId === leadId
                                      }
                                    >
                                      {pushingHubspotLeadId === leadId ||
                                      pushingPipedriveLeadId === leadId ||
                                      pushingZohoCrmLeadId === leadId ||
                                      pushingDynamicsLeadId === leadId ||
                                      pushingSalesforceLeadId === leadId ||
                                      pushingAttioLeadId === leadId ? (
                                        <Loader2 className="h-4 w-4 animate-spin" />
                                      ) : (
                                        <CloudUpload className="h-4 w-4" />
                                      )}
                                    </button>
                                  </DropdownMenuTrigger>
                                </TooltipTrigger>
                                <TooltipContent side="top" className="max-w-xs text-xs">
                                  {hasLeadCrmPush(lead)
                                    ? leadCrmPushTooltip(lead)
                                    : "Push to CRM"}
                                </TooltipContent>
                              </Tooltip>
                              <DropdownMenuContent align="end" className="w-52">
                                {hubspotConnected && onPushLeadToHubspot ? (
                                  <DropdownMenuItem
                                    className="cursor-pointer flex-col items-start text-[#ff7a59] focus:text-[#e56a4a] disabled:opacity-50"
                                    disabled={!canPushLeadToCrm(lead, "hubspot")}
                                    onSelect={() => {
                                      if (!canPushLeadToCrm(lead, "hubspot")) return;
                                      void onPushLeadToHubspot(lead);
                                    }}
                                  >
                                    <span>HubSpot</span>
                                    {crmPushBlockedReason(lead, "hubspot") ? (
                                      <span className="text-[10px] font-normal text-gray-400">
                                        Email required
                                      </span>
                                    ) : null}
                                  </DropdownMenuItem>
                                ) : null}
                                {pipedriveConnected && onPushLeadToPipedrive ? (
                                  <DropdownMenuItem
                                    className="cursor-pointer flex-col items-start text-green-700 focus:text-green-800 disabled:opacity-50"
                                    disabled={!canPushLeadToCrm(lead, "pipedrive")}
                                    onSelect={() => {
                                      if (!canPushLeadToCrm(lead, "pipedrive")) return;
                                      void onPushLeadToPipedrive(lead);
                                    }}
                                  >
                                    <span>Pipedrive</span>
                                    {crmPushBlockedReason(lead, "pipedrive") ? (
                                      <span className="text-[10px] font-normal text-gray-400">
                                        Email required
                                      </span>
                                    ) : null}
                                  </DropdownMenuItem>
                                ) : null}
                                {zohoCrmConnected && onPushLeadToZohoCrm ? (
                                  <DropdownMenuItem
                                    className="cursor-pointer text-[#006beb] focus:text-[#0055b8]"
                                    onSelect={() => void onPushLeadToZohoCrm(lead)}
                                  >
                                    Zoho CRM
                                  </DropdownMenuItem>
                                ) : null}
                                {dynamicsConnected && onPushLeadToDynamics ? (
                                  <DropdownMenuItem
                                    className="cursor-pointer text-gray-700 focus:text-gray-900"
                                    onSelect={() => void onPushLeadToDynamics(lead)}
                                  >
                                    Microsoft Dynamics 365
                                  </DropdownMenuItem>
                                ) : null}
                                {salesforceConnected && onPushLeadToSalesforce ? (
                                  <DropdownMenuItem
                                    className="cursor-pointer flex-col items-start text-[#0176d3] focus:text-[#014486] disabled:opacity-50"
                                    disabled={!canPushLeadToCrm(lead, "salesforce")}
                                    onSelect={() => {
                                      if (!canPushLeadToCrm(lead, "salesforce")) return;
                                      void onPushLeadToSalesforce(lead);
                                    }}
                                  >
                                    <span>Salesforce</span>
                                    {crmPushBlockedReason(lead, "salesforce") ? (
                                      <span className="text-[10px] font-normal text-gray-400">
                                        Email required
                                      </span>
                                    ) : null}
                                  </DropdownMenuItem>
                                ) : null}
                                {attioConnected && onPushLeadToAttio ? (
                                  <DropdownMenuItem
                                    className="cursor-pointer text-[#3135FF] focus:text-[#2528cc]"
                                    onSelect={() => void onPushLeadToAttio(lead)}
                                  >
                                    Attio
                                  </DropdownMenuItem>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          )}
                          {canDeleteLeads && onDeleteLead && (
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  className="inline-flex h-8 w-8 items-center justify-center rounded-lg text-gray-500 transition-colors hover:bg-red-50 hover:text-red-600"
                                  aria-label={`Delete ${lead.display_name || lead.email || "lead"}`}
                                  onClick={() => onDeleteLead(lead)}
                                >
                                  <Trash2 className="h-4 w-4" />
                                </button>
                              </TooltipTrigger>
                              <TooltipContent side="top">Delete lead</TooltipContent>
                            </Tooltip>
                          )}
                          </div>
                        ) : null}
                      </TableCell>
                    )}
                  </TableRow>
                );
              })}
            </TableBody>
          </Table>
          </div>

          <TableListPagination
            className="border-t border-gray-100 bg-white px-3 py-2.5 dark:border-border dark:bg-card"
            rangeStart={(currentPage - 1) * pageSize + 1}
            rangeEnd={Math.min(currentPage * pageSize, totalCount)}
            totalCount={totalCount}
            itemLabel="prospects"
            onPrevPage={onPrevPage}
            onNextPage={onNextPage}
            pageSize={pageSize}
            onPageSizeChange={onPageSizeChange}
            prevDisabled={currentPage <= 1}
            nextDisabled={currentPage * pageSize >= totalCount || totalCount === 0}
            loading={loading && leads.length > 0}
          />
        </div>
      </div>

      <LeadNotesSheet
        open={notesSheetOpen}
        onOpenChange={(open) => {
          if (!open) {
            const closedId = notesLead?.id ? String(notesLead.id) : null;
            setNotesLead(null);
            if (closedId) void onRefreshLeadNotes?.(closedId);
          }
        }}
        lead={notesLead}
        workspaceId={workspaceId}
        canEdit={canEditLeads}
      />
    </TooltipProvider>
  );
}
