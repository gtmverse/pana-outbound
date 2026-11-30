import useSWR from "swr";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { cn } from "@/lib/utils";
import { listIcpProfiles, type IcpProfile } from "@/lib/icpProfiles";

const DEFAULT_VALUE = "__workspace_default__";

export function useIcpProfiles(workspaceId?: string) {
  return useSWR(workspaceId ? ["icp-profiles", workspaceId] : null, () =>
    listIcpProfiles(workspaceId!),
  );
}

/** Pick an account-level ICP for an event; `null` means "use the workspace default". */
export function IcpProfileSelect({
  workspaceId,
  value,
  onChange,
  disabled,
  id,
  className,
}: {
  workspaceId: string;
  value: string | null;
  onChange: (next: string | null) => void;
  disabled?: boolean;
  id?: string;
  className?: string;
}) {
  const { data: profiles = [] } = useIcpProfiles(workspaceId);
  const defaultProfile = profiles.find((p: IcpProfile) => p.is_default);

  return (
    <Select
      value={value || DEFAULT_VALUE}
      onValueChange={(v) => onChange(v === DEFAULT_VALUE ? null : v)}
      disabled={disabled}
    >
      <SelectTrigger id={id} className={cn("h-9", className)}>
        <SelectValue placeholder="Workspace default" />
      </SelectTrigger>
      <SelectContent>
        <SelectItem value={DEFAULT_VALUE}>
          Workspace default{defaultProfile ? ` (${defaultProfile.name})` : ""}
        </SelectItem>
        {profiles.map((p: IcpProfile) => (
          <SelectItem key={p.id} value={p.id}>
            {p.name}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}
