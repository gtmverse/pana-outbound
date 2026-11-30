// @ts-nocheck
import { useState, useEffect, useMemo } from "react";
import useSWR, { mutate as globalMutate } from "swr";
import {
  Plus,
  Users,
  Trash2,
  Mail,
  RefreshCw,
  UserCheck,
  Clock,
  Shield,
  MoreHorizontal,
  Pencil,
  Pen,
  ImageIcon,
  Network,
  UserPlus,
  Crown,
  Info,
} from "lucide-react";
import { InlineLoader, ButtonLoader } from "@/components/ui/loader";
import { LogoUpload } from "@/components/settings/logo-upload";
import apiClient from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
  DropdownMenuSeparator,
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Badge } from "@/components/ui/badge";
import { Checkbox } from "@/components/ui/checkbox";
import { UserAvatar } from "@/components/ui/user-avatar";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";
import { formatRoleName } from "../settings/permissions/RoleTable";
import {
  SettingsEntitySearch,
  SettingsEntityPagination,
} from "@/components/settings/settings-entity-ui";
import { useSettingsListControls } from "@/lib/useSettingsListControls";
import { useWorkspaceSeats } from "@/lib/useWorkspaceSeats";
import { workspacePath } from "@/lib/workspacePath";
import Link from "next/link";

const TEAM_LIST_PAGE_SIZE = 10;

const teamIdOf = (team) => team?.team_id || team?.id || "";

function DialogFieldLabel({ htmlFor, children, optional = false }) {
  return (
    <Label
      htmlFor={htmlFor}
      className="mb-1.5 block text-sm font-medium text-gray-900"
    >
      {children}
      {optional ? (
        <span className="font-normal text-gray-500"> (optional)</span>
      ) : null}
    </Label>
  );
}

const teamDialogContentClass =
  "gap-0 overflow-hidden rounded-lg border border-gray-200 p-0 shadow-lg";
const teamDialogHeaderClass =
  "space-y-1 border-b border-gray-200 px-6 py-5 text-left";
const teamDialogBodyClass = "space-y-5 px-6 py-5";
const teamDialogFooterClass =
  "flex justify-end gap-3 border-t border-gray-200 bg-gray-50/60 px-6 py-4";
const teamDialogInputClass = "h-10 rounded-lg border-gray-200 bg-white";
const teamDialogButtonClass = "h-9 rounded-lg px-4 text-sm";
const teamDialogTextareaClass =
  "min-h-[88px] resize-none rounded-lg border-gray-200 bg-white text-sm";

function normalizeWorkspaceRoles(data) {
  if (!data) return [];
  if (Array.isArray(data)) return data;
  if (Array.isArray(data.results)) return data.results;
  return [];
}

function pickDefaultWorkspaceRoleName(roles) {
  if (!roles?.length) return "";
  const viewer = roles.find((role) => role.name === "viewer");
  return viewer?.name || roles[0]?.name || "";
}

function resolveWorkspaceRoleName(roleName, roles) {
  if (roleName && roles.some((role) => role.name === roleName)) {
    return roleName;
  }
  return pickDefaultWorkspaceRoleName(roles);
}

