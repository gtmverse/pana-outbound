// @ts-nocheck
import { useState, useEffect, useRef } from "react";
import {
  Search,
  Filter,
  ArrowDownUp,
  Download,
  Loader2,
  FileDown,
  AlertCircle,
  CheckCircle2,
  Trash2,
  ChevronDown,
  Check,
  MoreVertical,
  Pencil,
  Copy,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuLabel,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import { Button } from "@/components/ui/button";
import { EXPENSE_TABLE_COLUMNS } from "@/lib/expenses-table-columns";
import { SortDropdown } from "@/components/ui/sort-dropdown";
import {
  DEFAULT_EXPENSES_ORDERING,
  EXPENSE_SORT_OPTIONS,
} from "@/lib/expenses-sort-options";
import { LeadsColumnSettingsPopover } from "@/components/leads/LeadsColumnSettingsPopover";
import {
  DEFAULT_EXPENSES_VIEW_ID,
  DEFAULT_EXPENSES_VIEW_LABEL,
} from "@/lib/expenses-table-views";

interface ExpenseFiltersProps {
  workspaceId: string;
  onFilterChange: (filters: any) => void;
  initialFilters?: any;
  children?: React.ReactNode;
  bulkToolbar?: {
    selectedCount: number;
    approvableCount: number;
    rejectableCount?: number;
    loading?: boolean;
    onBulkApprove?: () => void;
    onBulkReject?: () => void;
    onBulkDelete?: () => void;
    canApprove?: boolean;
    canDelete?: boolean;
  } | null;
  columnVisibility?: Record<string, boolean>;
  columnDisplayOrder?: string[];
  columnLabels?: Record<string, string>;
  onColumnVisibilityChange?: (columnId: string, visible: boolean) => void;
  onColumnOrderChange?: (nextOrder: string[]) => void;
  onColumnLabelChange?: (columnId: string, label: string) => void;
  onSelectAllColumns?: () => void;
  onDeselectAllColumns?: () => void;
  onResetColumns?: () => void;
  onExportSelected?: () => void;
  onExportAllMatching?: () => void;
  exporting?: boolean;
  totalExpenseCount?: number;
  onDownloadPdf?: () => void;
  pdfLoading?: boolean;
  canViewExpenses?: boolean;
  ordering?: string;
  onOrderingChange?: (ordering: string) => void;
  onAddCondition?: () => void;
  conditionCount?: number;
  hasUnsavedViewChanges?: boolean;
  activeViewLabel?: string;
  activeViewId?: string;
  defaultViewId?: string;
  builtInViewLabel?: string;
  savedViews?: any[];
  viewActionsId?: string | null;
  setViewActionsId?: (id: string | null) => void;
  onDiscardUnsavedViewChanges?: () => void;
  onUnsavedViewSave?: () => void;
  onApplyDefaultView?: () => void;
  onApplySavedView?: (view: any) => void;
  onEditView?: (viewId: string) => void;
  onDuplicateView?: (view: any) => void;
  onDeleteView?: (view: any) => void;
  onCreateNewView?: () => void;
  columns?: typeof EXPENSE_TABLE_COLUMNS;
}

export function ExpenseFilters({
  workspaceId: _workspaceId,
  onFilterChange,
  initialFilters,
  children,
  bulkToolbar,
  columnVisibility = {},
  columnDisplayOrder = [],
  columnLabels = {},
  onColumnVisibilityChange,
  onColumnOrderChange,
  onColumnLabelChange,
  onSelectAllColumns,
  onDeselectAllColumns,
  onResetColumns,
  onExportSelected,
  onExportAllMatching,
  exporting = false,
  totalExpenseCount = 0,
  onDownloadPdf,
  pdfLoading = false,
  canViewExpenses = true,
  ordering = DEFAULT_EXPENSES_ORDERING,
  onOrderingChange,
  onAddCondition,
  conditionCount = 0,
  hasUnsavedViewChanges = false,
  activeViewLabel = DEFAULT_EXPENSES_VIEW_LABEL,
  activeViewId = DEFAULT_EXPENSES_VIEW_ID,
  defaultViewId = DEFAULT_EXPENSES_VIEW_ID,
  builtInViewLabel = DEFAULT_EXPENSES_VIEW_LABEL,
  savedViews = [],
  viewActionsId = null,
  setViewActionsId,
  onDiscardUnsavedViewChanges,
  onUnsavedViewSave,
  onApplyDefaultView,
  onApplySavedView,
  onEditView,
  onDuplicateView,
  onDeleteView,
  onCreateNewView,
  columns = EXPENSE_TABLE_COLUMNS,
}: ExpenseFiltersProps) {
  const [search, setSearch] = useState(initialFilters?.search || "");
  const [exportOpen, setExportOpen] = useState(false);

  const [debouncedSearch, setDebouncedSearch] = useState(search);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 500);
    return () => clearTimeout(timer);
  }, [search]);

  const skipInitialFilterSync = useRef(true);
  const onFilterChangeRef = useRef(onFilterChange);
  onFilterChangeRef.current = onFilterChange;

  useEffect(() => {
    if (!canViewExpenses) return;
    if (skipInitialFilterSync.current) {
      skipInitialFilterSync.current = false;
      return;
    }
    onFilterChangeRef.current({
      search: debouncedSearch,
    });
  }, [debouncedSearch, canViewExpenses]);

  const selectedCount = bulkToolbar?.selectedCount ?? 0;

  return (
    <div className="mb-3 w-full shrink-0">
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-[200px] w-full sm:w-72 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            placeholder="Search expenses..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoComplete="off"
            className="h-9 w-full rounded-md border border-[#e5e7eb] bg-white pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-300 focus:outline-none focus:ring-1 focus:ring-gray-200"
          />
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {hasUnsavedViewChanges && onDiscardUnsavedViewChanges && onUnsavedViewSave ? (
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
                Save this view
              </button>
            </>
          ) : null}

          {onApplyDefaultView && onApplySavedView && onCreateNewView ? (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  className="flex h-9 max-w-[11rem] items-center gap-2 rounded-md border border-[#e5e7eb] bg-white px-3 text-sm font-medium text-gray-700 shadow-none transition-colors hover:bg-gray-50"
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
                <DropdownMenuItem
                  className="gap-2"
                  onSelect={onApplyDefaultView}
                >
                  {activeViewId === defaultViewId ? (
                    <Check className="h-4 w-4 shrink-0 text-primary" />
                  ) : (
                    <span className="inline-block w-4 shrink-0" />
                  )}
                  {builtInViewLabel}
                </DropdownMenuItem>
                {savedViews.length > 0 ? <DropdownMenuSeparator /> : null}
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
                      onOpenChange={(open) =>
                        setViewActionsId?.(open ? v.id : null)
                      }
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
                          onClick={() => {
                            setViewActionsId?.(null);
                            onEditView?.(v.id);
                          }}
                        >
                          <Pencil className="h-3.5 w-3.5 shrink-0" />
                          Edit
                        </button>
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-gray-900 hover:bg-gray-100"
                          onClick={() => onDuplicateView?.(v)}
                        >
                          <Copy className="h-3.5 w-3.5 shrink-0" />
                          Duplicate
                        </button>
                        <div className="my-1 h-px bg-gray-100" />
                        <button
                          type="button"
                          className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-red-600 hover:bg-red-50"
                          onClick={() => onDeleteView?.(v)}
                        >
                          <Trash2 className="h-3.5 w-3.5 shrink-0" />
                          Delete
                        </button>
                      </PopoverContent>
                    </Popover>
                  </div>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem
                  className="font-semibold"
                  onSelect={onCreateNewView}
                >
                  Save current as new view
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}

          {onColumnVisibilityChange &&
          onColumnOrderChange &&
          onColumnLabelChange &&
          onSelectAllColumns &&
          onDeselectAllColumns &&
          onResetColumns ? (
            <LeadsColumnSettingsPopover
              columns={columns}
              visibility={columnVisibility}
              displayOrder={
                columnDisplayOrder.length
                  ? columnDisplayOrder.filter((id) =>
                      columns.some((column) => column.id === id),
                    )
                  : columns.map((c) => c.id)
              }
              labels={columnLabels}
              onVisibilityChange={onColumnVisibilityChange}
              onOrderChange={onColumnOrderChange}
              onLabelChange={onColumnLabelChange}
              onSelectAll={onSelectAllColumns}
              onDeselectAll={onDeselectAllColumns}
              onReset={onResetColumns}
              resetLabel="default columns"
            />
          ) : null}

          {onOrderingChange ? (
            <SortDropdown
              ordering={ordering}
              options={EXPENSE_SORT_OPTIONS}
              onOrderingChange={onOrderingChange}
            />
          ) : null}

          <Popover open={exportOpen} onOpenChange={setExportOpen}>
            <PopoverTrigger asChild>
              <button
                type="button"
                className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-[#e5e7eb] bg-white text-gray-700 transition-colors hover:bg-gray-50"
                aria-label="Export expenses"
              >
                <ArrowDownUp className="h-4 w-4" />
              </button>
            </PopoverTrigger>
            <PopoverContent align="end" className="w-52 p-1">
              {onDownloadPdf && (
                <button
                  type="button"
                  className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 disabled:opacity-50"
                  disabled={pdfLoading}
                  onClick={() => {
                    setExportOpen(false);
                    onDownloadPdf();
                  }}
                >
                  {pdfLoading ? (
                    <Loader2 className="h-4 w-4 shrink-0 animate-spin text-gray-500" />
                  ) : (
                    <FileDown className="h-4 w-4 shrink-0 text-gray-500" />
                  )}
                  Download PDF report
                </button>
              )}
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 disabled:opacity-50"
                disabled={exporting || selectedCount === 0}
                onClick={() => {
                  setExportOpen(false);
                  onExportSelected?.();
                }}
              >
                {exporting ? (
                  <Loader2 className="h-4 w-4 shrink-0 animate-spin text-gray-500" />
                ) : (
                  <Download className="h-4 w-4 shrink-0 text-gray-500" />
                )}
                {selectedCount > 0
                  ? `Export selected (${selectedCount})`
                  : "Export selected"}
              </button>
              <button
                type="button"
                className="flex w-full items-center gap-2 rounded-md px-2.5 py-2 text-left text-sm text-gray-900 hover:bg-gray-100 disabled:opacity-50"
                disabled={exporting || totalExpenseCount === 0}
                onClick={() => {
                  setExportOpen(false);
                  onExportAllMatching?.();
                }}
              >
                <Download className="h-4 w-4 shrink-0 text-gray-500" />
                {totalExpenseCount > 0
                  ? `Export all matching (${totalExpenseCount})`
                  : "Export all matching"}
              </button>
            </PopoverContent>
          </Popover>

          <button
            type="button"
            onClick={onAddCondition}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-md border border-[#e5e7eb] bg-white px-3 text-sm font-medium text-gray-700 transition-colors hover:bg-gray-50"
          >
            <Filter className="h-4 w-4" />
            Filters
            {conditionCount > 0 && (
              <span className="ml-0.5 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-primary px-1 text-[10px] font-bold text-primary-foreground">
                {conditionCount}
              </span>
            )}
          </button>

          {bulkToolbar && bulkToolbar.selectedCount > 0 && (
            <>
              {bulkToolbar.canApprove &&
                bulkToolbar.approvableCount > 0 &&
                bulkToolbar.onBulkApprove && (
                  <Button
                    type="button"
                    size="sm"
                    disabled={bulkToolbar.loading}
                    className="h-9 shrink-0 gap-1.5 bg-[#00C350] text-sm font-medium text-white shadow-none hover:bg-[#00A844]"
                    onClick={bulkToolbar.onBulkApprove}
                  >
                    <CheckCircle2 className="h-4 w-4" />
                    Approve ({bulkToolbar.approvableCount})
                  </Button>
                )}
              {bulkToolbar.canApprove &&
                (bulkToolbar.rejectableCount ?? 0) > 0 &&
                bulkToolbar.onBulkReject && (
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    disabled={bulkToolbar.loading}
                    className="h-9 shrink-0 gap-1.5 border-[#e5e7eb] text-sm font-medium text-gray-700"
                    onClick={bulkToolbar.onBulkReject}
                  >
                    <AlertCircle className="h-4 w-4" />
                    Reject ({bulkToolbar.rejectableCount})
                  </Button>
                )}
              {bulkToolbar.canDelete && bulkToolbar.onBulkDelete && (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={bulkToolbar.loading}
                  className="h-9 shrink-0 gap-1.5 border-red-200 text-sm font-medium text-red-600 hover:bg-red-50 hover:text-red-700"
                  onClick={bulkToolbar.onBulkDelete}
                >
                  <Trash2 className="h-4 w-4" />
                  Delete ({bulkToolbar.selectedCount})
                </Button>
              )}
            </>
          )}

          {children}
        </div>
      </div>
    </div>
  );
}
