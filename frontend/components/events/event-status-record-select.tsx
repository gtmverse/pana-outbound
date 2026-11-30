import { ChevronDown, Loader2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { getStatusBadge } from "@/lib/eventUtils";
import { cn } from "@/lib/utils";

const STATUS_OPTIONS = [
  { value: "active", label: "Active" },
  { value: "completed", label: "Completed" },
] as const;

interface EventStatusRecordSelectProps {
  status?: string | null;
  canEdit?: boolean;
  busy?: boolean;
  onChange: (status: "active" | "completed") => Promise<void>;
}

export default function EventStatusRecordSelect({
  status,
  canEdit = false,
  busy = false,
  onChange,
}: EventStatusRecordSelectProps) {
  const statusKey = (status || "active").toLowerCase();
  const normalized =
    statusKey === "completed" ? "completed" : ("active" as const);
  const badge = getStatusBadge(normalized);

  const content = (
    <span
      className={cn(
        "inline-flex shrink-0 items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
        badge.bg,
        badge.text,
      )}
    >
      {badge.label}
    </span>
  );

  if (!canEdit) return content;

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="group/status flex shrink-0 items-center gap-0.5 rounded-md border border-transparent px-0.5 py-0.5 transition-colors hover:border-gray-200 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-200"
          disabled={busy}
        >
          {busy ? (
            <Loader2 className="h-3 w-3 animate-spin text-gray-400" />
          ) : (
            content
          )}
          <ChevronDown className="h-3 w-3 shrink-0 text-gray-400 opacity-0 transition-opacity group-hover/status:opacity-100" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-40">
        {STATUS_OPTIONS.map((option) => {
          const optionBadge = getStatusBadge(option.value);
          const isSelected = normalized === option.value;
          return (
            <DropdownMenuItem
              key={option.value}
              className={cn(
                "flex cursor-pointer items-center gap-2",
                isSelected && "bg-gray-50",
              )}
              onClick={() => {
                if (!isSelected) void onChange(option.value);
              }}
            >
              <span
                className={cn(
                  "inline-flex items-center rounded-md border px-1.5 py-0.5 text-[10px] font-medium",
                  optionBadge.bg,
                  optionBadge.text,
                )}
              >
                {option.label}
              </span>
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
