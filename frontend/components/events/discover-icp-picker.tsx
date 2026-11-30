import Link from "next/link";
import { Target } from "lucide-react";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectSeparator,
  SelectTrigger,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";
import type { IcpProfile } from "@/lib/icpProfiles";

/** Compact ICP chooser shown beside the Discover submit button. */
export function DiscoverIcpPicker({
  workspaceId,
  profiles,
  value,
  onChange,
  disabled,
  className,
}: {
  workspaceId: string;
  profiles: IcpProfile[];
  value: string | null;
  onChange: (id: string) => void;
  disabled?: boolean;
  className?: string;
}) {
  const selected = profiles.find((p) => p.id === value) ?? null;
  if (!profiles.length || !selected) return null;

  return (
    <Select
      value={selected.id}
      onValueChange={onChange}
      disabled={disabled}
    >
      <SelectTrigger
        aria-label={`ICP for this search: ${selected.name}`}
        title="Rank and search events for this ideal customer profile"
        className={cn(
          "h-9 w-auto max-w-[14rem] gap-1.5 rounded-full border-slate-200 bg-white px-3 text-[13px] font-medium text-slate-700 shadow-sm hover:bg-slate-50 focus:ring-2 focus:ring-violet-200 focus:ring-offset-0",
          className,
        )}
      >
        <Target className="h-3.5 w-3.5 shrink-0 text-violet-500" aria-hidden />
        <span className="truncate">{selected.name}</span>
      </SelectTrigger>
      <SelectContent align="end" className="max-w-[18rem]">
        <p className="pb-1 pl-8 pr-2 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-slate-500">
          Search for ICP
        </p>
        {profiles.map((p) => (
          <SelectItem key={p.id} value={p.id}>
            <span className="flex min-w-0 items-center gap-2">
              <span className="truncate">{p.name}</span>
              {p.is_default && (
                <span className="shrink-0 rounded-full bg-emerald-100 px-1.5 py-px text-[10px] font-semibold text-emerald-800">
                  Default
                </span>
              )}
            </span>
          </SelectItem>
        ))}
        <SelectSeparator />
        <Link
          href={workspacePath(workspaceId, "/settings/icp")}
          className="block rounded-sm py-1.5 pl-8 pr-2 text-[13px] text-violet-700 hover:bg-violet-50"
        >
          Manage ICPs
        </Link>
      </SelectContent>
    </Select>
  );
}
