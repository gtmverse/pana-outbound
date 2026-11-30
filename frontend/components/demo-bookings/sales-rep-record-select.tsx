import useSWR from "swr";
import { ChevronDown, Loader2 } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/ui/user-avatar";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";

interface SalesRepRecordSelectProps {
  workspaceId: string;
  value?: string | null;
  canEdit?: boolean;
  onSave: (email: string | null) => Promise<void>;
}

function memberLabel(member: { user_name?: string; user_email?: string }) {
  return member.user_name || member.user_email || "Unknown";
}

export default function SalesRepRecordSelect({
  workspaceId,
  value,
  canEdit = false,
  onSave,
}: SalesRepRecordSelectProps) {
  const { data: membersRaw, isLoading } = useSWR(
    workspaceId ? `workspace-members-sales-rep-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );

  const members = Array.isArray(membersRaw)
    ? membersRaw
    : membersRaw?.results || membersRaw?.data || [];

  const selectedMember = members.find(
    (m: { user_email?: string }) =>
      value && m.user_email?.toLowerCase() === value.toLowerCase(),
  );

  const displayName = selectedMember
    ? memberLabel(selectedMember)
    : value || "";

  const content = (
    <div className="flex min-w-0 items-center gap-1.5">
      {displayName ? (
        <>
          <UserAvatar
            name={displayName}
            email={value || selectedMember?.user_email}
            toneSeed={value || selectedMember?.user_email}
            src={selectedMember?.user_avatar_url}
            size="sm"
            className="h-5 w-5 shrink-0"
          />
          <span
            className="min-w-0 truncate text-sm text-gray-900"
            title={displayName}
          >
            {displayName}
          </span>
        </>
      ) : (
        <span className="truncate text-sm italic text-gray-400">
          {isLoading ? "Loading…" : "Unassigned"}
        </span>
      )}
    </div>
  );

  if (!canEdit) {
    return displayName ? content : <span className="text-gray-400">—</span>;
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="group/select flex w-full min-w-0 items-center gap-1 rounded-md border border-transparent px-1 py-0.5 text-left transition-colors hover:border-gray-200 hover:bg-gray-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-200"
          disabled={isLoading}
        >
          {content}
          {isLoading ? (
            <Loader2 className="h-3 w-3 shrink-0 animate-spin text-gray-400" />
          ) : (
            <ChevronDown className="h-3 w-3 shrink-0 text-gray-400 opacity-0 transition-opacity group-hover/select:opacity-100" />
          )}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-64 w-64 overflow-y-auto">
        <DropdownMenuItem
          className="cursor-pointer text-sm text-gray-500"
          onClick={() => void onSave(null)}
        >
          Unassigned
        </DropdownMenuItem>
        {members.map(
          (member: {
            user: string;
            user_name?: string;
            user_email?: string;
            user_avatar_url?: string;
          }) => (
            <DropdownMenuItem
              key={member.user}
              className={cn(
                "flex cursor-pointer items-center gap-2",
                value &&
                  member.user_email?.toLowerCase() === value.toLowerCase() &&
                  "bg-gray-100 font-medium",
              )}
              onClick={() => {
                const email = member.user_email || null;
                if (email && email !== value) void onSave(email);
              }}
            >
              <UserAvatar
                name={memberLabel(member)}
                toneSeed={member.user_email}
                src={member.user_avatar_url}
                size="xs"
                className="shrink-0"
              />
              <div className="min-w-0">
                <p className="truncate text-sm">{memberLabel(member)}</p>
                {member.user_email ? (
                  <p className="truncate text-xs text-gray-400">
                    {member.user_email}
                  </p>
                ) : null}
              </div>
            </DropdownMenuItem>
          ),
        )}
        {!isLoading && members.length === 0 ? (
          <div className="px-2 py-3 text-xs text-gray-500">
            No workspace members found.
          </div>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
