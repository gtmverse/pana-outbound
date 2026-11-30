import useSWR from "swr";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserAvatar } from "@/components/ui/user-avatar";
import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";

interface AssigneeRecordSelectProps {
  workspaceId: string;
  assignedTo?: {
    id?: string;
    name?: string;
    email?: string;
    avatar_url?: string;
    avatar?: string;
  } | null;
  canEdit?: boolean;
  onSave: (userId: string | null) => Promise<void>;
}

function memberLabel(member: {
  user_name?: string;
  user_email?: string;
}) {
  return member.user_name || member.user_email || "Unknown";
}

export default function AssigneeRecordSelect({
  workspaceId,
  assignedTo,
  canEdit = false,
  onSave,
}: AssigneeRecordSelectProps) {
  const { data: membersRaw, isLoading } = useSWR(
    workspaceId ? `workspace-members-assignee-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );

  const members = Array.isArray(membersRaw)
    ? membersRaw
    : membersRaw?.results || membersRaw?.data || [];

  const assignedName = assignedTo
    ? assignedTo.name || assignedTo.email || ""
    : "";
  const assignedId = assignedTo?.id ? String(assignedTo.id) : null;
  const assignedMember = assignedId
    ? members.find((member: { user: string }) => String(member.user) === assignedId)
    : null;
  const assignedAvatarSrc =
    assignedTo?.avatar_url ||
    assignedTo?.avatar ||
    assignedMember?.user_avatar_url ||
    null;

  const content = (
    <div
      className={cn(
        "flex min-w-0 items-center gap-1.5 rounded-md border border-transparent px-1.5 py-0.5 transition-colors",
        canEdit && "hover:border-gray-200 hover:bg-gray-50",
      )}
    >
      {assignedTo ? (
        <>
          <UserAvatar
            name={assignedName}
            email={assignedTo.email}
            toneSeed={assignedTo.email || assignedName}
            src={assignedAvatarSrc}
            size="sm"
            className="h-5 w-5 shrink-0"
          />
          <span className="truncate text-sm text-gray-900" title={assignedName}>
            {assignedName}
          </span>
        </>
      ) : (
        <>
          <UserAvatar
            name="Unassigned"
            size="sm"
            className="h-5 w-5 shrink-0 opacity-60"
          />
          <span className="truncate text-sm italic text-gray-400">
            {isLoading ? "Loading…" : "Unassigned"}
          </span>
        </>
      )}
    </div>
  );

  if (!canEdit) {
    return content;
  }

  return (
    <DropdownMenu modal={false}>
      <DropdownMenuTrigger asChild>
        <button
          type="button"
          className="w-full min-w-0 text-left outline-none focus-visible:rounded-md focus-visible:ring-2 focus-visible:ring-gray-200"
          disabled={isLoading}
        >
          {content}
        </button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="max-h-64 w-64 overflow-y-auto">
        <DropdownMenuItem
          className="cursor-pointer text-sm text-gray-500"
          onClick={() => void onSave(null)}
        >
          Unassigned
        </DropdownMenuItem>
        {members.map((member: { user: string; user_name?: string; user_email?: string; user_avatar_url?: string }) => (
          <DropdownMenuItem
            key={member.user}
            className={cn(
              "flex cursor-pointer items-center gap-2",
              assignedId === String(member.user) && "bg-gray-100 font-medium",
            )}
            onClick={() => void onSave(member.user)}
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
        ))}
        {!isLoading && members.length === 0 ? (
          <div className="px-2 py-3 text-xs text-gray-500">
            No workspace members found.
          </div>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}
