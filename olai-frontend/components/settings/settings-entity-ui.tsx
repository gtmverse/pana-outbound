// @ts-nocheck
import { Search, X } from "lucide-react";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { SettingsListPagination } from "@/components/settings/settings-list-pagination";
import { cn } from "@/lib/utils";

export function FieldLabel({ htmlFor, children }) {
  return (
    <Label
      htmlFor={htmlFor}
      className="mb-1.5 block text-sm font-medium text-gray-900"
    >
      {children}
    </Label>
  );
}

export function formatSettingsDateTime(dateString) {
  if (!dateString) return "—";
  const date = new Date(dateString);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function useCanManageSettings(userData) {
  const isAdmin = userData?.permissions?.is_workspace_admin === true;
  const isOwner =
    userData?.user?.id != null &&
    userData?.active_workspace?.owner != null &&
    String(userData.user.id) === String(userData.active_workspace.owner);
  return isAdmin || isOwner;
}

/** @deprecated Use usePermissions(workspaceId).canManageEventContent for data-model/content settings. */
export function useCanManageSettingsLegacy(userData) {
  return useCanManageSettings(userData);
}

export const settingsSheetContentClass =
  "flex w-full flex-col gap-0 overflow-hidden p-0 sm:max-w-md";
export const settingsSheetHeaderClass =
  "border-b border-gray-200 px-6 py-4 text-left";
export const settingsSheetBodyClass =
  "min-h-0 flex-1 space-y-4 overflow-y-auto px-6 py-5";
export const settingsSheetFooterClass =
  "mt-auto flex shrink-0 justify-end gap-2 border-t border-gray-200 bg-gray-50/60 px-6 py-4";

export function SettingsEntityPageHeader({
  title,
  subtitle,
  action,
  canManage,
}) {
  return (
    <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
          {title}
        </h1>
        {subtitle ? (
          <p className="mt-1 text-sm text-gray-500">{subtitle}</p>
        ) : null}
      </div>
      {canManage === false ? (
        <span className="shrink-0 rounded-full bg-gray-100 px-3 py-1 text-xs font-medium text-gray-600">
          View only
        </span>
      ) : (
        action ?? null
      )}
    </div>
  );
}

export function SettingsEntitySearch({
  value,
  onChange,
  placeholder,
  className,
}) {
  return (
    <div className={cn("relative mb-4 max-w-md", className)}>
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
      <Input
        type="search"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-10 rounded-lg border-gray-200 bg-white pl-9 pr-9"
      />
      {value ? (
        <button
          type="button"
          onClick={() => onChange("")}
          className="absolute right-2 top-1/2 flex h-7 w-7 -translate-y-1/2 items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-700"
          aria-label="Clear search"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      ) : null}
    </div>
  );
}

export function SettingsEntityTableShell({ children, tableClassName, className }) {
  return (
    <div
      className={cn(
        "overflow-hidden rounded-lg border border-gray-200 bg-white",
        className,
      )}
    >
      <Table
        containerClassName="border-0 rounded-none"
        className={cn("text-sm", tableClassName)}
      >
        {children}
      </Table>
    </div>
  );
}

export function SettingsEntityTableHead({ children, className }) {
  return (
    <TableHead
      className={cn(
        "h-11 px-5 text-xs font-semibold uppercase tracking-wide text-gray-500",
        className,
      )}
    >
      {children}
    </TableHead>
  );
}

export function SettingsEntityTableCell({ children, className }) {
  return (
    <TableCell
      className={cn("px-5 py-3.5 align-middle text-sm text-gray-600", className)}
    >
      {children}
    </TableCell>
  );
}

export function SettingsEntityEmptyRow({ colSpan, children }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell
        colSpan={colSpan}
        className="py-12 text-center text-sm text-gray-500"
      >
        {children}
      </TableCell>
    </TableRow>
  );
}

export function SettingsEntityLoadingRow({ colSpan, label }) {
  return (
    <TableRow className="hover:bg-transparent">
      <TableCell
        colSpan={colSpan}
        className="h-24 text-center text-sm text-gray-500"
      >
        {label}
      </TableCell>
    </TableRow>
  );
}

export function SettingsEntityPagination({
  show,
  rangeStart,
  rangeEnd,
  totalCount,
  currentPage,
  totalPages,
  onPageChange,
  itemLabel,
  pageSize,
  onPageSizeChange,
}) {
  if (!show || totalCount <= 0) return null;
  return (
    <div className="mt-3">
      <SettingsListPagination
        rangeStart={rangeStart}
        rangeEnd={rangeEnd}
        totalCount={totalCount}
        currentPage={currentPage}
        totalPages={totalPages}
        onPageChange={onPageChange}
        itemLabel={itemLabel}
        pageSize={pageSize}
        onPageSizeChange={onPageSizeChange}
      />
    </div>
  );
}

export function SettingsPrimaryButton({ children, ...props }) {
  return (
    <Button
      type="button"
      className="h-9 shrink-0 rounded-lg px-4 text-sm"
      {...props}
    >
      {children}
    </Button>
  );
}

export function SettingsPillTabs({
  tabs,
  activeId,
  onChange,
  ariaLabel = "Sections",
  showDividerAfterFirst = true,
  centered = false,
}) {
  return (
    <div className="mb-4">
      <div
        className={cn(
          "flex min-h-10 flex-wrap items-end gap-2",
          centered && "justify-center",
        )}
        role="tablist"
        aria-label={ariaLabel}
      >
        {tabs.map((tab, index) => {
          const isActive = activeId === tab.id;

          return (
            <div key={tab.id} className="flex items-end">
              {showDividerAfterFirst && index === 1 ? (
                <div
                  className="mx-2.5 mb-2 hidden h-5 w-px shrink-0 bg-gray-200 sm:block"
                  aria-hidden
                />
              ) : null}
              <button
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => onChange(tab.id)}
                className={cn(
                  "flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                  isActive
                    ? "bg-gray-100 text-gray-900"
                    : "text-gray-900 hover:bg-gray-100",
                )}
              >
                <span>{tab.label}</span>
                {typeof tab.count === "number" ? (
                  <span
                    className={cn(
                      "min-w-[1.375rem] rounded px-1.5 py-0.5 text-center text-xs font-medium tabular-nums",
                      isActive
                        ? "bg-white text-gray-600"
                        : "bg-gray-100 text-gray-500",
                    )}
                  >
                    {tab.count > 99 ? "99+" : tab.count}
                  </span>
                ) : null}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function SettingsUnderlineTabs({
  tabs,
  activeId,
  onChange,
  ariaLabel = "Sections",
}) {
  return (
    <div className="mb-6 border-b border-gray-200">
      <div
        className="flex flex-wrap gap-6"
        role="tablist"
        aria-label={ariaLabel}
      >
        {tabs.map((tab) => {
          const isActive = activeId === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={isActive}
              onClick={() => onChange(tab.id)}
              className={cn(
                "-mb-px flex items-center gap-2 border-b-2 pb-3 text-sm font-medium transition-colors",
                isActive
                  ? "border-gray-900 text-gray-900"
                  : "border-transparent text-gray-900 hover:text-gray-900",
              )}
            >
              {tab.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
