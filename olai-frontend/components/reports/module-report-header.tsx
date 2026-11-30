// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import {
  CalendarRange,
  ChevronDown,
  Bookmark,
  Trash2,
  Download,
  FileSpreadsheet,
  FileText,
} from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import InsightsRangeCalendar from "@/components/insights/InsightsRangeCalendar";
import type { ModuleReportDatePreset } from "@/components/reports/lib/module-report-types";
import type { SavedReportView } from "@/components/reports/lib/module-report-types";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

function periodButtonLabel(
  datePreset: ModuleReportDatePreset,
  rangeStartStr: string,
  rangeEndStr: string,
) {
  if (datePreset === "last7") return "Last 7 days";
  if (datePreset === "last30") return "Last 30 days";
  if (datePreset === "quarter") return "This quarter";
  if (datePreset === "year") return "This year";
  if (!rangeStartStr || !rangeEndStr) return "Custom range";
  const s = new Date(`${rangeStartStr}T12:00:00`);
  const e = new Date(`${rangeEndStr}T12:00:00`);
  const opts = { month: "short", day: "numeric", year: "numeric" };
  return `${s.toLocaleDateString("en-US", opts)} – ${e.toLocaleDateString("en-US", opts)}`;
}

export type ModuleReportFilterSelect = {
  key: string;
  label: string;
  value: string;
  options: { value: string; label: string }[];
  onChange: (value: string) => void;
};

interface ModuleReportHeaderProps {
  datePreset: ModuleReportDatePreset;
  rangeStartStr: string;
  rangeEndStr: string;
  onDatePresetChange: (preset: ModuleReportDatePreset) => void;
  onCustomRangeChange: (start: string, end: string) => void;
  filterSelects?: ModuleReportFilterSelect[];
  savedViews?: SavedReportView[];
  activeViewId?: string;
  onApplySavedView?: (view: SavedReportView) => void;
  onSaveCurrentView?: (title: string) => Promise<void>;
  onDeleteSavedView?: (viewId: string) => Promise<void>;
  isRefreshing?: boolean;
  onExportCsv?: () => void;
  onExportPdf?: () => void;
  isExporting?: boolean;
}

