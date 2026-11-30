// @ts-nocheck
import { RefreshCw, Sparkles, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { SettingsListPagination } from "@/components/settings/settings-list-pagination";
import { PAGE_SIZE_OPTIONS } from "@/components/ui/table-list-pagination";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { SIGNAL_TYPE_META } from "./constants";
import {
  displayName,
  formatSignalContext,
  parseHeadline,
  scoreColor,
} from "./utils";
import {
  stickyNameCellClass,
  stickyNameHeaderClass,
  stickySelectCellClass,
  stickySelectHeaderClass,
} from "./sticky-signal-table-columns";

function IcpBadge({ status }) {
  if (!status || status === "unknown") return <span className="text-xs text-gray-400">—</span>;
  const label =
    status === "strong" ? "ICP match" : status === "partial" ? "Partial" : "Weak ICP";
  return (
    <Badge
      variant="outline"
      className={cn(
        "text-xs font-normal",
        status === "strong" && "border-green-200 bg-green-50 text-green-800",
        status === "partial" && "border-amber-200 bg-amber-50 text-amber-900",
      )}
    >
      {label}
    </Badge>
  );
}

function ScoreBadge({ score }) {
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums",
        scoreColor(score),
      )}
    >
      {score}
    </span>
  );
}

export function SignalsTable({
  signals,
  selectedIds,
  onToggleSelect,
  onToggleSelectAll,
  allSelected,
  enrichingId,
  onEnrich,
  onDismiss,
  pagination,
  emptyMessage,
}) {
  const columnCount = 8;

  return (
    <div className="space-y-3">
      <div className="overflow-hidden rounded-xl border border-gray-200 bg-white">
        <Table containerClassName="border-0 rounded-none">
          <TableHeader className="bg-gray-50">
            <TableRow>
              <TableHead className={stickySelectHeaderClass()}>
                <Checkbox
                  checked={allSelected}
                  onCheckedChange={onToggleSelectAll}
                  disabled={signals.length === 0}
                  aria-label="Select all signals on this page"
                />
              </TableHead>
              <TableHead className={cn(stickyNameHeaderClass(), "font-semibold")}>
                Name
              </TableHead>
              <TableHead className="min-w-[12rem] font-semibold">Title · Company</TableHead>
              <TableHead className="min-w-[7rem] font-semibold">Signal type</TableHead>
              <TableHead className="w-16 font-semibold">Score</TableHead>
              {/* <TableHead className="min-w-[6rem] font-semibold">ICP</TableHead> */}
              <TableHead className="min-w-[8rem] font-semibold">Timing</TableHead>
              <TableHead className="min-w-[9rem] text-right font-semibold">Actions</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {signals.length === 0 && emptyMessage ? (
              <TableRow>
                <TableCell
                  colSpan={columnCount}
                  className="py-12 text-center text-sm text-gray-500"
                >
                  {emptyMessage}
                </TableCell>
              </TableRow>
            ) : null}
            {signals.map((signal) => {
              const name = displayName(signal);
              const { title, company } = parseHeadline(signal.social_headline);
              const headline =
                [title, company].filter(Boolean).join(" · ") ||
                signal.social_headline ||
                "—";
              const meta = SIGNAL_TYPE_META[signal.signal_type];
              const timing = formatSignalContext(signal).split(" · ").pop();
              const isSelected = selectedIds.has(signal.id);
              const enriching = enrichingId === signal.id;
              const selectable = !signal.enrichment_status;
              const isCompany = signal.author_kind === "company";

              return (
                <TableRow
                  key={signal.id}
                  className={cn("group", isSelected && "bg-primary/5")}
                >
                  <TableCell
                    className={stickySelectCellClass(isSelected)}
                    onClick={(e) => e.stopPropagation()}
                  >
                    <Checkbox
                      checked={isSelected}
                      onCheckedChange={() => onToggleSelect(signal.id)}
                      disabled={!selectable}
                      aria-label={`Select ${displayName(signal)}`}
                    />
                  </TableCell>
                  <TableCell className={cn(stickyNameCellClass(isSelected), "truncate")}>
                    {name}
                  </TableCell>
                  <TableCell className="text-sm text-gray-600 max-w-[14rem] truncate">
                    {headline}
                  </TableCell>
                  <TableCell>
                    {meta ? (
                      <span className={cn("inline-flex rounded-full px-2 py-0.5 text-xs font-medium", meta.className)}>
                        {meta.label}
                      </span>
                    ) : (
                      signal.signal_type
                    )}
                  </TableCell>
                  <TableCell>
                    <ScoreBadge score={signal.signal_score} />
                  </TableCell>
                  {/* <TableCell>
                    <IcpBadge status={signal.icp_match_status} />
                  </TableCell> */}
                  <TableCell className="text-xs text-gray-500">{timing}</TableCell>
                  <TableCell className="text-right">
                    <div className="flex justify-end gap-1">
                      <Button
                        size="sm"
                        variant="outline"
                        disabled={enriching || signal.enrichment_status === "in_progress"}
                        onClick={() => onEnrich(signal)}
                      >
                        {enriching || signal.enrichment_status === "in_progress" ? (
                          <>
                            <RefreshCw className="h-3.5 w-3.5 animate-spin" />
                            Enriching
                          </>
                        ) : (
                          <>
                            <Sparkles className="h-3.5 w-3.5 mr-1" />
                            {isCompany ? "Enrich profile" : "Enrich"}
                          </>
                        )}
                      </Button>
                      <Button
                        size="sm"
                        variant="ghost"
                        className="text-gray-500"
                        onClick={() => onDismiss(signal.id)}
                      >
                        <X className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>

      {pagination && pagination.totalCount > PAGE_SIZE_OPTIONS[0] && (
        <SettingsListPagination
          rangeStart={pagination.rangeStart}
          rangeEnd={pagination.rangeEnd}
          totalCount={pagination.totalCount}
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          onPageChange={pagination.onPageChange}
          pageSize={pagination.pageSize}
          onPageSizeChange={pagination.onPageSizeChange}
          itemLabel="signal"
        />
      )}
    </div>
  );
}
