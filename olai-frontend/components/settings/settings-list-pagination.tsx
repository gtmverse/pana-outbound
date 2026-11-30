import { TableListPagination } from "@/components/ui/table-list-pagination";
import { cn } from "@/lib/utils";

type SettingsListPaginationProps = {
  rangeStart: number;
  rangeEnd: number;
  totalCount: number;
  currentPage: number;
  totalPages: number;
  onPageChange: (page: number) => void;
  itemLabel?: string;
  className?: string;
  pageSize?: number;
  onPageSizeChange?: (pageSize: number) => void;
};

function formatItemLabel(count: number, itemLabel: string): string {
  if (count === 1) return itemLabel;
  if (itemLabel.endsWith("s")) return itemLabel;
  return `${itemLabel}s`;
}

export function SettingsListPagination({
  rangeStart,
  rangeEnd,
  totalCount,
  currentPage,
  totalPages,
  onPageChange,
  itemLabel = "item",
  className,
  pageSize,
  onPageSizeChange,
}: SettingsListPaginationProps) {
  const label = formatItemLabel(totalCount, itemLabel);
  const atFirstPage = currentPage <= 1;
  const atLastPage = currentPage >= totalPages || totalCount === 0;

  return (
    <TableListPagination
      rangeStart={rangeStart}
      rangeEnd={rangeEnd}
      totalCount={totalCount}
      itemLabel={label}
      onPrevPage={() => onPageChange(currentPage - 1)}
      onNextPage={() => onPageChange(currentPage + 1)}
      prevDisabled={atFirstPage}
      nextDisabled={atLastPage}
      className={cn(className)}
      pageSize={pageSize}
      onPageSizeChange={onPageSizeChange}
    />
  );
}