export function ModuleReportHeader({
  datePreset,
  rangeStartStr,
  rangeEndStr,
  onDatePresetChange,
  onCustomRangeChange,
  filterSelects = [],
  savedViews = [],
  activeViewId = "default",
  onApplySavedView,
  onSaveCurrentView,
  onDeleteSavedView,
  isRefreshing = false,
  onExportCsv,
  onExportPdf,
  isExporting = false,
}: ModuleReportHeaderProps) {
  const [saveOpen, setSaveOpen] = useState(false);
  const [saveTitle, setSaveTitle] = useState("");
  const [saving, setSaving] = useState(false);
  const [dateMenuOpen, setDateMenuOpen] = useState(false);
  const [pickingCustomRange, setPickingCustomRange] = useState(false);

  const activeSaved = useMemo(
    () => savedViews.find((v) => v.id === activeViewId),
    [savedViews, activeViewId],
  );

  // Nested Popover inside DropdownMenu portals outside the menu; hovering the
  // calendar closes the menu. Keep the calendar inline instead.
  useEffect(() => {
    if (!dateMenuOpen) setPickingCustomRange(false);
  }, [dateMenuOpen]);

  const handleSave = async () => {
    if (!onSaveCurrentView || !saveTitle.trim()) return;
    setSaving(true);
    try {
      await onSaveCurrentView(saveTitle.trim());
      toast.success("Report view saved");
      setSaveOpen(false);
      setSaveTitle("");
    } catch (e) {
      toast.error(e?.message || "Failed to save view");
    } finally {
      setSaving(false);
    }
  };

  return (
    <>
      <div className="flex flex-col gap-3 sm:flex-row sm:flex-wrap sm:items-center sm:justify-between">
        <div className="flex flex-wrap items-center gap-2">
          <DropdownMenu
            modal={false}
            open={dateMenuOpen}
            onOpenChange={setDateMenuOpen}
          >
            <DropdownMenuTrigger asChild>
              <Button
                variant="outline"
                size="sm"
                className="h-9 gap-1.5 text-sm font-normal"
              >
                <CalendarRange className="h-4 w-4 text-gray-500" />
                {periodButtonLabel(datePreset, rangeStartStr, rangeEndStr)}
                <ChevronDown className="h-3.5 w-3.5 text-gray-400" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent
              align="start"
              className={pickingCustomRange ? "w-auto p-0" : "w-48"}
              onCloseAutoFocus={(e) => e.preventDefault()}
            >
              {pickingCustomRange ? (
                <div
                  className="p-3"
                  // Prevent Radix from treating calendar clicks as outside the menu.
                  onPointerDown={(e) => e.stopPropagation()}
                >
                  <InsightsRangeCalendar
                    startStr={rangeStartStr}
                    endStr={rangeEndStr}
                    onRangeComplete={(start, end) => {
                      onCustomRangeChange(start, end);
                      setDateMenuOpen(false);
                      setPickingCustomRange(false);
                    }}
                  />
                </div>
              ) : (
                <>
                  <DropdownMenuItem onClick={() => onDatePresetChange("last7")}>
                    Last 7 days
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onDatePresetChange("last30")}>
                    Last 30 days
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onDatePresetChange("quarter")}>
                    This quarter
                  </DropdownMenuItem>
                  <DropdownMenuItem onClick={() => onDatePresetChange("year")}>
                    This year
                  </DropdownMenuItem>
                  <DropdownMenuSeparator />
                  <DropdownMenuItem
                    onSelect={(e) => {
                      e.preventDefault();
                      setPickingCustomRange(true);
                    }}
                  >
                    Custom range…
                  </DropdownMenuItem>
                </>
              )}
            </DropdownMenuContent>
          </DropdownMenu>

          {filterSelects.map((f) => {
            const selectedLabel =
              f.options.find((opt) => opt.value === f.value)?.label || f.label;
            return (
              <DropdownMenu key={f.key} modal={false}>
                <DropdownMenuTrigger asChild>
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-9 min-w-[140px] max-w-[200px] justify-between gap-1.5 text-sm font-normal"
                  >
                    <span className="truncate">{selectedLabel}</span>
                    <ChevronDown className="h-3.5 w-3.5 shrink-0 text-gray-400" />
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent
                  align="start"
                  className="max-h-72 w-[220px] overflow-y-auto"
                >
                  {f.options.map((opt) => (
                    <DropdownMenuItem
                      key={opt.value}
                      className="cursor-pointer"
                      onSelect={() => f.onChange(opt.value)}
                    >
                      {opt.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>
            );
          })}

          {isRefreshing ? (
            <span className="text-xs text-gray-400">Updating…</span>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {onExportCsv || onExportPdf ? (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className="h-9 gap-1.5"
                  disabled={isExporting}
                >
                  <Download className="h-4 w-4" />
                  {isExporting ? "Exporting…" : "Export"}
                  <ChevronDown className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-44">
                {onExportCsv ? (
                  <DropdownMenuItem onClick={onExportCsv}>
                    <FileSpreadsheet className="mr-2 h-4 w-4" />
                    Download CSV
                  </DropdownMenuItem>
                ) : null}
                {onExportPdf ? (
                  <DropdownMenuItem onClick={() => void onExportPdf()}>
                    <FileText className="mr-2 h-4 w-4" />
                    Download PDF
                  </DropdownMenuItem>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}

          {onSaveCurrentView || savedViews.length > 0 ? (
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" size="sm" className="h-9 gap-1.5">
                  <Bookmark className="h-4 w-4" />
                  {activeSaved?.title || "Saved views"}
                  <ChevronDown className="h-3.5 w-3.5" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem
                  onClick={() =>
                    onApplySavedView?.({ id: "default", title: "Default", filters: {} })
                  }
                >
                  Default
                </DropdownMenuItem>
                {savedViews.map((view) => (
                  <DropdownMenuItem
                    key={view.id}
                    className="flex items-center justify-between gap-2"
                    onClick={() => onApplySavedView?.(view)}
                  >
                    <span className="truncate">{view.title}</span>
                    {onDeleteSavedView ? (
                      <button
                        type="button"
                        className="rounded p-0.5 text-gray-400 hover:text-red-600"
                        aria-label="Delete saved view"
                        onClick={(e) => {
                          e.stopPropagation();
                          void onDeleteSavedView(view.id);
                        }}
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    ) : null}
                  </DropdownMenuItem>
                ))}
                {onSaveCurrentView ? (
                  <>
                    <DropdownMenuSeparator />
                    <DropdownMenuItem onClick={() => setSaveOpen(true)}>
                      Save current filters…
                    </DropdownMenuItem>
                  </>
                ) : null}
              </DropdownMenuContent>
            </DropdownMenu>
          ) : null}
        </div>
      </div>

      <Dialog open={saveOpen} onOpenChange={setSaveOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Save report view</DialogTitle>
          </DialogHeader>
          <div className="space-y-2 py-2">
            <Label htmlFor="report-view-title">Name</Label>
            <Input
              id="report-view-title"
              value={saveTitle}
              onChange={(e) => setSaveTitle(e.target.value)}
              placeholder="e.g. Q2 demos by source"
              onKeyDown={(e) => {
                if (e.key === "Enter") void handleSave();
              }}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setSaveOpen(false)}>
              Cancel
            </Button>
            <Button onClick={() => void handleSave()} disabled={saving || !saveTitle.trim()}>
              {saving ? "Saving…" : "Save"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
