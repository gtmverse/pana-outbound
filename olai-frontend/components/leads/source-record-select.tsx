import { Check, ChevronDown, Loader2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { useLeadSources } from "@/hooks/useLeadSources";
import { leadSourceLabel } from "@/lib/leadSource";
import { cn } from "@/lib/utils";

interface SourceRecordSelectProps {
  source?: string | null;
  rawPayload?: Record<string, unknown> | null;
  eventChannel?: string | null;
  canEdit?: boolean;
  onSave: (source: string) => Promise<void>;
}

export default function SourceRecordSelect({
  source,
  rawPayload,
  eventChannel,
  canEdit = false,
  onSave,
}: SourceRecordSelectProps) {
  const { sources, isLoading } = useLeadSources();
  const currentLabel = leadSourceLabel(source, rawPayload, eventChannel);

  const content = (
    <span className="inline-flex max-w-full truncate rounded-md bg-gray-100 px-2 py-0.5 text-xs font-medium text-gray-700">
      {currentLabel || "—"}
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
          className="group/source flex min-w-0 items-center gap-1 rounded-md border border-transparent px-1 py-0.5 transition-colors hover:border-gray-200 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-200"
        >
          {content}
          <ChevronDown className="h-3 w-3 shrink-0 text-gray-400 opacity-0 transition-opacity group-hover/source:opacity-100" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-64 w-56 overflow-y-auto">
        {isLoading && (!sources || sources.length === 0) ? (
          <div className="flex items-center gap-2 px-2 py-3 text-xs text-gray-500">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Loading…
          </div>
        ) : (
          sources.map((item) => {
            const isSelected =
              (source || "").trim().toLowerCase() === item.value.toLowerCase();
            return (
              <DropdownMenuItem
                key={item.value}
                className={cn(
                  "flex cursor-pointer items-center justify-between gap-2 text-xs",
                  isSelected && "bg-gray-50 font-medium text-primary",
                )}
                onClick={() => {
                  if (!isSelected) void onSave(item.value);
                }}
              >
                <span>{item.label}</span>
                {isSelected ? (
                  <Check className="h-4 w-4 shrink-0 text-primary" />
                ) : null}
              </DropdownMenuItem>
            );
          })
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
