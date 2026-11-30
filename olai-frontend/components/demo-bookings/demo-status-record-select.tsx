import { Check, ChevronDown } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  DEMO_MEETING_STATUSES,
  demoMeetingStatusLabel,
  demoMeetingStatusPillClass,
  normalizeDemoMeetingStatus,
} from "@/lib/demoMeetingStatus";
import { cn } from "@/lib/utils";

interface DemoStatusRecordSelectProps {
  status?: string | null;
  canEdit?: boolean;
  onSave: (status: string) => Promise<void>;
}

export default function DemoStatusRecordSelect({
  status,
  canEdit = false,
  onSave,
}: DemoStatusRecordSelectProps) {
  const current = normalizeDemoMeetingStatus(status);

  const content = (
    <span className={cn(demoMeetingStatusPillClass(current), "max-w-full truncate")}>
      {demoMeetingStatusLabel(current)}
    </span>
  );

  if (!canEdit) {
    return content;
  }

  return (
    <div onClick={(e) => e.stopPropagation()} onPointerDown={(e) => e.stopPropagation()}>
      <DropdownMenu modal={false}>
        <DropdownMenuTrigger asChild>
          <button
            type="button"
            className="group/demo-status flex min-w-0 items-center gap-1 rounded-md border border-transparent px-1 py-0.5 transition-colors hover:border-gray-200 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-200"
          >
            {content}
            <ChevronDown className="h-3 w-3 shrink-0 text-gray-400 opacity-0 transition-opacity group-hover/demo-status:opacity-100" />
          </button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="start" className="max-h-64 w-52 overflow-y-auto">
          {DEMO_MEETING_STATUSES.map((item) => {
            const isSelected = current === item.value;
            return (
              <DropdownMenuItem
                key={item.value}
                className={cn(
                  "flex cursor-pointer items-center gap-2",
                  isSelected && "bg-gray-50",
                )}
                onClick={(e) => {
                  e.stopPropagation();
                  if (!isSelected) void onSave(item.value);
                }}
              >
                <span
                  className={cn(demoMeetingStatusPillClass(item.value), "text-[11px]")}
                >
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
    </div>
  );
}
