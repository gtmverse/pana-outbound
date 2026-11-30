import { useEffect, useMemo, useRef } from "react";
import useSWR from "swr";
import { Checkbox } from "@/components/ui/checkbox";
import apiClient from "@/lib/apiClient";
import {
  EventFormSection,
  EventFormLabel,
  EventFormSubheading,
  eventFormInputClass,
} from "@/components/events/event-form-ui";
interface TeamFormProps {
  formData: any;
  updateFormData: (updates: any) => void;
  errors?: Record<string, string>;
  workspaceId?: string;
}

type MembershipRow = {
  user: string;
  user_email?: string;
  user_name?: string;
  is_active?: boolean;
};

type TeamRow = {
  team_id: string;
  name: string;
  members?: MembershipRow[];
};

type WorkspaceMemberRow = {
  id?: string;
  user: string;
  user_email?: string;
  user_name?: string;
  is_active?: boolean;
};

function normalizeTeams(raw: unknown): TeamRow[] {
  if (!raw) return [];
  const list = Array.isArray(raw)
    ? raw
    : (raw as { results?: TeamRow[] }).results || [];
  return list.filter((t) => t && t.team_id);
}

function normalizeWorkspaceMembers(raw: unknown): WorkspaceMemberRow[] {
  if (!raw) return [];
  const list = Array.isArray(raw)
    ? raw
    : (raw as { results?: WorkspaceMemberRow[] }).results || [];
  return list.filter((m) => m && m.user && m.is_active !== false);
}

function organizerEmailsArray(organizer: unknown): string[] {
  if (!organizer) return [];
  if (Array.isArray(organizer)) {
    return organizer
      .map((x) =>
        typeof x === "string" ? x : (x as { email?: string })?.email || "",
      )
      .map((e) => String(e).trim())
      .filter(Boolean);
  }
  return [];
}

