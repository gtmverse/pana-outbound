// @ts-nocheck
import { useState, useEffect, useRef } from "react";
import { Search, Filter, Trash2, ChevronDown } from "lucide-react";
import { Button } from "@/components/ui/button";
import { BUDGET_TABLE_COLUMNS } from "@/lib/budgets-table-columns";
import { SortDropdown } from "@/components/ui/sort-dropdown";
import {
  BUDGET_SORT_OPTIONS,
  DEFAULT_BUDGETS_ORDERING,
} from "@/lib/expenses-sort-options";
import { LeadsColumnSettingsPopover } from "@/components/leads/LeadsColumnSettingsPopover";
import {
  DEFAULT_BUDGETS_VIEW_ID,
  DEFAULT_BUDGETS_VIEW_LABEL,
} from "@/lib/budgets-table-views";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";

export function BudgetFilters({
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
  canViewBudgets = true,
  ordering = DEFAULT_BUDGETS_ORDERING,
  onOrderingChange,
  onAddCondition,
  conditionCount = 0,
  hasUnsavedViewChanges = false,
  activeViewLabel = DEFAULT_BUDGETS_VIEW_LABEL,
  activeViewId = DEFAULT_BUDGETS_VIEW_ID,
  defaultViewId = DEFAULT_BUDGETS_VIEW_ID,
  builtInViewLabel = DEFAULT_BUDGETS_VIEW_LABEL,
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
}) {
  const [search, setSearch] = useState(initialFilters?.search || "");

  const [debouncedSearch, setDebouncedSearch] = useState(search);
  useEffect(() => {
    const timer = setTimeout(() => setDebouncedSearch(search), 500);
    return () => clearTimeout(timer);
  }, [search]);

  const skipInitialFilterSync = useRef(true);
  const onFilterChangeRef = useRef(onFilterChange);
  onFilterChangeRef.current = onFilterChange;

  useEffect(() => {
    if (!canViewBudgets) return;
    if (skipInitialFilterSync.current) {
      skipInitialFilterSync.current = false;
      return;
    }
    onFilterChangeRef.current({
      search: debouncedSearch,
    });
  }, [debouncedSearch, canViewBudgets]);

  const showViewsUi =
    typeof onApplyDefaultView === "function" &&
    typeof onApplySavedView === "function" &&
    typeof onCreateNewView === "function";

  return (
    <div className="mb-3 w-full shrink-0">
      <div className="flex w-full flex-wrap items-center justify-between gap-2">
        <div className="relative min-w-[200px] w-full sm:w-72 sm:max-w-xs">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
          <input
            type="search"
            placeholder="Search budgets..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            autoComplete="off"
            className="h-9 w-full rounded-md border border-[#e5e7eb] bg-white pl-9 pr-3 text-sm text-gray-900 placeholder:text-gray-400 focus:border-gray-300 focus:outline-none focus:ring-1 focus:ring-gray-200"
          />
        </div>

        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          {showViewsUi && hasUnsavedViewChanges && (
            <>
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-xl text-xs font-semibold"
                onClick={onDiscardUnsavedViewChanges}
              >
                Discard changes
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-xl border-primary/20 bg-primary/10 text-xs font-semibold text-primary hover:bg-primary/20"
                onClick={onUnsavedViewSave}
              >
                Save this view
              </Button>
            </>
          )}

          {showViewsUi ? (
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
                  {activeViewId === defaultViewId ? "✓ " : ""}
                  {builtInViewLabel}
                </DropdownMenuItem>
                {savedViews.map((v) => (
                  <div
                    key={v.id}
                    className="flex w-full items-center gap-0.5"
                  >
                    <DropdownMenuItem
                      className="min-w-0 flex-1 gap-2 pr-0"
                      onSelect={() => onApplySavedView(v)}
                    >
                      {activeViewId === v.id ? "✓ " : ""}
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
                          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-gray-500 outline-none hover:bg-gray-100 hover:text-gray-900"
                          onPointerDown={(e) => e.preventDefault()}
                          aria-label={`Actions for ${v.title}`}
                        >
                          •••
                        </button>
                      </PopoverTrigger>
                      <PopoverContent
                        className="w-44 p-1"
                        align="end"
                        side="right"
                      >
                        <button
                          type="button"
                          className="flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm text-gray-900 hover:bg-gray-100"
                          onClick={() => {
                            setViewActionsId?.(null);
                            onEditView?.(v.id);
                          }}
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          className="flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm text-gray-900 hover:bg-gray-100"
                          onClick={() => onDuplicateView?.(v)}
                        >
                          Duplicate
                        </button>
                        <div className="my-1 h-px bg-gray-100" />
                        <button
                          type="button"
                          className="flex w-full items-center rounded-sm px-2 py-1.5 text-left text-sm text-red-600 hover:bg-red-50"
                          onClick={() => onDeleteView?.(v)}
                        >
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
              columns={BUDGET_TABLE_COLUMNS}
              visibility={columnVisibility}
              displayOrder={
                columnDisplayOrder.length
                  ? columnDisplayOrder
                  : BUDGET_TABLE_COLUMNS.map((c) => c.id)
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
              options={BUDGET_SORT_OPTIONS}
              onOrderingChange={onOrderingChange}
            />
          ) : null}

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
