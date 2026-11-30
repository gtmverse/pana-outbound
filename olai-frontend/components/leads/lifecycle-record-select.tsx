import { Check, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  PANA_LIFECYCLE_STAGES,
  normalizePanaLifecycleStage,
  panaLifecycleLabel,
  panaLifecyclePillClass,
  resolvePanaLifecycleStage,
} from "@/lib/panaLifecycle";
import { cn } from "@/lib/utils";

interface LifecycleRecordSelectProps {
  /** Full lead (uses contact.pana_lifecycle_stage) or a stage string. */
  leadOrStage?:
    | string
    | null
    | {
        contact?: { pana_lifecycle_stage?: string | null } | null;
        pana_lifecycle_stage?: string | null;
      };
  canEdit?: boolean;
  onSave: (stage: string) => Promise<void>;
}

export default function LifecycleRecordSelect({
  leadOrStage,
  canEdit = false,
  onSave,
}: LifecycleRecordSelectProps) {
  const current =
    typeof leadOrStage === "string" || leadOrStage == null
      ? normalizePanaLifecycleStage(leadOrStage) || "contact"
      : resolvePanaLifecycleStage({
          contact: {
            pana_lifecycle_stage:
              leadOrStage.contact?.pana_lifecycle_stage ||
              leadOrStage.pana_lifecycle_stage,
          },
        });

  const content = (
    <span className={cn(panaLifecyclePillClass(current), "max-w-full truncate")}>
      {panaLifecycleLabel(current)}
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
          className="group/lifecycle flex min-w-0 items-center gap-1 rounded-md border border-transparent px-1 py-0.5 transition-colors hover:border-gray-200 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-200"
        >
          {content}
          <ChevronDown className="h-3 w-3 shrink-0 text-gray-400 opacity-0 transition-opacity group-hover/lifecycle:opacity-100" />
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-64 w-52 overflow-y-auto">
        {PANA_LIFECYCLE_STAGES.map((item) => {
          const isSelected = current === item.value;
          return (
            <DropdownMenuItem
              key={item.value}
              className={cn(
                "flex cursor-pointer items-center gap-2",
                isSelected && "bg-gray-50",
              )}
              onClick={() => {
                if (!isSelected) void onSave(item.value);
              }}
            >
              <span className={cn(panaLifecyclePillClass(item.value), "text-[11px]")}>
                {item.label}
              </span>
              {isSelected ? (
                <Check className="ml-auto h-4 w-4 shrink-0 text-primary" />
              ) : null}
            </DropdownMenuItem>
          );
        })}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
