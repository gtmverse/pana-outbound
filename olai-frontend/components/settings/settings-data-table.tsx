import { cn } from "@/lib/utils";
import { SettingsListPagination } from "@/components/settings/settings-list-pagination";

type SettingsDataTableProps = {
  children: React.ReactNode;
  pagination?: {
    rangeStart: number;
    rangeEnd: number;
    totalCount: number;
    currentPage: number;
    totalPages: number;
    onPageChange: (page: number) => void;
    itemLabel?: string;
    pageSize?: number;
    onPageSizeChange?: (pageSize: number) => void;
  };
  className?: string;
};

export function SettingsDataTable({
  children,
  pagination,
  className,
}: SettingsDataTableProps) {
  return (
    <div className={cn("flex flex-col gap-4", className)}>
      <div className="overflow-hidden rounded-xl border border-gray-200/80 bg-card shadow-sm">
        <div className="overflow-x-auto">
          <table className="w-full">{children}</table>
        </div>
      </div>
      {pagination ? (
        <SettingsListPagination
          rangeStart={pagination.rangeStart}
          rangeEnd={pagination.rangeEnd}
          totalCount={pagination.totalCount}
          currentPage={pagination.currentPage}
          totalPages={pagination.totalPages}
          onPageChange={pagination.onPageChange}
          itemLabel={pagination.itemLabel}
          pageSize={pagination.pageSize}
          onPageSizeChange={pagination.onPageSizeChange}
        />
      ) : null}
    </div>
  );
}
