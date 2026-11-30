import { ChevronDown, ChevronUp } from "lucide-react";

interface SortableTableHeadProps {
  label: string;
  field: string;
  sortField: string;
  sortDirection: "asc" | "desc";
  onSort: (field: string) => void;
  className?: string;
  buttonClassName?: string;
}

export function SortableTableHead({
  label,
  field,
  sortField,
  sortDirection,
  onSort,
  className = "",
  buttonClassName = "",
}: SortableTableHeadProps) {
  const active = sortField === field;

  return (
    <button
      type="button"
      className={buttonClassName || "inline-flex items-center"}
      onClick={() => onSort(field)}
    >
      {label}
      {!active ? (
        <span className="ml-1 inline-flex flex-col items-center justify-center shrink-0 -space-y-1.5 leading-none text-gray-400 opacity-70">
          <ChevronUp className={`h-3 w-3 ${className}`} strokeWidth={2.25} />
          <ChevronDown className={`h-3 w-3 ${className}`} strokeWidth={2.25} />
        </span>
      ) : sortDirection === "desc" ? (
        <ChevronDown className={`ml-1 h-3.5 w-3.5 shrink-0 text-gray-700 ${className}`} />
      ) : (
        <ChevronUp className={`ml-1 h-3.5 w-3.5 shrink-0 text-gray-700 ${className}`} />
      )}
    </button>
  );
}
