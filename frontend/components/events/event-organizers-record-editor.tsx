import { useEffect, useMemo, useState } from "react";
import useSWR from "swr";
import { ChevronDown, Loader2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import EventOrganizerAvatars from "@/components/events/event-organizer-avatars";
import apiClient from "@/lib/apiClient";
import { organizerEntriesToEmails } from "@/lib/organizerUtils";
import { cn } from "@/lib/utils";

interface EventOrganizersRecordEditorProps {
  organizers?: unknown[] | null;
  workspaceId: string;
  teamId?: string | null;
  canEdit?: boolean;
  onSave: (emails: string[]) => Promise<void>;
}

type WorkspaceMemberRow = {
  user: string;
  user_email?: string;
  user_name?: string;
  is_active?: boolean;
};

function normalizeMembers(raw: unknown): WorkspaceMemberRow[] {
  if (!raw) return [];
  const list = Array.isArray(raw)
    ? raw
    : (raw as { results?: WorkspaceMemberRow[] }).results ||
      (raw as { data?: WorkspaceMemberRow[] }).data ||
      [];
  return list.filter((m) => m?.user && m.is_active !== false);
}

export default function EventOrganizersRecordEditor({
  organizers,
  workspaceId,
  teamId,
  canEdit = false,
  onSave,
}: EventOrganizersRecordEditorProps) {
  const [open, setOpen] = useState(false);
  const [draftEmails, setDraftEmails] = useState<string[]>([]);
  const [saving, setSaving] = useState(false);

  const { data: membersRaw, isLoading } = useSWR(
    workspaceId ? `workspace-members-event-organizers-edit-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );

  const { data: teamsRaw } = useSWR(
    workspaceId && teamId
      ? `event-record-teams-organizers-${workspaceId}`
      : null,
    () => apiClient.listTeams(workspaceId),
  );

  const workspaceMembers = useMemo(
    () => normalizeMembers(membersRaw),
    [membersRaw],
  );

  const teamMemberIds = useMemo(() => {
    if (!teamId || !teamsRaw) return null;
    const teams = Array.isArray(teamsRaw)
      ? teamsRaw
      : teamsRaw?.data || teamsRaw?.results || [];
    const team = teams.find(
      (t: { team_id?: string }) => String(t.team_id) === String(teamId),
    );
    if (!team?.members) return null;
    return new Set(
      team.members
        .filter((m: { is_active?: boolean }) => m.is_active !== false)
        .map((m: { user?: string }) => String(m.user)),
    );
  }, [teamId, teamsRaw]);

  const visibleMembers = useMemo(() => {
    if (!teamMemberIds) return workspaceMembers;
    return workspaceMembers.filter((m) => teamMemberIds.has(String(m.user)));
  }, [workspaceMembers, teamMemberIds]);

  const selectedEmails = useMemo(
    () => organizerEntriesToEmails(organizers),
    [organizers],
  );

  useEffect(() => {
    if (!open) {
      setDraftEmails(selectedEmails);
    }
  }, [selectedEmails, open]);

  const draftSet = useMemo(
    () => new Set(draftEmails.map((e) => e.toLowerCase())),
    [draftEmails],
  );

  const toggleEmail = (email: string) => {
    const key = email.trim().toLowerCase();
    if (!key) return;
    setDraftEmails((prev) => {
      const set = new Set(prev.map((e) => e.toLowerCase()));
      if (set.has(key)) {
        return prev.filter((e) => e.toLowerCase() !== key);
      }
      return [...prev, email.trim()];
    });
  };

  const commit = async () => {
    try {
      setSaving(true);
      await onSave(draftEmails);
      setOpen(false);
    } finally {
      setSaving(false);
    }
  };

  const count = selectedEmails.length;

  return (
    <div className="space-y-2">
      <EventOrganizerAvatars
        organizers={organizers}
        workspaceId={workspaceId}
        showAll
        size="sm"
        layout="list"
        showLabel={false}
        emptyLabel="No team members yet"
      />

      {canEdit ? (
        <Popover open={open} onOpenChange={setOpen}>
          <PopoverTrigger asChild>
            <button
              type="button"
              className="inline-flex items-center gap-1 text-xs font-medium text-[#8061FF] hover:underline"
            >
              Manage team members
              <ChevronDown className="h-3 w-3 opacity-60" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-72 p-0">
            <div className="border-b border-gray-100 px-3 py-2.5">
              <p className="text-sm font-medium text-gray-900">Team members</p>
              <p className="text-xs text-gray-500">
                {teamId
                  ? "Showing members of the selected sub-team."
                  : "Select workspace members for this event."}
              </p>
            </div>
            <div className="max-h-52 overflow-y-auto divide-y divide-gray-100">
              {isLoading ? (
                <div className="flex items-center justify-center py-6 text-xs text-gray-500">
                  <Loader2 className="mr-2 h-3.5 w-3.5 animate-spin" />
                  Loading members…
                </div>
              ) : visibleMembers.length === 0 ? (
                <p className="px-3 py-4 text-xs text-gray-500">
                  No members available
                </p>
              ) : (
                visibleMembers.map((member) => {
                  const email = (member.user_email || "").trim();
                  const label = member.user_name || email || "Member";
                  const checked = email
                    ? draftSet.has(email.toLowerCase())
                    : false;
                  return (
                    <div
                      key={member.user}
                      className="flex items-center gap-2.5 px-3 py-2.5 hover:bg-gray-50/80"
                    >
                      <Checkbox
                        id={`event-organizer-${member.user}`}
                        checked={checked}
                        disabled={!email}
                        onCheckedChange={() => toggleEmail(email)}
                      />
                      <label
                        htmlFor={`event-organizer-${member.user}`}
                        className="min-w-0 flex-1 cursor-pointer"
                      >
                        <span className="block truncate text-sm font-medium text-gray-900">
                          {label}
                        </span>
                        {email ? (
                          <span className="block truncate text-xs text-gray-500">
                            {email}
                          </span>
                        ) : null}
                      </label>
                    </div>
                  );
                })
              )}
            </div>
            <div className="flex items-center justify-between border-t border-gray-100 px-3 py-2.5">
              <span className="text-xs text-gray-500">
                {draftEmails.length} selected
              </span>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setOpen(false)}
                  className="rounded-md px-2.5 py-1.5 text-xs font-medium text-gray-600 hover:bg-gray-50"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={saving || draftEmails.length === 0}
                  onClick={() => void commit()}
                  className={cn(
                    "rounded-md bg-gray-900 px-2.5 py-1.5 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-60",
                  )}
                >
                  Save
                </button>
              </div>
            </div>
          </PopoverContent>
        </Popover>
      ) : count === 0 ? null : (
        <span className="text-xs text-gray-500">
          {count} member{count !== 1 ? "s" : ""}
        </span>
      )}
    </div>
  );
}
