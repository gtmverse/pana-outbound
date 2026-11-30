// @ts-nocheck
import Link from "next/link";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";

export default function TeamMembersList({ workspaceId }) {
  const { data: members, isLoading } = useSWR(
    workspaceId ? `dashboard-members-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );

  const membersList = Array.isArray(members)
    ? members
    : members?.results || [];

  const roleLabel = (role) => {
    if (!role) return "Member";
    return String(role)
      .split("_")
      .map((w) => w.charAt(0).toUpperCase() + w.slice(1))
      .join(" ");
  };

  return (
    <div className="flex h-full w-full max-w-full flex-col items-start gap-4 rounded-2xl border border-gray-200/80 bg-white p-5 shadow-sm">
      <div className="flex w-full items-center justify-between gap-2">
        <h3 className="text-base font-semibold tracking-tight text-gray-900">
          Team members
        </h3>
        <Button variant="outline" size="sm" asChild className="shrink-0">
          <Link
            href={workspacePath(workspaceId, "/settings/team")}
            className="flex gap-2 items-center"
          >
            <Plus className="w-4 h-4 text-[#1a1a1a]" />
            <span className="text-sm font-medium text-[#1a1a1a]">Manage</span>
          </Link>
        </Button>
      </div>

      <div className="flex-1 flex flex-col gap-3 w-full overflow-y-auto max-h-[320px]">
        {isLoading && (
          <p className="text-sm text-[#6b7280]">Loading members…</p>
        )}
        {!isLoading && membersList.length === 0 && (
          <p className="text-sm text-[#6b7280]">No members in this workspace.</p>
        )}
        {!isLoading &&
          membersList.map((member) => {
            const name =
              member.user_name ||
              member.user_email?.split("@")[0] ||
              "Member";
            return (
              <div key={member.id} className="flex gap-4 items-center w-full">
                <div className="flex-1 flex gap-2 items-center min-w-0">
                  <UserAvatar
                    name={member.user_name || member.user_email || name}
                    toneSeed={`${member.user_name || ""}|${member.user_email || ""}`}
                    size="lg"
                    className="shrink-0"
                  />
                  <div className="flex flex-col gap-1 min-w-0">
                    <p className="text-sm font-semibold text-[#1a1a1a] truncate">
                      {name}
                    </p>
                    <p className="text-xs text-[#4a4a4a] truncate">
                      {member.user_email || "—"}
                    </p>
                  </div>
                </div>

                <div className="border border-[#e5e7eb] flex items-center justify-center px-3 py-2 rounded-lg flex-shrink-0">
                  <span className="text-sm text-[#1a1a1a]">
                    {roleLabel(member.role)}
                  </span>
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