function WorkspaceRoleSelect({
  id,
  value,
  onValueChange,
  roles,
  loading = false,
  disabled = false,
  triggerClassName = teamDialogInputClass,
}) {
  return (
    <Select
      value={value || undefined}
      onValueChange={onValueChange}
      disabled={disabled || loading || roles.length === 0}
    >
      <SelectTrigger id={id} className={triggerClassName}>
        <SelectValue
          placeholder={loading ? "Loading roles…" : "Select role"}
        >
          {value
            ? formatRoleName(value)
            : loading
              ? "Loading roles…"
              : "Select role"}
        </SelectValue>
      </SelectTrigger>
      <SelectContent className="z-[200]">
        {roles.map((role) => (
          <SelectItem key={role.role_id || role.name} value={role.name}>
            <div className="flex flex-col items-start py-0.5">
              <span>{formatRoleName(role.name)}</span>
              {role.description ? (
                <span className="text-xs font-normal text-gray-500">
                  {role.description}
                </span>
              ) : null}
            </div>
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

function AddMembersSection({
  team,
  eligible,
  filtered,
  memberUserId,
  search,
  setSearch,
  selectedIds,
  toggleId,
  setSelectedIds,
  role,
  setRole,
  roleOptions,
  showLeadHint,
  busy,
  onSubmit,
}) {
  const totalEligible = eligible.length;
  const selectedCount = selectedIds.length;
  const allFilteredSelected =
    filtered.length > 0 &&
    filtered.every((m) => selectedIds.includes(memberUserId(m)));

  const toggleAll = () => {
    if (allFilteredSelected) {
      const filteredIds = new Set(filtered.map((m) => memberUserId(m)));
      setSelectedIds(selectedIds.filter((x) => !filteredIds.has(x)));
    } else {
      const next = new Set(selectedIds);
      for (const m of filtered) next.add(memberUserId(m));
      setSelectedIds(Array.from(next));
    }
  };

  return (
    <div className="space-y-3 border-t border-gray-200 pt-4">
      <div className="flex items-center justify-between">
        <DialogFieldLabel>Add workspace members</DialogFieldLabel>
        {selectedCount > 0 && (
          <span className="text-xs text-muted-foreground">
            {selectedCount} selected
          </span>
        )}
      </div>
      {totalEligible === 0 ? (
        <p className="rounded-lg border border-dashed border-gray-200 p-3 text-sm text-muted-foreground">
          Everyone is already in this sub-team.
        </p>
      ) : (
        <>
          <Input
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search members by name or email"
            className="h-10 rounded-lg border-gray-200"
          />
          <div className="max-h-56 overflow-y-auto rounded-lg border border-gray-200">
            {filtered.length > 1 && (
              <button
                type="button"
                onClick={toggleAll}
                className="flex w-full items-center justify-between border-b border-gray-100 px-3 py-2 text-xs font-medium text-muted-foreground hover:bg-gray-50"
              >
                <span>
                  {allFilteredSelected ? "Clear selection" : "Select all"}
                  {search.trim() ? " (visible)" : ""}
                </span>
                <span>{filtered.length}</span>
              </button>
            )}
            {filtered.length === 0 ? (
              <p className="px-3 py-4 text-sm text-muted-foreground">
                No members match your search.
              </p>
            ) : (
              <ul className="divide-y divide-gray-100">
                {filtered.map((m) => {
                  const uid = memberUserId(m);
                  if (!uid) return null;
                  const checked = selectedIds.includes(uid);
                  return (
                    <li key={uid}>
                      <label
                        htmlFor={`add-team-${uid}`}
                        className="flex cursor-pointer items-center gap-3 px-3 py-2 text-sm hover:bg-gray-50"
                      >
                        <Checkbox
                          id={`add-team-${uid}`}
                          checked={checked}
                          onCheckedChange={() => toggleId(uid)}
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center justify-between gap-2">
                            <div className="flex flex-col truncate font-medium text-gray-900">
                              {m.user_name || m.user_email}
                              {m.user_name && m.user_email && (
                                <div className="truncate text-xs text-muted-foreground">
                                  {m.user_email}
                                </div>
                              )}
                            </div>
                            {m.role && (
                              <Badge className={getRoleBadgeColor(m.role)}>
                                <Shield className="h-3 w-3 mr-1" />
                                {m.role
                                  ?.replace("_", " ")
                                  .replace(/\b\w/g, (l) => l.toUpperCase())}
                              </Badge>
                            )}
                          </div>
                        </div>
                      </label>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>
        </>
      )}

      <div className="space-y-2">
        <DialogFieldLabel>Role in sub-team</DialogFieldLabel>
        <Select value={role} onValueChange={setRole}>
          <SelectTrigger className="h-10 rounded-lg border-gray-200">
            <SelectValue />
          </SelectTrigger>
          <SelectContent className="z-[200]">
            {roleOptions.map((r) => (
              <SelectItem key={r.value} value={r.value}>
                {r.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      {showLeadHint && (
        <p className="text-xs text-muted-foreground">
          Only workspace admins can assign the team lead role or remove another
          lead.
        </p>
      )}

      <div className="flex justify-end">
        <Button
          type="button"
          className={cn(teamDialogButtonClass, "gap-2")}
          disabled={busy || selectedCount === 0 || totalEligible === 0}
          onClick={onSubmit}
        >
        {busy ? (
          <>
            <ButtonLoader className="mr-2" />
            Adding…
          </>
        ) : selectedCount > 1 ? (
          `Add ${selectedCount} members to sub-team`
        ) : (
          "Add to sub-team"
        )}
        </Button>
      </div>
    </div>
  );
}

const formatDateTime = (dateString) => {
  if (!dateString) return "N/A";
  const date = new Date(dateString);
  return date.toLocaleString("en-US", {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
};

const TEAM_ROLE_OPTIONS = [
  { value: "lead", label: "Lead" },
  { value: "member", label: "Member" },
  { value: "viewer", label: "Viewer" },
];

const getRoleBadgeColor = (role) => {
  const colors = {
    admin: "border border-orange-200 bg-orange-50 text-orange-900 shadow-sm",
    event_manager: "border border-blue-100 bg-blue-50 text-blue-900",
    sales_rep: "border border-emerald-100 bg-emerald-50 text-emerald-900",
    finance: "border border-amber-100 bg-amber-50 text-amber-900",
    viewer: "border border-gray-200 bg-gray-50 text-gray-800",
  };
  return colors[role] || "border border-gray-200 bg-gray-50 text-gray-800";
};

const TEAM_TABS = [
  { id: "members", label: "Members", icon: UserCheck },
  { id: "pending", label: "Pending", icon: Clock },
  { id: "access_requests", label: "Access requests", icon: UserPlus },
  { id: "subteams", label: "Sub-teams", icon: Network },
];

function teamTabCount(tabId, counts) {
  if (tabId === "members") return counts.members;
  if (tabId === "pending") return counts.pending;
  if (tabId === "access_requests") return counts.accessRequests;
  if (tabId === "subteams") return counts.subteams;
  return null;
}

export default function WorkspaceTeamsPage() {
  // Get user's workspace
  const { data: userProfile } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId = userProfile?.active_workspace?.id;
  const isWorkspaceAdminProfile =
    userProfile?.permissions?.is_workspace_admin === true;
  const rolesKey = workspaceId ? `/v1/${workspaceId}/roles/` : null;

  // Fetch workspace members
  const {
    data: members,
    error: membersError,
    isLoading: membersLoading,
  } = useSWR(workspaceId ? `workspace-members-${workspaceId}` : null, () =>
    apiClient.getWorkspaceMembers(workspaceId),
  );

  // Fetch pending invitations
  const {
    data: invitations,
    error: invitationsError,
    isLoading: invitationsLoading,
  } = useSWR(workspaceId ? `workspace-invitations-${workspaceId}` : null, () =>
    apiClient.getWorkspaceInvitations(workspaceId, { page_size: 200 }),
  );

  const accessRequestsKey =
    workspaceId && isWorkspaceAdminProfile
      ? `workspace-access-requests-${workspaceId}`
      : null;
  const {
    data: accessRequestsPayload,
    error: accessRequestsError,
    isLoading: accessRequestsLoading,
  } = useSWR(accessRequestsKey, () =>
    apiClient.listWorkspaceAccessRequests(workspaceId),
  );

  const teamsKey = workspaceId ? `workspace-teams-${workspaceId}` : null;
  const {
    data: teamsRaw,
    error: teamsError,
    isLoading: teamsLoading,
  } = useSWR(teamsKey, () => apiClient.listTeams(workspaceId));

  const { data: rolesData, isLoading: rolesLoading } = useSWR(rolesKey, () =>
    apiClient.getRoles(workspaceId),
  );

  // Seats come from the plan (Olai Team: 3 users). Same gate as Pana Outbound.
  const {
    seats: planSeats,
    seatLimitReached,
    mutate: mutateBilling,
  } = useWorkspaceSeats(workspaceId);
  const seatLimit = planSeats?.limit;
  const seatUsageLabel =
    seatLimit == null
      ? `${Number(planSeats?.used ?? 0)} / Unlimited`
      : `${Number(planSeats?.used ?? 0)} / ${seatLimit}`;
  const seatLimitMessage =
    Number(seatLimit) === 1
      ? "Your plan includes 1 user. Upgrade to the Team plan to add team members."
      : `Your plan includes ${seatLimit} users and all seats are in use (${seatUsageLabel}). Upgrade to invite more members.`;

  const workspaceRoles = useMemo(
    () => normalizeWorkspaceRoles(rolesData),
    [rolesData],
  );
  const defaultWorkspaceRole = useMemo(
    () => pickDefaultWorkspaceRoleName(workspaceRoles),
    [workspaceRoles],
  );

  const [activeTab, setActiveTab] = useState("members");
  const [isInviteDialogOpen, setIsInviteDialogOpen] = useState(false);
  const [isDeleteDialogOpen, setIsDeleteDialogOpen] = useState(false);
  const [isMemberDeleteDialogOpen, setIsMemberDeleteDialogOpen] =
    useState(false);
  const [inviteToDelete, setInviteToDelete] = useState(null);
  const [memberToRemove, setMemberToRemove] = useState(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [resendingId, setResendingId] = useState(null);
  const [accessReqBusyId, setAccessReqBusyId] = useState(null);
  const [accessRoleByRequestId, setAccessRoleByRequestId] = useState({});

  // Simple invite form state
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState("");
  const [isEditMemberDialogOpen, setIsEditMemberDialogOpen] = useState(false);
  const [memberToEdit, setMemberToEdit] = useState(null);
  const [editMemberRole, setEditMemberRole] = useState("");
  const [editMemberFirstName, setEditMemberFirstName] = useState("");
  const [editMemberLastName, setEditMemberLastName] = useState("");
  const [editMemberPhone, setEditMemberPhone] = useState("");
  const [editProfilePictureFile, setEditProfilePictureFile] = useState(null);
  const [editProfilePicturePreview, setEditProfilePicturePreview] =
    useState("");
  const [editRemoveProfilePicture, setEditRemoveProfilePicture] =
    useState(false);
  const [isSavingMemberRole, setIsSavingMemberRole] = useState(false);

  const [createTeamOpen, setCreateTeamOpen] = useState(false);
  /** After creating a sub-team, show member assignment in the same dialog. */
  const [createTeamPhase, setCreateTeamPhase] = useState("details");
  const [composeTeam, setComposeTeam] = useState(null);
  const [newTeamName, setNewTeamName] = useState("");
  const [newTeamDesc, setNewTeamDesc] = useState("");
  const [savingTeam, setSavingTeam] = useState(false);

  const [editTeamOpen, setEditTeamOpen] = useState(false);
  const [teamToEdit, setTeamToEdit] = useState(null);
  const [editTeamName, setEditTeamName] = useState("");
  const [editTeamDesc, setEditTeamDesc] = useState("");

  const [manageTeamOpen, setManageTeamOpen] = useState(false);
  const [manageTeam, setManageTeam] = useState(null);
  const [addToTeamUserIds, setAddToTeamUserIds] = useState([]);
  const [addToTeamRole, setAddToTeamRole] = useState("member");
  const [memberSearch, setMemberSearch] = useState("");
  const [addingTeamMember, setAddingTeamMember] = useState(false);
  const [removingTeamUserId, setRemovingTeamUserId] = useState(null);

  const [deleteTeamDialogOpen, setDeleteTeamDialogOpen] = useState(false);
  const [teamToDelete, setTeamToDelete] = useState(null);

  // Extract arrays from paginated responses
  const membersList = Array.isArray(members) ? members : members?.results || [];
  const invitationsList = Array.isArray(invitations)
    ? invitations
    : invitations?.results || [];
  const teamsList = Array.isArray(teamsRaw) ? teamsRaw : teamsRaw?.results || [];

  // Filter to show only pending invitations for the current workspace
  const pendingInvitations = invitationsList.filter(
    (inv) =>
      String(inv.workspace) === String(workspaceId) &&
      (inv.is_pending || inv.invite_token),
  );

  const accessRequestsList = accessRequestsPayload?.results ?? [];

  const {
    search: membersSearch,
    setSearch: setMembersSearch,
    paginatedItems: membersPageItems,
    totalCount: membersTotalCount,
    currentPage: membersPage,
    setCurrentPage: setMembersPage,
    pageSize: membersPageSize,
    setPageSize: setMembersPageSize,
    totalPages: membersTotalPages,
    rangeStart: membersRangeStart,
    rangeEnd: membersRangeEnd,
    isSearching: isMembersSearching,
  } = useSettingsListControls(membersList, {
    pageSize: TEAM_LIST_PAGE_SIZE,
    searchAccessor: (member) =>
      [member.user_name, member.user_email, member.role]
        .filter(Boolean)
        .join(" "),
  });

  const {
    search: pendingSearch,
    setSearch: setPendingSearch,
    paginatedItems: pendingPageItems,
    totalCount: pendingTotalCount,
    currentPage: pendingPage,
    setCurrentPage: setPendingPage,
    pageSize: pendingPageSize,
    setPageSize: setPendingPageSize,
    totalPages: pendingTotalPages,
    rangeStart: pendingRangeStart,
    rangeEnd: pendingRangeEnd,
    isSearching: isPendingSearching,
  } = useSettingsListControls(pendingInvitations, {
    pageSize: TEAM_LIST_PAGE_SIZE,
    searchAccessor: (inv) =>
      [
        inv.user_email,
        inv.invited_email,
        inv.invited_by_name,
        inv.role,
      ]
        .filter(Boolean)
        .join(" "),
  });

  const {
    search: accessSearch,
    setSearch: setAccessSearch,
    paginatedItems: accessPageItems,
    totalCount: accessTotalCount,
    currentPage: accessPage,
    setCurrentPage: setAccessPage,
    pageSize: accessPageSize,
    setPageSize: setAccessPageSize,
    totalPages: accessTotalPages,
    rangeStart: accessRangeStart,
    rangeEnd: accessRangeEnd,
    isSearching: isAccessSearching,
  } = useSettingsListControls(accessRequestsList, {
    pageSize: TEAM_LIST_PAGE_SIZE,
    searchAccessor: (row) =>
      [row.requester_name, row.requester_email].filter(Boolean).join(" "),
  });

  const {
    search: subteamsSearch,
    setSearch: setSubteamsSearch,
    paginatedItems: subteamsPageItems,
    totalCount: subteamsTotalCount,
    currentPage: subteamsPage,
    setCurrentPage: setSubteamsPage,
    pageSize: subteamsPageSize,
    setPageSize: setSubteamsPageSize,
    totalPages: subteamsTotalPages,
    rangeStart: subteamsRangeStart,
    rangeEnd: subteamsRangeEnd,
    isSearching: isSubteamsSearching,
  } = useSettingsListControls(teamsList, {
    pageSize: TEAM_LIST_PAGE_SIZE,
    searchAccessor: (team) =>
      [team.name, team.description].filter(Boolean).join(" "),
  });

  // Check if current user is admin
  const currentUserMembership = membersList.find(
    (m) => m.user === userProfile?.user?.id,
  );
  const isAdmin = currentUserMembership?.role === "admin";
  const workspaceOwnerId = userProfile?.active_workspace?.owner;
  const currentUserId = userProfile?.user?.id;

  /** Sub-team lead (not workspace admin): can edit team + roster with API limits. */
  const isTeamLead = (team) => {
    if (!team?.members || currentUserId == null) return false;
    const m = team.members.find(
      (x) =>
        String(x.user) === String(currentUserId) && x.is_active !== false,
    );
    return m?.role === "lead";
  };

  const canManageSubTeam = (team) => isAdmin || isTeamLead(team);

  useEffect(() => {
    if (!accessRequestsList.length) return;
    setAccessRoleByRequestId((prev) => {
      const next = { ...prev };
      for (const r of accessRequestsList) {
        if (next[r.id] == null) {
          next[r.id] = defaultWorkspaceRole;
        }
      }
      return next;
    });
  }, [accessRequestsList, defaultWorkspaceRole]);

  useEffect(() => {
    if (!workspaceRoles.length) return;

    setInviteRole((prev) => resolveWorkspaceRoleName(prev, workspaceRoles));
    setEditMemberRole((prev) =>
      prev ? resolveWorkspaceRoleName(prev, workspaceRoles) : prev,
    );
    setAccessRoleByRequestId((prev) => {
      const next = { ...prev };
      for (const key of Object.keys(next)) {
        next[key] = resolveWorkspaceRoleName(next[key], workspaceRoles);
      }
      return next;
    });
  }, [workspaceRoles]);

  const bumpAccessRequestCaches = () => {
    if (!workspaceId) return;
    globalMutate(`workspace-access-requests-${workspaceId}`);
    globalMutate(["access-req-count", workspaceId]);
    void mutateBilling();
  };

  const handleApproveAccessRequest = async (reqRow) => {
    if (!workspaceId || !reqRow?.id) return;
    const role = accessRoleByRequestId[reqRow.id] || defaultWorkspaceRole;
    setAccessReqBusyId(reqRow.id);
    try {
      await apiClient.approveWorkspaceAccessRequest(
        workspaceId,
        reqRow.id,
        role,
      );
      toast.success("Invitation sent.");
      bumpAccessRequestCaches();
      globalMutate(workspaceId ? `workspace-invitations-${workspaceId}` : null);
    } catch (e) {
      toast.error(e.message || "Could not approve.");
    } finally {
      setAccessReqBusyId(null);
    }
  };

  const handleDeclineAccessRequest = async (reqRow) => {
    if (!workspaceId || !reqRow?.id) return;
    setAccessReqBusyId(reqRow.id);
    try {
      await apiClient.declineWorkspaceAccessRequest(workspaceId, reqRow.id);
      toast.success("Request declined.");
      bumpAccessRequestCaches();
    } catch (e) {
      toast.error(e.message || "Could not decline.");
    } finally {
      setAccessReqBusyId(null);
    }
  };

  const openEditMember = (member) => {
    setMemberToEdit(member);
    setEditMemberRole(
      resolveWorkspaceRoleName(member.role, workspaceRoles),
    );
    setEditMemberFirstName(member.user_first_name || "");
    setEditMemberLastName(member.user_last_name || "");
    setEditMemberPhone(member.user_phone || "");
    setEditProfilePictureFile(null);
    setEditProfilePicturePreview("");
    setEditRemoveProfilePicture(false);
    setIsEditMemberDialogOpen(true);
  };

  useEffect(() => {
    if (!editProfilePictureFile) {
      setEditProfilePicturePreview("");
      return;
    }
    const objectUrl = URL.createObjectURL(editProfilePictureFile);
    setEditProfilePicturePreview(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [editProfilePictureFile]);

  const resetEditMemberForm = () => {
    setMemberToEdit(null);
    setEditProfilePictureFile(null);
    setEditProfilePicturePreview("");
    setEditRemoveProfilePicture(false);
  };

  const handleEditMemberSave = async () => {
    if (!memberToEdit || !workspaceId) return;
    setIsSavingMemberRole(true);
    try {
      let profilePictureUrl;
      if (editProfilePictureFile) {
        toast.loading("Uploading profile picture…", {
          id: "member-profile-upload",
        });
        const presignedData = await apiClient.getProfilePicturePresignedUrl(
          editProfilePictureFile.name,
          editProfilePictureFile.type,
          workspaceId,
          memberToEdit.user,
        );
        const uploadResponse = await fetch(presignedData.url, {
          method: "PUT",
          headers: { "Content-Type": editProfilePictureFile.type },
          body: editProfilePictureFile,
        });
        if (!uploadResponse.ok)
          throw new Error("Profile picture upload failed");
        profilePictureUrl = presignedData.publicUrl;
        toast.success("Profile picture uploaded", {
          id: "member-profile-upload",
        });
      }

      const payload = {
        role: editMemberRole,
        first_name: editMemberFirstName,
        last_name: editMemberLastName,
        phone: editMemberPhone,
      };
      if (profilePictureUrl !== undefined) {
        payload.profile_picture = profilePictureUrl;
      } else if (editRemoveProfilePicture && !editProfilePictureFile) {
        payload.profile_picture = "";
      }

      await apiClient.updateWorkspaceMember(
        workspaceId,
        memberToEdit.id,
        payload,
      );
      toast.success("Member updated");
      setIsEditMemberDialogOpen(false);
      resetEditMemberForm();
      globalMutate(workspaceId ? `workspace-members-${workspaceId}` : null);
      void mutateBilling();
    } catch (err) {
      toast.error(err.message || "Failed to update member", {
        id: "member-profile-upload",
      });
    } finally {
      setIsSavingMemberRole(false);
    }
  };

  const handleInviteSubmit = async (e) => {
    e.preventDefault();

    if (!inviteEmail.trim()) {
      toast.error("Please enter an email address");
      return;
    }

    if (!inviteRole) {
      toast.error("Please select a role");
      return;
    }

    if (!workspaceRoles.some((role) => role.name === inviteRole)) {
      toast.error("Selected role is no longer available");
      return;
    }

    if (!workspaceId) {
      toast.error("Workspace not found");
      return;
    }

    if (seatLimitReached) {
      toast.error(seatLimitMessage);
      return;
    }

    setIsSubmitting(true);
    try {
      await apiClient.inviteWorkspaceMember(
        workspaceId,
        inviteEmail.trim(),
        inviteRole,
      );
      toast.success(`Invitation sent to ${inviteEmail}`);
      setIsInviteDialogOpen(false);
      setInviteEmail("");
      setInviteRole(defaultWorkspaceRole);
      // Refresh invitations list
      globalMutate(workspaceId ? `workspace-invitations-${workspaceId}` : null);
      void mutateBilling();
    } catch (err) {
      toast.error(err.message || "Failed to send invitation");
    } finally {
      setIsSubmitting(false);
    }
  };

  const handleResendInvite = async (invitationId) => {
    setResendingId(invitationId);
    try {
      await apiClient.resendInvitation(invitationId);
      toast.success("Invitation resent successfully");
    } catch (err) {
      toast.error(err.message || "Failed to resend invitation");
    } finally {
      setResendingId(null);
    }
  };

  const handleDeleteInviteClick = (invitation) => {
    setInviteToDelete(invitation);
    setIsDeleteDialogOpen(true);
  };

  const handleDeleteInviteConfirm = async () => {
    if (!inviteToDelete) return;
    try {
      await apiClient.deleteInvitation(inviteToDelete.id);
      toast.success("Invitation cancelled");
      globalMutate(workspaceId ? `workspace-invitations-${workspaceId}` : null);
      setIsDeleteDialogOpen(false);
      setInviteToDelete(null);
    } catch (err) {
      toast.error(err.message || "Failed to cancel invitation");
    }
  };

  const handleRemoveMemberClick = (member) => {
    setMemberToRemove(member);
    setIsMemberDeleteDialogOpen(true);
  };

  const handleRemoveMemberConfirm = async () => {
    if (!memberToRemove || !workspaceId) return;

    setIsSubmitting(true);

    try {
      const response = await apiClient.removeWorkspaceMember(
        workspaceId,
        memberToRemove.id,
      );

      if (response.user_deleted) {
        toast.success(
          `${memberToRemove.user_name || memberToRemove.user_email}'s account has been scheduled for deletion.`,
        );
      } else {
        toast.success(
          `${memberToRemove.user_name || memberToRemove.user_email} removed from workspace`,
        );
      }

      globalMutate(
        workspaceId ? `workspace-members-${workspaceId}` : null,
      );

      setIsMemberDeleteDialogOpen(false);
      setMemberToRemove(null);
    } catch (err: any) {
      toast.error(err.message || "Failed to remove member");
    } finally {
      setIsSubmitting(false);
    }
  };

  const openCreateTeam = () => {
    setCreateTeamPhase("details");
    setComposeTeam(null);
    setNewTeamName("");
    setNewTeamDesc("");
    setAddToTeamUserIds([]);
    setAddToTeamRole("member");
    setMemberSearch("");
    setCreateTeamOpen(true);
  };

  const applyTeamFromList = (teamId, list) => {
    const tid = String(teamId);
    const next = list.find((t) => String(teamIdOf(t)) === tid);
    if (!next) return;
    setManageTeam((prev) =>
      prev && String(teamIdOf(prev)) === tid ? next : prev,
    );
    setComposeTeam((prev) =>
      prev && String(teamIdOf(prev)) === tid ? next : prev,
    );
  };

  /** Workspace member row may expose `user` as UUID string or nested object. */
  const memberUserId = (m) => {
    if (!m) return "";
    const u = m.user;
    if (u && typeof u === "object" && u.id != null) return String(u.id);
    if (u != null && u !== "") return String(u);
    return "";
  };

  const handleCreateTeamSubmit = async (e) => {
    e?.preventDefault?.();
    if (!workspaceId || !newTeamName.trim()) {
      toast.error("Enter a team name");
      return;
    }
    setSavingTeam(true);
    try {
      const created = await apiClient.createTeam(workspaceId, {
        name: newTeamName.trim(),
        description: (newTeamDesc || "").trim() || "",
      });
      toast.success("Sub-team created — add members below.");
      globalMutate(teamsKey);
      setComposeTeam({
        ...created,
        members: created?.members || [],
      });
      setCreateTeamPhase("members");
      setAddToTeamUserIds([]);
      setAddToTeamRole("member");
      setMemberSearch("");
    } catch (err) {
      toast.error(err.message || "Could not create sub-team");
    } finally {
      setSavingTeam(false);
    }
  };

  const handleCreateFlowDone = () => {
    setCreateTeamOpen(false);
    setCreateTeamPhase("details");
    setComposeTeam(null);
    setNewTeamName("");
    setNewTeamDesc("");
    setAddToTeamUserIds([]);
    setMemberSearch("");
  };

  const openEditTeam = (team) => {
    setTeamToEdit(team);
    setEditTeamName(team.name || "");
    setEditTeamDesc(team.description || "");
    setEditTeamOpen(true);
  };

  const handleEditTeamSave = async () => {
    const editTid = teamIdOf(teamToEdit);
    if (!workspaceId || !editTid) return;
    setSavingTeam(true);
    try {
      await apiClient.updateTeam(workspaceId, editTid, {
        name: editTeamName.trim(),
        description: (editTeamDesc || "").trim() || "",
      });
      toast.success("Sub-team updated");
      globalMutate(teamsKey);
      setEditTeamOpen(false);
      setTeamToEdit(null);
    } catch (err) {
      toast.error(err.message || "Could not update sub-team");
    } finally {
      setSavingTeam(false);
    }
  };

  const openManageTeam = (team) => {
    setManageTeam(team);
    setAddToTeamUserIds([]);
    setAddToTeamRole("member");
    setMemberSearch("");
    setManageTeamOpen(true);
  };

  const activeTeamMembers = (team) =>
    (team?.members || []).filter((m) => m.is_active !== false);

  /** Workspace members eligible to be added, deduped by user id. */
  const workspaceUsersNotInTeam = (team) => {
    const inTeam = new Set(
      activeTeamMembers(team).map((m) => memberUserId(m)),
    );
    const seen = new Set();
    const eligible = [];
    for (const m of membersList) {
      const uid = memberUserId(m);
      if (!uid || inTeam.has(uid) || seen.has(uid)) continue;
      seen.add(uid);
      eligible.push(m);
    }
    return eligible;
  };

  const filterBySearch = (list) => {
    const q = memberSearch.trim().toLowerCase();
    if (!q) return list;
    return list.filter((m) => {
      const name = (m.user_name || "").toLowerCase();
      const email = (m.user_email || "").toLowerCase();
      return name.includes(q) || email.includes(q);
    });
  };

  const toggleAddUserId = (uid) => {
    setAddToTeamUserIds((prev) =>
      prev.includes(uid) ? prev.filter((x) => x !== uid) : [...prev, uid],
    );
  };

  const handleAddToTeam = async (targetTeam = manageTeam) => {
    const tid = teamIdOf(targetTeam);
    if (!workspaceId || !tid) {
      toast.error("Missing workspace or team.");
      return;
    }
    const uids = (addToTeamUserIds || [])
      .map((x) => String(x || "").trim())
      .filter((x) => x && x !== "__none__");
    if (uids.length === 0) {
      toast.error("Choose at least one workspace member to add.");
      return;
    }
    setAddingTeamMember(true);
    const succeeded = [];
    const failed = [];
    try {
      for (const uid of uids) {
        try {
          await apiClient.addTeamMember(workspaceId, tid, uid, addToTeamRole);
          succeeded.push(uid);
        } catch (err) {
          failed.push({ uid, message: err?.message || "Request failed" });
        }
      }

      if (succeeded.length > 0) {
        toast.success(
          succeeded.length === 1
            ? "Member added to sub-team"
            : `${succeeded.length} members added to sub-team`,
        );
      }
      if (failed.length > 0) {
        toast.error(
          failed.length === 1
            ? failed[0].message
            : `Failed to add ${failed.length} member(s)`,
        );
      }

      const updated = await apiClient.listTeams(workspaceId);
      const list = Array.isArray(updated) ? updated : updated?.results || [];
      applyTeamFromList(tid, list);
      globalMutate(teamsKey);
      setAddToTeamUserIds([]);
      setAddToTeamRole("member");
      setMemberSearch("");
    } finally {
      setAddingTeamMember(false);
    }
  };

  const handleRemoveFromTeam = async (userId, targetTeam = manageTeam) => {
    const tid = teamIdOf(targetTeam);
    if (!workspaceId || !tid) return;
    setRemovingTeamUserId(userId);
    try {
      await apiClient.removeTeamMember(workspaceId, tid, userId);
      toast.success("Removed from sub-team");
      const updated = await apiClient.listTeams(workspaceId);
      const list = Array.isArray(updated) ? updated : updated?.results || [];
      applyTeamFromList(tid, list);
      globalMutate(teamsKey);
    } catch (err) {
      toast.error(err.message || "Could not remove member");
    } finally {
      setRemovingTeamUserId(null);
    }
  };

  const confirmDeleteTeam = (team) => {
    setTeamToDelete(team);
    setDeleteTeamDialogOpen(true);
  };

  const handleDeleteTeamConfirm = async () => {
    const delTid = teamIdOf(teamToDelete);
    if (!workspaceId || !delTid) return;
    setSavingTeam(true);
    try {
      await apiClient.deleteTeam(workspaceId, delTid);
      toast.success("Sub-team deleted");
      globalMutate(teamsKey);
      setDeleteTeamDialogOpen(false);
      setTeamToDelete(null);
      if (teamIdOf(manageTeam) === delTid) {
        setManageTeamOpen(false);
        setManageTeam(null);
      }
    } catch (err) {
      toast.error(err.message || "Could not delete sub-team");
    } finally {
      setSavingTeam(false);
    }
  };

  const tabCounts = {
    members: membersList.length,
    pending: pendingInvitations.length,
    accessRequests: accessRequestsList.length,
    subteams: teamsList.length,
  };

  const teamsPageSubtitle =
    activeTab === "members"
      ? "People with access to this workspace."
      : activeTab === "pending"
        ? "Invitations that have not been accepted yet."
        : activeTab === "access_requests"
          ? "People who asked to join using your company email domain."
          : "Groups inside your workspace for handoffs and reporting.";

  const showInviteAction =
    isAdmin &&
    (activeTab === "members" ||
      activeTab === "pending" ||
      activeTab === "access_requests");
  const showCreateSubTeamAction = activeTab === "subteams" && isAdmin;

  return (
    <div className="mx-auto max-w-5xl px-8 py-8">
      <div className="mb-6">
        <h1 className="text-2xl font-semibold tracking-tight text-gray-900">
          Teams
        </h1>
        <p className="mt-1 text-sm text-gray-500">{teamsPageSubtitle}</p>
      </div>

      <div className="mb-6 flex gap-2.5 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm text-gray-600">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-gray-400" aria-hidden />
        <p>
          Manage workspace members, invitations, and sub-teams from this page.
        </p>
      </div>

      <div className="mb-6 border-b border-gray-200 pb-2">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
          <div
            className="flex min-h-10 flex-wrap items-end gap-2"
            role="tablist"
            aria-label="Team sections"
          >
            {TEAM_TABS.map((tab, index) => {
              const isActive = activeTab === tab.id;
              const count = teamTabCount(tab.id, tabCounts);

              return (
                <div key={tab.id} className="flex items-end">
                  {index === 1 ? (
                    <div
                      className="mx-2.5 mb-2 hidden h-5 w-px shrink-0 bg-gray-200 sm:block"
                      aria-hidden
                    />
                  ) : null}
                  <button
                    type="button"
                    role="tab"
                    aria-selected={isActive}
                    onClick={() => setActiveTab(tab.id)}
                    className={cn(
                      "flex items-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition-colors",
                      isActive
                        ? "bg-gray-100 text-gray-900"
                        : "text-gray-900 hover:bg-gray-100",
                    )}
                  >
                    <span>{tab.label}</span>
                    {count !== null ? (
                      <span
                        className={cn(
                          "min-w-[1.375rem] rounded px-1.5 py-0.5 text-center text-xs font-medium tabular-nums",
                          isActive
                            ? "bg-white text-gray-600"
                            : "bg-gray-100 text-gray-500",
                          tab.id === "access_requests" &&
                            count > 0 &&
                            !isActive &&
                            "bg-amber-100 text-amber-800",
                        )}
                      >
                        {count > 99 ? "99+" : count}
                      </span>
                    ) : null}
                  </button>
                </div>
              );
            })}
          </div>

          {(showInviteAction || showCreateSubTeamAction) && (
            <div className="flex shrink-0 items-center pb-1 sm:ml-4">
              {showInviteAction ? (
                <Button
                  type="button"
                  onClick={() => {
                    setInviteRole((prev) => prev || defaultWorkspaceRole);
                    setIsInviteDialogOpen(true);
                  }}
                  className="h-9 gap-2 rounded-lg px-4"
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  Invite member
                </Button>
              ) : null}
              {showCreateSubTeamAction ? (
                <Button
                  type="button"
                  onClick={openCreateTeam}
                  className="h-9 gap-2 rounded-lg px-4"
                >
                  <Plus className="h-4 w-4" aria-hidden />
                  Create sub-team
                </Button>
              ) : null}
            </div>
          )}
        </div>
      </div>

      {activeTab === "members" && (
        <div>
          <SettingsEntitySearch
            value={membersSearch}
            onChange={setMembersSearch}
            placeholder="Search members…"
          />
          <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50/80">
                    <th className="h-12 px-5 text-left align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Member
                    </th>
                    <th className="h-12 px-5 text-left align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Role
                    </th>
                    <th className="h-12 px-5 text-left align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Joined
                    </th>
                    {isAdmin && (
                      <th className="h-12 px-5 text-right align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                        Actions
                      </th>
                    )}
                  </tr>
                </thead>
                <tbody>
                  {membersLoading && (
                    <tr>
                      <td
                        colSpan={isAdmin ? 4 : 3}
                        className="h-24 text-center"
                      >
                        <div className="flex items-center justify-center gap-2 text-muted-foreground">
                          <InlineLoader />
                          <span>Loading members...</span>
                        </div>
                      </td>
                    </tr>
                  )}
                  {!membersLoading && membersList.length === 0 && (
                    <tr>
                      <td
                        colSpan={isAdmin ? 4 : 3}
                        className="h-24 text-center text-muted-foreground"
                      >
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Users className="h-8 w-8 opacity-50" />
                          <p>No members yet</p>
                        </div>
                      </td>
                    </tr>
                  )}
                  {!membersLoading &&
                    membersList.length > 0 &&
                    membersPageItems.length === 0 && (
                      <tr>
                        <td
                          colSpan={isAdmin ? 4 : 3}
                          className="h-24 text-center text-muted-foreground"
                        >
                          {isMembersSearching
                            ? "No members match your search."
                            : "No members to show."}
                        </td>
                      </tr>
                    )}
                  {!membersLoading &&
                    membersPageItems.map((member) => (
                      <tr
                        key={member.id}
                        className="border-b last:border-b-0 transition-colors hover:bg-muted/50"
                      >
                        <td className="p-4 align-middle">
                          <div className="flex items-center gap-3">
                            <UserAvatar
                              name={member.user_name || member.user_email}
                              toneSeed={`${member.user_name || ""}|${member.user_email || ""}`}
                              size="lg"
                              className="shrink-0"
                              src={member.user_avatar_url}
                            />
                            <div>
                              <div className="flex items-center gap-2 font-medium">
                                {member.user_name || "Unknown"}
                                {String(memberUserId(member)) ===
                                  String(workspaceOwnerId) && (
                                  <Badge className="border border-amber-200 bg-amber-50 text-amber-900">
                                    <Crown className="mr-1 h-3 w-3" />
                                    Owner
                                  </Badge>
                                )}
                              </div>
                              <div className="text-sm text-muted-foreground">
                                {member.user_email}
                              </div>
                            </div>
                          </div>
                        </td>
                        <td className="p-4 align-middle">
                          <Badge className={getRoleBadgeColor(member.role)}>
                            <Shield className="h-3 w-3 mr-1" />
                            {member.role
                              ?.replace("_", " ")
                              .replace(/\b\w/g, (l) => l.toUpperCase())}
                          </Badge>
                        </td>
                        <td className="p-4 align-middle text-sm text-muted-foreground">
                          {formatDateTime(member.joined_at || member.created_at)}
                        </td>
                        {isAdmin && (
                          <td className="p-4 align-middle text-right">
                            {member.user !== userProfile?.user?.id &&
                            member.user !== workspaceOwnerId ? (
                              <DropdownMenu>
                                <DropdownMenuTrigger asChild>
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className="text-muted-foreground hover:text-foreground"
                                    aria-label="Member actions"
                                  >
                                    <MoreHorizontal className="h-5 w-5" />
                                  </Button>
                                </DropdownMenuTrigger>
                                <DropdownMenuContent
                                  align="end"
                                  className="w-48"
                                >
                                  <DropdownMenuItem
                                    className="cursor-pointer gap-2"
                                    onClick={() => openEditMember(member)}
                                  >
                                    <Pencil className="h-4 w-4" />
                                    Edit member
                                  </DropdownMenuItem>
                                  <DropdownMenuSeparator />
                                  <DropdownMenuItem
                                    className="cursor-pointer gap-2 text-destructive focus:text-destructive"
                                    onClick={() =>
                                      handleRemoveMemberClick(member)
                                    }
                                  >
                                    <Trash2 className="h-4 w-4" />
                                    Remove from workspace
                                  </DropdownMenuItem>
                                </DropdownMenuContent>
                              </DropdownMenu>
                            ) : null}
                          </td>
                        )}
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
          <SettingsEntityPagination
            show={!membersLoading}
            rangeStart={membersRangeStart}
            rangeEnd={membersRangeEnd}
            totalCount={membersTotalCount}
            currentPage={membersPage}
            totalPages={membersTotalPages}
            onPageChange={setMembersPage}
            pageSize={membersPageSize}
            onPageSizeChange={setMembersPageSize}
            itemLabel="member"
          />
        </div>
      )}

      {activeTab === "pending" && (
        <div>
          <SettingsEntitySearch
            value={pendingSearch}
            onChange={setPendingSearch}
            placeholder="Search invitations…"
          />
          <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
            <div className="overflow-x-auto">
              <table className="w-full">
                <thead>
                  <tr className="border-b border-gray-100 bg-gray-50/80">
                    <th className="h-12 px-5 text-left align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Email
                    </th>
                    <th className="h-12 px-5 text-left align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Role
                    </th>
                    <th className="h-12 px-5 text-left align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Invited By
                    </th>
                    <th className="h-12 px-5 text-left align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Sent
                    </th>
                    <th className="h-12 px-5 text-right align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                      Actions
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {invitationsLoading && (
                    <tr>
                      <td colSpan={5} className="h-24 text-center">
                        <div className="flex items-center justify-center gap-2 text-muted-foreground">
                          <InlineLoader />
                          <span>Loading invitations...</span>
                        </div>
                      </td>
                    </tr>
                  )}
                  {!invitationsLoading && pendingInvitations.length === 0 && (
                    <tr>
                      <td
                        colSpan={5}
                        className="h-24 text-center text-muted-foreground"
                      >
                        <div className="flex flex-col items-center justify-center gap-2">
                          <Mail className="h-8 w-8 opacity-50" />
                          <p>No pending invitations</p>
                        </div>
                      </td>
                    </tr>
                  )}
                  {!invitationsLoading &&
                    pendingInvitations.length > 0 &&
                    pendingPageItems.length === 0 && (
                      <tr>
                        <td
                          colSpan={5}
                          className="h-24 text-center text-muted-foreground"
                        >
                          {isPendingSearching
                            ? "No invitations match your search."
                            : "No invitations to show."}
                        </td>
                      </tr>
                    )}
                  {!invitationsLoading &&
                    pendingPageItems.map((invitation) => (
                      <tr
                        key={invitation.id}
                        className="border-b last:border-b-0 border-gray-100 transition-colors last:border-0 hover:bg-orange-50/30"
                      >
                        <td className="p-4 align-middle">
                          <div className="flex items-center gap-3">
                            <UserAvatar
                              name={
                                invitation.user_email ||
                                invitation.invited_email
                              }
                              size="lg"
                              className="shrink-0"
                            />
                            <div>
                              <div className="font-medium">
                                {invitation.user_email ||
                                  invitation.invited_email}
                              </div>
                              <Badge
                                variant="secondary"
                                className="mt-1 border border-orange-100 bg-orange-50/80 text-orange-800"
                              >
                                <Clock className="mr-1 h-3 w-3" />
                                Pending
                              </Badge>
                            </div>
                          </div>
                        </td>
                        <td className="p-4 align-middle">
                          <Badge className={getRoleBadgeColor(invitation.role)}>
                            {invitation.role
                              ?.replace("_", " ")
                              .replace(/\b\w/g, (l) => l.toUpperCase())}
                          </Badge>
                        </td>
                        <td className="p-4 align-middle text-sm text-muted-foreground">
                          {invitation.invited_by_name || "—"}
                        </td>
                        <td className="p-4 align-middle text-sm text-muted-foreground">
                          {formatDateTime(invitation.created_at)}
                        </td>
                        <td className="p-4 align-middle">
                          <div className="flex items-center justify-end gap-2">
                            {isAdmin && (
                              <>
                                <Button
                                  variant="ghost"
                                  size="sm"
                                  onClick={() => handleResendInvite(invitation.id)}
                                  disabled={resendingId === invitation.id}
                                >
                                  {resendingId === invitation.id ? (
                                    <ButtonLoader />
                                  ) : (
                                    <RefreshCw className="h-4 w-4" />
                                  )}
                                  <span className="ml-1">Resend</span>
                                </Button>
                                <Button
                                  variant="ghost"
                                  size="icon"
                                  onClick={() =>
                                    handleDeleteInviteClick(invitation)
                                  }
                                  className="text-destructive hover:text-destructive"
                                >
                                  <Trash2 className="h-4 w-4" />
                                </Button>
                              </>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                </tbody>
              </table>
            </div>
          </div>
          <SettingsEntityPagination
            show={!invitationsLoading}
            rangeStart={pendingRangeStart}
            rangeEnd={pendingRangeEnd}
            totalCount={pendingTotalCount}
            currentPage={pendingPage}
            totalPages={pendingTotalPages}
            onPageChange={setPendingPage}
            pageSize={pendingPageSize}
            onPageSizeChange={setPendingPageSize}
            itemLabel="invitation"
          />
        </div>
      )}

      {activeTab === "access_requests" && (
        <div>
          {!isAdmin ? (
            <p className="text-sm text-muted-foreground">
              Only workspace admins can review domain access requests.
            </p>
          ) : (
            <>
              <SettingsEntitySearch
                value={accessSearch}
                onChange={setAccessSearch}
                placeholder="Search access requests…"
              />
              <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                {accessRequestsError && (
                  <p className="p-4 text-sm text-destructive">
                    Could not load access requests.
                  </p>
                )}
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-gray-100 bg-gray-50/80">
                        <th className="h-12 px-5 text-left align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Requester
                        </th>
                        <th className="h-12 px-5 text-left align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Requested
                        </th>
                        <th className="h-12 px-5 text-left align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Role
                        </th>
                        <th className="h-12 px-5 text-right align-middle text-xs font-semibold uppercase tracking-wide text-gray-500">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {accessRequestsLoading && (
                        <tr>
                          <td colSpan={4} className="h-24 text-center">
                            <div className="flex items-center justify-center gap-2 text-muted-foreground">
                              <InlineLoader />
                              <span>Loading access requests…</span>
                            </div>
                          </td>
                        </tr>
                      )}
                      {!accessRequestsLoading &&
                        accessRequestsList.length === 0 && (
                          <tr>
                            <td
                              colSpan={4}
                              className="h-24 text-center text-muted-foreground"
                            >
                              <div className="flex flex-col items-center justify-center gap-2 py-6">
                                <UserPlus className="h-8 w-8 opacity-50" />
                                <p>No pending access requests</p>
                                <p className="max-w-md text-xs">
                                  When someone tries to sign up with your company
                                  domain, they can request access and you can
                                  approve them here or via email.
                                </p>
                              </div>
                            </td>
                          </tr>
                        )}
                      {!accessRequestsLoading &&
                        accessRequestsList.length > 0 &&
                        accessPageItems.length === 0 && (
                          <tr>
                            <td
                              colSpan={4}
                              className="h-24 text-center text-muted-foreground"
                            >
                              {isAccessSearching
                                ? "No access requests match your search."
                                : "No access requests to show."}
                            </td>
                          </tr>
                        )}
                      {!accessRequestsLoading &&
                        accessPageItems.map((row) => (
                          <tr
                            key={row.id}
                            className="border-b last:border-b-0 border-gray-100 transition-colors last:border-0 hover:bg-violet-50/40"
                          >
                            <td className="p-4 align-middle">
                              <div className="font-medium text-gray-900">
                                {row.requester_name?.trim() ||
                                  row.requester_email?.split("@")[0]}
                              </div>
                              <div className="text-sm text-muted-foreground">
                                {row.requester_email}
                              </div>
                            </td>
                            <td className="p-4 align-middle text-sm text-muted-foreground">
                              {formatDateTime(row.created_at)}
                            </td>
                            <td className="p-4 align-middle">
                              <WorkspaceRoleSelect
                                id={`access-request-role-${row.id}`}
                                value={
                                  accessRoleByRequestId[row.id] ||
                                  defaultWorkspaceRole
                                }
                                onValueChange={(v) =>
                                  setAccessRoleByRequestId((prev) => ({
                                    ...prev,
                                    [row.id]: v,
                                  }))
                                }
                                roles={workspaceRoles}
                                loading={rolesLoading}
                                disabled={accessReqBusyId === row.id}
                                triggerClassName="h-9 w-[168px] rounded-lg border-gray-200 bg-white"
                              />
                            </td>
                            <td className="p-4 align-middle text-right">
                              <div className="flex flex-wrap justify-end gap-2">
                                <Button
                                  type="button"
                                  size="sm"
                                  variant="outline"
                                  className="rounded-lg"
                                  disabled={accessReqBusyId === row.id}
                                  onClick={() =>
                                    handleDeclineAccessRequest(row)
                                  }
                                >
                                  Decline
                                </Button>
                                <Button
                                  type="button"
                                  size="sm"
                                  className="rounded-lg bg-primary"
                                  disabled={accessReqBusyId === row.id}
                                  onClick={() =>
                                    handleApproveAccessRequest(row)
                                  }
                                >
                                  {accessReqBusyId === row.id ? (
                                    <ButtonLoader className="mr-1" />
                                  ) : null}
                                  Approve
                                </Button>
                              </div>
                            </td>
                          </tr>
                        ))}
                    </tbody>
                  </table>
                </div>
              </div>
              <SettingsEntityPagination
                show={!accessRequestsLoading}
                rangeStart={accessRangeStart}
                rangeEnd={accessRangeEnd}
                totalCount={accessTotalCount}
                currentPage={accessPage}
                totalPages={accessTotalPages}
                onPageChange={setAccessPage}
                pageSize={accessPageSize}
                onPageSizeChange={setAccessPageSize}
                itemLabel="request"
              />
            </>
          )}
        </div>
      )}

      {activeTab === "subteams" && (
        <div className="space-y-4">
            <SettingsEntitySearch
              value={subteamsSearch}
              onChange={setSubteamsSearch}
              placeholder="Search sub-teams…"
            />
            {teamsError && (
              <p className="text-sm text-destructive">
                Could not load sub-teams.
              </p>
            )}
            {teamsLoading && (
              <div className="flex items-center justify-center gap-2 py-12 text-muted-foreground">
                <InlineLoader />
                <span>Loading sub-teams…</span>
              </div>
            )}
            {!teamsLoading && !teamsError && teamsList.length === 0 && (
              <div className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-gray-200 py-16 text-center text-muted-foreground">
                <Network className="h-10 w-10 opacity-40" />
                <p className="font-medium text-gray-900">No sub-teams yet</p>
                <p className="max-w-sm text-sm">
                  Sub-teams help you segment members for reporting and handoffs.
                </p>
              </div>
            )}
            {!teamsLoading &&
              teamsList.length > 0 &&
              subteamsPageItems.length === 0 && (
                <div className="rounded-lg border border-gray-200 bg-white px-4 py-12 text-center text-sm text-muted-foreground">
                  {isSubteamsSearching
                    ? "No sub-teams match your search."
                    : "No sub-teams to show."}
                </div>
              )}
            {!teamsLoading && subteamsPageItems.length > 0 && (
              <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
                <div className="overflow-x-auto">
                  <table className="w-full">
                    <thead>
                      <tr className="border-b border-gray-100 bg-gray-50/80">
                        <th className="h-12 px-4 text-left align-middle text-sm font-medium text-muted-foreground">
                          Name
                        </th>
                        <th className="h-12 px-4 text-left align-middle text-sm font-medium text-muted-foreground">
                          Description
                        </th>
                        <th className="h-12 px-4 text-left align-middle text-sm font-medium text-muted-foreground">
                          Members
                        </th>
                        <th className="h-12 px-4 text-right align-middle text-sm font-medium text-muted-foreground">
                          Actions
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {subteamsPageItems.map((team) => {
                        const tmembers = activeTeamMembers(team);
                        const count = team.member_count ?? tmembers.length;
                        return (
                          <tr
                            key={teamIdOf(team)}
                            className="border-b last:border-b-0 border-gray-100 transition-colors last:border-0 hover:bg-muted/50"
                          >
                            <td className="p-4 align-middle">
                              <span className="font-medium text-gray-900">
                                {team.name}
                              </span>
                            </td>
                            <td className="max-w-md p-4 align-middle text-sm text-muted-foreground">
                              {team.description ? (
                                <span className="line-clamp-2">
                                  {team.description}
                                </span>
                              ) : (
                                <span className="text-gray-400">—</span>
                              )}
                            </td>
                            <td className="p-4 align-middle text-sm text-muted-foreground">
                              {count}
                            </td>
                            <td className="p-4 align-middle text-right">
                              <div className="flex flex-wrap items-center justify-end gap-1">
                                {canManageSubTeam(team) && (
                                  <>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="text-muted-foreground hover:text-foreground"
                                      aria-label="Manage members"
                                      onClick={() => openManageTeam(team)}
                                    >
                                      <Users className="h-4 w-4" />
                                    </Button>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="icon"
                                      className="text-muted-foreground hover:text-foreground"
                                      aria-label="Edit sub-team"
                                      onClick={() => openEditTeam(team)}
                                    >
                                      <Pen className="h-4 w-4" />
                                    </Button>
                                  </>
                                )}
                                {isAdmin && (
                                  <Button
                                    type="button"
                                    variant="ghost"
                                    size="icon"
                                    className="text-destructive hover:text-destructive"
                                    aria-label="Delete sub-team"
                                    onClick={() => confirmDeleteTeam(team)}
                                  >
                                    <Trash2 className="h-4 w-4" />
                                  </Button>
                                )}
                                {!canManageSubTeam(team) && !isAdmin && (
                                  <span className="text-sm text-muted-foreground">
                                    —
                                  </span>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            )}
            <SettingsEntityPagination
              show={!teamsLoading && teamsList.length > 0}
              rangeStart={subteamsRangeStart}
              rangeEnd={subteamsRangeEnd}
              totalCount={subteamsTotalCount}
              currentPage={subteamsPage}
              totalPages={subteamsTotalPages}
              onPageChange={setSubteamsPage}
              pageSize={subteamsPageSize}
              onPageSizeChange={setSubteamsPageSize}
              itemLabel="sub-team"
            />
          </div>
      )}

      {/* Invite Member Dialog */}
      <Dialog open={isInviteDialogOpen} onOpenChange={setIsInviteDialogOpen}>
        <DialogContent className={cn(teamDialogContentClass, "sm:max-w-md")}>
          <DialogHeader className={teamDialogHeaderClass}>
            <DialogTitle className="text-base font-semibold text-gray-900">
              Invite team member
            </DialogTitle>
            <DialogDescription className="text-sm text-gray-500">
              Send an invitation email to add a new member to your workspace.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleInviteSubmit}>
            <div className={teamDialogBodyClass}>
              {seatLimitReached ? (
                <div className="flex flex-col gap-2 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2.5 text-sm text-amber-950 sm:flex-row sm:items-center sm:justify-between">
                  <p>{seatLimitMessage}</p>
                  {workspaceId ? (
                    <Button
                      asChild
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 shrink-0 border-amber-200 bg-white text-amber-950 hover:bg-amber-50"
                    >
                      <Link href={workspacePath(workspaceId, "/settings/plans")}>
                        Upgrade
                      </Link>
                    </Button>
                  ) : null}
                </div>
              ) : null}
              <div>
                <DialogFieldLabel htmlFor="invite-email">
                  Email address
                </DialogFieldLabel>
                <Input
                  id="invite-email"
                  type="email"
                  placeholder="colleague@example.com"
                  value={inviteEmail}
                  onChange={(e) => setInviteEmail(e.target.value)}
                  required
                  className={teamDialogInputClass}
                />
                <p className="mt-1.5 text-xs text-gray-500">
                  They&apos;ll receive an email with instructions to join.
                </p>
              </div>

              <div>
                <DialogFieldLabel htmlFor="invite-role">Role</DialogFieldLabel>
                <WorkspaceRoleSelect
                  id="invite-role"
                  value={inviteRole}
                  onValueChange={setInviteRole}
                  roles={workspaceRoles}
                  loading={rolesLoading}
                />
              </div>
            </div>

            <DialogFooter className={teamDialogFooterClass}>
              <Button
                type="button"
                variant="outline"
                className={teamDialogButtonClass}
                onClick={() => {
                  setIsInviteDialogOpen(false);
                  setInviteEmail("");
                  setInviteRole(defaultWorkspaceRole);
                }}
              >
                Cancel
              </Button>
              <Button
                type="submit"
                disabled={
                  isSubmitting || rolesLoading || !inviteRole || seatLimitReached
                }
                className={cn(teamDialogButtonClass, "gap-2")}
              >
                {isSubmitting ? (
                  <>
                    <ButtonLoader className="mr-1" />
                    Sending…
                  </>
                ) : (
                  <>
                    <Mail className="h-4 w-4" aria-hidden />
                    Send invitation
                  </>
                )}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* Delete Invitation Confirmation Dialog */}
      <Dialog open={isDeleteDialogOpen} onOpenChange={setIsDeleteDialogOpen}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Cancel Invitation</DialogTitle>
            <DialogDescription>
              Are you sure you want to cancel the invitation to{" "}
              <strong>
                {inviteToDelete?.user_email || inviteToDelete?.invited_email}
              </strong>
              ? They will no longer be able to join using this invitation link.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setIsDeleteDialogOpen(false);
                setInviteToDelete(null);
              }}
            >
              Keep Invitation
            </Button>
            <Button variant="destructive" onClick={handleDeleteInviteConfirm}>
              Cancel Invitation
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={createTeamOpen}
        onOpenChange={(open) => {
          setCreateTeamOpen(open);
          if (!open) {
            setCreateTeamPhase("details");
            setComposeTeam(null);
            setNewTeamName("");
            setNewTeamDesc("");
            setAddToTeamUserIds([]);
            setMemberSearch("");
          }
        }}
      >
        <DialogContent
          className={cn(
            teamDialogContentClass,
            createTeamPhase === "members"
              ? "max-h-[90vh] max-w-lg overflow-y-auto sm:max-w-lg"
              : "sm:max-w-md",
          )}
        >
          {createTeamPhase === "details" && (
            <>
              <DialogHeader className={teamDialogHeaderClass}>
                <DialogTitle className="text-base font-semibold text-gray-900">
                  Create sub-team
                </DialogTitle>
                <DialogDescription className="text-sm text-gray-500">
                  Name a group inside this workspace. You can add members on the
                  next step.
                </DialogDescription>
              </DialogHeader>
              <form onSubmit={handleCreateTeamSubmit}>
                <div className={teamDialogBodyClass}>
                  <div>
                    <DialogFieldLabel htmlFor="new-team-name">
                      Name
                    </DialogFieldLabel>
                    <Input
                      id="new-team-name"
                      value={newTeamName}
                      onChange={(e) => setNewTeamName(e.target.value)}
                      placeholder="e.g. Enterprise sales"
                      className={teamDialogInputClass}
                    />
                  </div>
                  <div>
                    <DialogFieldLabel htmlFor="new-team-desc" optional>
                      Description
                    </DialogFieldLabel>
                    <Textarea
                      id="new-team-desc"
                      value={newTeamDesc}
                      onChange={(e) => setNewTeamDesc(e.target.value)}
                      placeholder="Short description"
                      rows={3}
                      className={teamDialogTextareaClass}
                    />
                  </div>
                </div>
                <DialogFooter className={teamDialogFooterClass}>
                  <Button
                    type="button"
                    variant="outline"
                    className={teamDialogButtonClass}
                    onClick={() => setCreateTeamOpen(false)}
                  >
                    Cancel
                  </Button>
                  <Button
                    type="submit"
                    disabled={savingTeam}
                    className={teamDialogButtonClass}
                  >
                    {savingTeam ? (
                      <>
                        <ButtonLoader className="mr-1" />
                        Creating…
                      </>
                    ) : (
                      "Create sub-team"
                    )}
                  </Button>
                </DialogFooter>
              </form>
            </>
          )}

          {createTeamPhase === "members" && composeTeam && (
            <>
              <DialogHeader className={teamDialogHeaderClass}>
                <DialogTitle className="text-base font-semibold text-gray-900">
                  Add members
                </DialogTitle>
                <DialogDescription className="text-sm text-gray-500">
                  Choose who belongs in{" "}
                  <span className="font-medium text-gray-900">
                    {composeTeam.name}
                  </span>
                  . You can change this later from the table.
                </DialogDescription>
              </DialogHeader>
              <div className={cn(teamDialogBodyClass, "space-y-6")}>
                <div>
                  <DialogFieldLabel>Members</DialogFieldLabel>
                  <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-gray-200 p-2">
                    {activeTeamMembers(composeTeam).length === 0 ? (
                      <p className="text-sm text-muted-foreground">
                        No members yet.
                      </p>
                    ) : (
                      activeTeamMembers(composeTeam).map((tm) => (
                        <div
                          key={tm.id}
                          className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm"
                        >
                          <span>
                            {tm.user_name || tm.user_email || tm.user}
                          </span>
                          <div className="flex items-center gap-2">
                            <Badge variant="secondary">{tm.role}</Badge>
                            {canManageSubTeam(composeTeam) &&
                              (isAdmin ||
                                tm.role !== "lead" ||
                                String(tm.user) ===
                                  String(currentUserId)) && (
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="sm"
                                  className="h-8 text-destructive"
                                  disabled={removingTeamUserId === tm.user}
                                  onClick={() =>
                                    handleRemoveFromTeam(tm.user, composeTeam)
                                  }
                                >
                                  {removingTeamUserId === tm.user ? (
                                    <ButtonLoader />
                                  ) : (
                                    "Remove"
                                  )}
                                </Button>
                              )}
                          </div>
                        </div>
                      ))
                    )}
                  </div>
                </div>
                {canManageSubTeam(composeTeam) && (
                  <AddMembersSection
                    team={composeTeam}
                    eligible={workspaceUsersNotInTeam(composeTeam)}
                    filtered={filterBySearch(
                      workspaceUsersNotInTeam(composeTeam),
                    )}
                    memberUserId={memberUserId}
                    search={memberSearch}
                    setSearch={setMemberSearch}
                    selectedIds={addToTeamUserIds}
                    toggleId={toggleAddUserId}
                    setSelectedIds={setAddToTeamUserIds}
                    role={addToTeamRole}
                    setRole={setAddToTeamRole}
                    roleOptions={
                      isAdmin
                        ? TEAM_ROLE_OPTIONS
                        : TEAM_ROLE_OPTIONS.filter((r) => r.value !== "lead")
                    }
                    showLeadHint={!isAdmin && isTeamLead(composeTeam)}
                    busy={addingTeamMember}
                    onSubmit={() => handleAddToTeam(composeTeam)}
                  />
                )}
              </div>
              <DialogFooter className={teamDialogFooterClass}>
                <Button
                  type="button"
                  className={teamDialogButtonClass}
                  onClick={handleCreateFlowDone}
                >
                  Done
                </Button>
              </DialogFooter>
            </>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={editTeamOpen}
        onOpenChange={(open) => {
          setEditTeamOpen(open);
          if (!open) setTeamToEdit(null);
        }}
      >
        <DialogContent className={cn(teamDialogContentClass, "sm:max-w-md")}>
          <DialogHeader className={teamDialogHeaderClass}>
            <DialogTitle className="text-base font-semibold text-gray-900">
              Edit sub-team
            </DialogTitle>
            <DialogDescription className="text-sm text-gray-500">
              Update name and description.
            </DialogDescription>
          </DialogHeader>
          <div className={teamDialogBodyClass}>
            <div>
              <DialogFieldLabel htmlFor="edit-team-name">Name</DialogFieldLabel>
              <Input
                id="edit-team-name"
                value={editTeamName}
                onChange={(e) => setEditTeamName(e.target.value)}
                className={teamDialogInputClass}
              />
            </div>
            <div>
              <DialogFieldLabel htmlFor="edit-team-desc" optional>
                Description
              </DialogFieldLabel>
              <Textarea
                id="edit-team-desc"
                value={editTeamDesc}
                onChange={(e) => setEditTeamDesc(e.target.value)}
                placeholder="Short description"
                rows={3}
                className={teamDialogTextareaClass}
              />
            </div>
          </div>
          <DialogFooter className={teamDialogFooterClass}>
            <Button
              type="button"
              variant="outline"
              className={teamDialogButtonClass}
              onClick={() => setEditTeamOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              onClick={handleEditTeamSave}
              disabled={savingTeam || !editTeamName.trim()}
              className={teamDialogButtonClass}
            >
              {savingTeam ? (
                <>
                  <ButtonLoader className="mr-1" />
                  Saving…
                </>
              ) : (
                "Save changes"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Dialog
        open={manageTeamOpen && !!manageTeam}
        onOpenChange={(open) => {
          setManageTeamOpen(open);
          if (!open) {
            setManageTeam(null);
            setAddToTeamUserIds([]);
            setMemberSearch("");
          }
        }}
      >
        <DialogContent className="max-h-[90vh] max-w-lg overflow-y-auto rounded-2xl border-gray-200">
          <DialogHeader>
            <DialogTitle>Manage members — {manageTeam?.name}</DialogTitle>
            <DialogDescription>
              Add workspace members to this sub-team or remove them.
            </DialogDescription>
          </DialogHeader>
          {manageTeam && (
            <div className="space-y-6">
              <div className="space-y-2">
                <Label>Members</Label>
                <div className="max-h-48 space-y-2 overflow-y-auto rounded-lg border border-gray-100 p-2">
                  {activeTeamMembers(manageTeam).length === 0 ? (
                    <p className="text-sm text-muted-foreground">
                      No members yet.
                    </p>
                  ) : (
                    activeTeamMembers(manageTeam).map((tm) => (
                      <div
                        key={tm.id}
                        className="flex items-center justify-between gap-2 rounded-md px-2 py-1.5 text-sm"
                      >
                        <span>
                          {tm.user_name || tm.user_email || tm.user}
                        </span>
                        <div className="flex items-center gap-2">
                          <Badge variant="secondary">{tm.role}</Badge>
                          {canManageSubTeam(manageTeam) &&
                            (isAdmin ||
                              tm.role !== "lead" ||
                              String(tm.user) === String(currentUserId)) && (
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-8 text-destructive"
                                disabled={removingTeamUserId === tm.user}
                                onClick={() => handleRemoveFromTeam(tm.user)}
                              >
                                {removingTeamUserId === tm.user ? (
                                  <ButtonLoader />
                                ) : (
                                  "Remove"
                                )}
                              </Button>
                            )}
                        </div>
                      </div>
                    ))
                  )}
                </div>
              </div>
              {canManageSubTeam(manageTeam) && (
                <AddMembersSection
                  team={manageTeam}
                  eligible={workspaceUsersNotInTeam(manageTeam)}
                  filtered={filterBySearch(workspaceUsersNotInTeam(manageTeam))}
                  memberUserId={memberUserId}
                  search={memberSearch}
                  setSearch={setMemberSearch}
                  selectedIds={addToTeamUserIds}
                  toggleId={toggleAddUserId}
                  setSelectedIds={setAddToTeamUserIds}
                  role={addToTeamRole}
                  setRole={setAddToTeamRole}
                  roleOptions={
                    isAdmin
                      ? TEAM_ROLE_OPTIONS
                      : TEAM_ROLE_OPTIONS.filter((r) => r.value !== "lead")
                  }
                  showLeadHint={!isAdmin && isTeamLead(manageTeam)}
                  busy={addingTeamMember}
                  onSubmit={() => handleAddToTeam(manageTeam)}
                />
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      <Dialog
        open={deleteTeamDialogOpen}
        onOpenChange={setDeleteTeamDialogOpen}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Delete sub-team?</DialogTitle>
            <DialogDescription>
              This removes{" "}
              <strong>{teamToDelete?.name}</strong> and its member assignments.
              Workspace members are not removed from the workspace.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2">
            <Button
              variant="outline"
              onClick={() => {
                setDeleteTeamDialogOpen(false);
                setTeamToDelete(null);
              }}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleDeleteTeamConfirm}
              disabled={savingTeam}
            >
              {savingTeam ? "Deleting…" : "Delete"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Edit member (role + profile) */}
      <Dialog
        open={isEditMemberDialogOpen}
        onOpenChange={(open) => {
          setIsEditMemberDialogOpen(open);
          if (!open) resetEditMemberForm();
        }}
      >
        <DialogContent className="flex max-h-[90vh] w-[calc(100vw-2rem)] max-w-3xl flex-col gap-0 overflow-hidden p-0 rounded-2xl border-gray-200 sm:w-full">
          <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-6 pb-2 pt-6">
          <DialogHeader>
            <DialogTitle className="text-xl font-semibold text-gray-900">
              Edit member
            </DialogTitle>
            <DialogDescription className="text-gray-500">
              Update role, name, phone, and profile picture (same fields as
              Settings → Profile).
            </DialogDescription>
          </DialogHeader>
          {memberToEdit && (
            <div className="mt-4 space-y-5">
              <p className="text-xs font-medium uppercase tracking-wide ">
                Account email
              </p>
              <input
                className="text-sm rounded-xl border text-muted-foreground w-full p-4"
                value={memberToEdit.user_email}
                disabled
              />

              <div className="space-y-2">
                <Label className="flex items-center gap-2">
                  <ImageIcon className="h-4 w-4" />
                  Profile picture
                </Label>
                <LogoUpload
                  value={
                    editProfilePicturePreview ||
                    (editRemoveProfilePicture
                      ? ""
                      : memberToEdit.user_avatar_url || "")
                  }
                  onFileSelect={(file) => {
                    setEditProfilePictureFile(file);
                    setEditRemoveProfilePicture(false);
                  }}
                  onRemove={() => {
                    setEditProfilePictureFile(null);
                    setEditProfilePicturePreview("");
                    setEditRemoveProfilePicture(true);
                  }}
                  alt="Member profile"
                  emptyLabel="Upload photo"
                  hint="PNG, JPG, GIF, WebP (Max 2MB)"
                />
                <p className="text-xs text-gray-500">
                  PNG, JPG, GIF, WebP (Max 2MB). Stored like your own profile
                  picture in S3.
                </p>
              </div>

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <div className="space-y-2">
                  <Label htmlFor="edit-member-first-name">First name</Label>
                  <Input
                    id="edit-member-first-name"
                    value={editMemberFirstName}
                    onChange={(e) => setEditMemberFirstName(e.target.value)}
                    placeholder="First name"
                    className="h-11 rounded-xl border-gray-200"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="edit-member-last-name">Last name</Label>
                  <Input
                    id="edit-member-last-name"
                    value={editMemberLastName}
                    onChange={(e) => setEditMemberLastName(e.target.value)}
                    placeholder="Last name"
                    className="h-11 rounded-xl border-gray-200"
                  />
                </div>
              </div>

              <div className="space-y-2">
                <Label htmlFor="edit-member-phone">Phone number</Label>
                <Input
                  id="edit-member-phone"
                  type="tel"
                  value={editMemberPhone}
                  onChange={(e) => setEditMemberPhone(e.target.value)}
                  placeholder="+1234567890"
                  className="h-11 rounded-xl border-gray-200"
                />
                <p className="text-xs text-gray-500">
                  Format: +[country code][number] (e.g., +14155552671)
                </p>
              </div>

              <div className="space-y-2">
                <DialogFieldLabel htmlFor="edit-member-role">Role</DialogFieldLabel>
                <WorkspaceRoleSelect
                  id="edit-member-role"
                  value={editMemberRole}
                  onValueChange={setEditMemberRole}
                  roles={workspaceRoles}
                  loading={rolesLoading}
                  triggerClassName="h-11 rounded-xl border-gray-200 bg-white"
                />
              </div>
            </div>
          )}
          </div>
          <DialogFooter className="shrink-0 gap-2 border-t border-gray-200 bg-background px-6 py-4 sm:justify-end sm:gap-2">
            <Button
              type="button"
              variant="outline"
              className="h-11 rounded-xl border-gray-200"
              disabled={isSavingMemberRole}
              onClick={() => {
                setIsEditMemberDialogOpen(false);
                resetEditMemberForm();
              }}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={isSavingMemberRole || !memberToEdit}
              className="h-11 rounded-xl bg-primary font-semibold text-primary-foreground shadow-md shadow-primary/20 hover:bg-primary/90"
              onClick={handleEditMemberSave}
            >
              {isSavingMemberRole ? (
                <>
                  <ButtonLoader className="mr-2" />
                  Saving…
                </>
              ) : (
                "Save changes"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Remove Member Confirmation Dialog */}
      <Dialog
        open={isMemberDeleteDialogOpen}
        onOpenChange={setIsMemberDeleteDialogOpen}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Remove Team Member</DialogTitle>
            <DialogDescription>
              Are you sure you want to remove{" "}
              <strong>
                {memberToRemove?.user_name || memberToRemove?.user_email}
              </strong>{" "}
              from the workspace?
              <br />
              <br />
              This will:
              <ul className="list-disc pl-5 mt-2 space-y-1">
                <li>Revoke their access to this workspace</li>
                <li>Delete their business card for this workspace</li>
                <li>Unassign them from any active leads in this workspace</li>
              </ul>
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button
              variant="outline"
              onClick={() => {
                setIsMemberDeleteDialogOpen(false);
                setMemberToRemove(null);
              }}
              disabled={isSubmitting}
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={handleRemoveMemberConfirm}
              disabled={isSubmitting}
            >
              {isSubmitting ? "Removing..." : "Remove Member"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