export function TeamForm({
  formData,
  updateFormData,
  errors = {},
  workspaceId,
}: TeamFormProps) {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const user = userData?.user;

  const { data: teamsRaw, isLoading: teamsLoading } = useSWR(
    workspaceId ? ["event-form-teams", workspaceId] : null,
    () => apiClient.listTeams(workspaceId),
  );

  const { data: membersRaw, isLoading: membersLoading } = useSWR(
    workspaceId ? ["event-form-ws-members", workspaceId] : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );

  const teams = useMemo(() => normalizeTeams(teamsRaw), [teamsRaw]);
  const workspaceMembers = useMemo(
    () => normalizeWorkspaceMembers(membersRaw),
    [membersRaw],
  );

  /** user id -> canonical email (team memberships first, then workspace members). */
  const userIdToEmail = useMemo(() => {
    const map = new Map<string, string>();
    for (const t of teams) {
      for (const m of t.members || []) {
        if (m.is_active === false || !m.user) continue;
        const uid = String(m.user);
        const em = (m.user_email || "").trim();
        if (em && !map.has(uid)) map.set(uid, em);
      }
    }
    for (const m of workspaceMembers) {
      const uid = String(m.user);
      const em = (m.user_email || "").trim();
      if (em && !map.has(uid)) map.set(uid, em);
    }
    return map;
  }, [teams, workspaceMembers]);

  const teamUserIds = useMemo(() => {
    const s = new Set<string>();
    for (const t of teams) {
      for (const m of t.members || []) {
        if (m.is_active === false || !m.user) continue;
        s.add(String(m.user));
      }
    }
    return s;
  }, [teams]);

  const selectedEmailSet = useMemo(() => {
    const emails = organizerEmailsArray(formData.organizer);
    return new Set(emails.map((e) => e.toLowerCase()));
  }, [formData.organizer]);

  const toggleUserByEmail = (email: string) => {
    const clean = (email || "").trim();
    if (!clean) return;
    const key = clean.toLowerCase();
    const current = organizerEmailsArray(formData.organizer);
    const next = current.filter((e) => e.toLowerCase() !== key);
    if (next.length === current.length) next.push(clean);
    updateFormData({ organizer: next });
  };

  /** Default organizer to the current user the first time teams/members load. */
  const didDefaultOrganizer = useRef(false);
  useEffect(() => {
    if (!user?.email || !workspaceId) return;
    if (didDefaultOrganizer.current) return;
    const existing = organizerEmailsArray(formData.organizer);
    if (existing.length > 0) {
      didDefaultOrganizer.current = true;
      return;
    }
    if (teamsLoading || membersLoading) return;
    didDefaultOrganizer.current = true;
    updateFormData({ organizer: [user.email] });
  }, [
    user?.email,
    workspaceId,
    teamsLoading,
    membersLoading,
    formData.organizer,
    updateFormData,
  ]);

  const membersNotInAnyTeam = useMemo(
    () => workspaceMembers.filter((m) => !teamUserIds.has(String(m.user))),
    [workspaceMembers, teamUserIds],
  );

  const inputFocusClass = eventFormInputClass();

  const renderMemberRow = (
    userId: string,
    label: string,
    emailFallback?: string,
  ) => {
    const em = userIdToEmail.get(String(userId)) || emailFallback || "";
    const checked = em ? selectedEmailSet.has(em.toLowerCase()) : false;
    return (
      <div
        key={userId}
        className="flex items-center gap-3 px-3 py-2.5 hover:bg-gray-50/80"
      >
        <Checkbox
          id={`organizer-${userId}`}
          checked={checked}
          onCheckedChange={() => toggleUserByEmail(em)}
          disabled={!em}
          className="shrink-0"
        />
        <label
          htmlFor={`organizer-${userId}`}
          className="min-w-0 flex-1 cursor-pointer text-sm"
        >
          <span className="font-medium text-gray-900">{label}</span>
          {em ? (
            <span className="ml-1 text-xs text-gray-500">({em})</span>
          ) : null}
        </label>
      </div>
    );
  };

  const memberListClass =
    "max-h-52 overflow-y-auto rounded-md border border-[#e5e7eb] bg-white divide-y divide-gray-100";

  const totalSelected = selectedEmailSet.size;

  const organizerHint = formData.team
    ? "Showing members of the selected sub-team. Clear the sub-team to see everyone."
    : "Select workspace members who will organize and manage this event.";

  return (
    <EventFormSection title="Team & ownership">
      <div className="space-y-2">
        <EventFormLabel
          htmlFor="owner"
          hint="Primary person responsible for steering this event."
        >
          Event owner
        </EventFormLabel>
        <select
          id="owner"
          name="owner"
          value={formData.owner || user?.id || ""}
          onChange={(e) => updateFormData({ [e.target.name]: e.target.value })}
          required
          className={inputFocusClass}
        >
            {user && (
              <option value={user.id}>
                {user.first_name} {user.last_name} (Me)
              </option>
            )}
            {workspaceMembers
              .filter((m) => m.user && String(m.user) !== String(user?.id))
              .map((m) => (
                <option key={m.user} value={m.user}>
                  {m.user_name || m.user_email || "Member"}
                </option>
              ))}
          </select>
      </div>

      <EventFormSubheading>Sub-team</EventFormSubheading>
      <div className="space-y-2">
        <EventFormLabel
          htmlFor="team"
          hint="Optional group used to filter events and leads in lists and reports."
        >
          Sub-team (optional)
        </EventFormLabel>
          <select
            id="team"
            name="team"
            value={formData.team || ""}
            onChange={(e) => updateFormData({ team: e.target.value })}
            disabled={teamsLoading}
            className={inputFocusClass}
          >
            <option value="">No sub-team</option>
            {teamsLoading && <option value="">Loading sub-teams…</option>}
            {!teamsLoading &&
              teams.map((t) => (
                <option key={t.team_id} value={t.team_id}>
                  {t.name}
                </option>
              ))}
          </select>
      </div>

      <EventFormSubheading>Organizers</EventFormSubheading>
      <div className="space-y-3">
        <div className="flex items-center justify-between gap-2">
          <EventFormLabel
            hint={organizerHint}
            className="mb-0"
          >
            Event organizers <span className="text-red-500">*</span>
          </EventFormLabel>
          <span className="text-xs text-gray-500">{totalSelected} selected</span>
        </div>

        {!workspaceId ? (
          <p className="text-sm text-gray-500">Loading workspace…</p>
        ) : teamsLoading || membersLoading ? (
          <p className="text-sm text-gray-500">Loading teams…</p>
        ) : teams.length === 0 ? (
          <div className={memberListClass}>
            {workspaceMembers.length === 0 ? (
              <p className="px-3 py-2.5 text-xs text-gray-500">
                No members found.
              </p>
            ) : (
              workspaceMembers.map((m) =>
                renderMemberRow(
                  String(m.user),
                  m.user_name || m.user_email || "Member",
                  m.user_email,
                ),
              )
            )}
          </div>
        ) : (
          <div className="space-y-4">
            {(formData.team
              ? teams.filter((t) => String(t.team_id) === String(formData.team))
              : teams
            ).map((t) => {
              const mems = (t.members || []).filter(
                (m) => m.user && m.is_active !== false,
              );
              return (
                <div key={t.team_id} className="space-y-2">
                  <p className="text-xs font-medium text-gray-700">{t.name}</p>
                  <div className={memberListClass}>
                    {mems.length === 0 ? (
                      <p className="px-3 py-2.5 text-xs text-gray-500">
                        No active members in this sub-team yet.
                      </p>
                    ) : (
                      mems.map((m) =>
                        renderMemberRow(
                          String(m.user),
                          m.user_name || m.user_email || "Member",
                          m.user_email,
                        ),
                      )
                    )}
                  </div>
                </div>
              );
            })}

            {!formData.team && membersNotInAnyTeam.length > 0 ? (
              <div className="space-y-2">
                <p className="text-xs font-medium text-gray-700">
                  Other workspace members
                </p>
                <div className={memberListClass}>
                  {membersNotInAnyTeam.map((m) =>
                    renderMemberRow(
                      String(m.user),
                      m.user_name || m.user_email || "Member",
                      m.user_email,
                    ),
                  )}
                </div>
              </div>
            ) : null}
          </div>
        )}

        {errors.organizer ? (
          <p className="text-xs text-red-500">{errors.organizer}</p>
        ) : null}
      </div>
    </EventFormSection>
  );
}
