import { ChevronLeft, ChevronRight } from "lucide-react";
import { InlineLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";

export const DEFAULT_PAGE_SIZE = 10;
export const PAGE_SIZE_OPTIONS = [10, 50, 100, 200] as const;

type TableListPaginationProps = {
  rangeStart: number;
  rangeEnd: number;
  totalCount: number;
  itemLabel: string;
  onPrevPage: () => void;
  onNextPage: () => void;
  prevDisabled?: boolean;
  nextDisabled?: boolean;
  loading?: boolean;
  className?: string;
  /** Current page size. The size picker shows only when `onPageSizeChange` is set. */
  pageSize?: number;
  onPageSizeChange?: (pageSize: number) => void;
  pageSizeOptions?: readonly number[];
};

export function PageSizeSelect({
  pageSize,
  onPageSizeChange,
  options = PAGE_SIZE_OPTIONS,
  disabled = false,
}: {
  pageSize: number;
  onPageSizeChange: (pageSize: number) => void;
  options?: readonly number[];
  disabled?: boolean;
}) {
  const values = options.includes(pageSize)
    ? options
    : [...options, pageSize].sort((a, b) => a - b);
  return (
    <div className="inline-flex items-center gap-2 text-sm text-gray-500">
      <span className="whitespace-nowrap">Rows per page</span>
      <Select
        value={String(pageSize)}
        onValueChange={(value) => onPageSizeChange(Number(value))}
        disabled={disabled}
      >
        <SelectTrigger
          className="h-8 w-[4.5rem] rounded-md text-sm tabular-nums"
          aria-label="Rows per page"
        >
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {values.map((size) => (
            <SelectItem key={size} value={String(size)}>
              {size}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function TableListPagination({
  rangeStart,
  rangeEnd,
  totalCount,
  itemLabel,
  onPrevPage,
  onNextPage,
  prevDisabled = false,
  nextDisabled = false,
  loading = false,
  className,
  pageSize,
  onPageSizeChange,
  pageSizeOptions,
}: TableListPaginationProps) {
  return (
    <div
      className={cn(
        "flex flex-wrap items-center justify-end gap-x-4 gap-y-2",
        className,
      )}
    >
      {onPageSizeChange ? (
        <PageSizeSelect
          pageSize={pageSize ?? DEFAULT_PAGE_SIZE}
          onPageSizeChange={onPageSizeChange}
          options={pageSizeOptions}
          disabled={loading}
        />
      ) : null}
      <div className="inline-flex items-center gap-2">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 rounded-md text-gray-600 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-40"
          disabled={prevDisabled || loading}
          onClick={onPrevPage}
          aria-label="Previous page"
        >
          <ChevronLeft className="h-4 w-4" />
        </Button>
        <span className="min-w-[10rem] px-2 text-center text-sm text-gray-500">
          {loading ? (
            <span className="inline-flex items-center justify-center gap-2 font-medium text-gray-600">
              <InlineLoader />
              Loading…
            </span>
          ) : totalCount === 0 ? (
            <>
              <span className="font-medium tabular-nums text-gray-900">0</span>{" "}
              {itemLabel}
            </>
          ) : (
            <>
              Showing{" "}
              <span className="font-medium tabular-nums text-gray-900">
                {rangeStart}–{rangeEnd}
              </span>{" "}
              of{" "}
              <span className="font-medium tabular-nums text-gray-900">
                {totalCount}
              </span>{" "}
              {itemLabel}
            </>
          )}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          className="h-8 w-8 rounded-md text-gray-600 hover:bg-gray-50 hover:text-gray-900 disabled:opacity-40"
          disabled={nextDisabled || loading}
          onClick={onNextPage}
          aria-label="Next page"
        >
          <ChevronRight className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}
