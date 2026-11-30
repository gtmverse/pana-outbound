import { Check, ChevronDown, Loader2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLeadStatuses } from "@/hooks/useLeadStatuses";
import { statusLabel, statusPillClass } from "@/lib/lead-statuses";
import { cn } from "@/lib/utils";

interface StatusRecordSelectProps {
  workspaceId: string;
  status?: string | null;
  canEdit?: boolean;
  onSave: (slug: string) => Promise<void>;
}

export default function StatusRecordSelect({
  workspaceId,
  status,
  canEdit = false,
  onSave,
}: StatusRecordSelectProps) {
  const { statuses, statusMap, isLoading } = useLeadStatuses(workspaceId);
  const currentSlug = status || statuses[0]?.slug || "new";
  const pill = statusPillClass(currentSlug, statusMap);

  const content = (
    <span
      className={cn(pill.className, "inline-flex max-w-full truncate px-1.5 py-0.5 text-xs")}
      style={pill.style}
    >
      {statusLabel(currentSlug, statusMap)}
    </span>
  );

  if (!canEdit) {
    return content;
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="group/status flex min-w-0 items-center gap-1 rounded-md border border-transparent px-1 py-0.5 transition-colors hover:border-gray-200 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-200"
          disabled={isLoading}
        >
          {content}
          <ChevronDown className="h-3 w-3 shrink-0 text-gray-400 opacity-0 transition-opacity group-hover/status:opacity-100" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-64 w-52 overflow-y-auto">
        {isLoading ? (
          <div className="flex items-center gap-2 px-2 py-3 text-xs text-gray-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Loading…
          </div>
        ) : (
          statuses.map((item) => {
            const isSelected = currentSlug === item.slug;
            const itemPill = statusPillClass(item.slug, statusMap);
            return (
              <DropdownMenuItem
                key={item.id}
                className={cn(
                  "flex cursor-pointer items-center gap-2",
                  isSelected && "bg-gray-50",
                )}
                onClick={() => {
                  if (!isSelected) void onSave(item.slug);
                }}
              >
                <span
                  className={cn(itemPill.className, "px-2 py-0.5 text-[11px]")}
                  style={itemPill.style}
                >
                  {item.name}
                </span>
                {isSelected ? (
                  <Check className="ml-auto h-4 w-4 shrink-0 text-primary" />
                ) : null}
              </DropdownMenuItem>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
