import { useState, useEffect, useMemo } from "react";
import * as Dialog from "@radix-ui/react-dialog";
import { X, Loader2, Users, Building2, Globe } from "lucide-react";
import useSWR from "swr";
import toast from "react-hot-toast";
import apiClient from "@/lib/apiClient";
import type { BusinessCardConfiguration } from "./types";
import type { WorkspaceMember } from "./types";

type Scope = "users" | "team" | "workspace";

type TeamRow = {
  team_id: string;
  name: string;
};

export default function AssignTemplateModal({
  isOpen,
  onClose,
  workspaceId,
  templates,
  onSuccess,
}: {
  isOpen: boolean;
  onClose: () => void;
  workspaceId: string;
  templates: BusinessCardConfiguration[];
  onSuccess: () => void;
}) {
  const [templateId, setTemplateId] = useState<string>("");
  const [scope, setScope] = useState<Scope>("users");
  const [selectedUserIds, setSelectedUserIds] = useState<Set<string>>(
    new Set(),
  );
  const [teamId, setTeamId] = useState<string>("");
  const [createMissing, setCreateMissing] = useState(true);
  const [submitting, setSubmitting] = useState(false);

  const { data: membersRaw } = useSWR(
    isOpen && workspaceId ? `assign-bc-members-${workspaceId}` : null,
    () => apiClient.getWorkspaceMembers(workspaceId),
  );

  const { data: teamsRaw } = useSWR(
    isOpen && workspaceId ? `assign-bc-teams-${workspaceId}` : null,
    () => apiClient.listTeams(workspaceId),
  );

  const members = useMemo(() => {
    const raw = membersRaw as WorkspaceMember[] | { results?: WorkspaceMember[] } | undefined;
    if (!raw) return [];
    const list = Array.isArray(raw) ? raw : raw.results || [];
    return list.filter((m) => m.user);
  }, [membersRaw]);

  const teams = useMemo(() => {
    const raw = teamsRaw as TeamRow[] | { results?: TeamRow[] } | undefined;
    if (!raw) return [];
    return Array.isArray(raw) ? raw : raw.results || [];
  }, [teamsRaw]);

  useEffect(() => {
    if (isOpen && templates.length > 0 && !templateId) {
      const def = templates.find((t) => t.is_active) || templates[0];
      setTemplateId(def.id);
    }
  }, [isOpen, templates, templateId]);

  useEffect(() => {
    if (!isOpen) {
      setScope("users");
      setSelectedUserIds(new Set());
      setTeamId("");
      setCreateMissing(true);
    }
  }, [isOpen]);

  const toggleUser = (userId: string) => {
    setSelectedUserIds((prev) => {
      const next = new Set(prev);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  };

  const handleSubmit = async () => {
    if (!templateId) {
      toast.error("Choose a template.");
      return;
    }
    const body: Record<string, unknown> = {
      template_id: templateId,
      scope,
      create_missing: createMissing,
    };
    if (scope === "users") {
      const ids = Array.from(selectedUserIds);
      if (ids.length === 0) {
        toast.error("Select at least one member.");
        return;
      }
      body.user_ids = ids;
    }
    if (scope === "team") {
      if (!teamId) {
        toast.error("Select a team.");
        return;
      }
      body.team_id = teamId;
    }

    setSubmitting(true);
    try {
      const res = (await apiClient.applyWorkspaceBusinessCardTemplate(
        workspaceId,
        body,
      )) as {
        updated?: number;
        created?: number;
        skipped?: number;
        detail?: string;
        errors?: unknown[];
      };
      if (res.detail && typeof res.detail === "string") {
        toast.error(res.detail);
        return;
      }
      const u = res.updated ?? 0;
      const c = res.created ?? 0;
      const s = res.skipped ?? 0;
      toast.success(
        `Applied template: ${c} created, ${u} updated${s ? `, ${s} skipped` : ""}.`,
      );
      onSuccess();
      onClose();
    } catch (e: unknown) {
      const err = e as { message?: string; detail?: string };
      toast.error(err?.message || err?.detail || "Could not assign template.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog.Root open={isOpen} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40 data-[state=open]:animate-in fade-in" />
        <Dialog.Content
          className="fixed left-1/2 top-1/2 z-50 w-[min(100vw-1.5rem,28rem)] max-h-[min(90vh,36rem)] -translate-x-1/2 -translate-y-1/2 rounded-2xl border border-gray-200 bg-white p-5 shadow-xl flex flex-col gap-4 overflow-hidden"
          aria-describedby={undefined}
        >
          <div className="flex items-start justify-between gap-2">
            <div>
              <Dialog.Title className="text-lg font-bold text-gray-900">
                Assign template
              </Dialog.Title>
              <p className="text-xs text-gray-500 mt-1">
                Apply a workspace template to selected people, a team, or
                everyone. New cards are created when needed if you allow it.
              </p>
            </div>
            <Dialog.Close
              className="rounded-lg p-1.5 text-gray-500 hover:bg-gray-100"
              aria-label="Close"
            >
              <X className="h-5 w-5" />
            </Dialog.Close>
          </div>

          <div className="flex flex-col gap-2 min-h-0 flex-1 overflow-y-auto">
            <label className="text-xs font-semibold text-gray-700">Template</label>
            <select
              value={templateId}
              onChange={(e) => setTemplateId(e.target.value)}
              className="rounded-lg border border-gray-200 px-3 py-2 text-sm"
            >
              {templates.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.name}
                  {t.is_active ? " (default)" : ""}
                </option>
              ))}
            </select>

            <span className="text-xs font-semibold text-gray-700 mt-2">Who</span>
            <div className="flex flex-col gap-2">
              <label className="flex items-center gap-2 rounded-lg border border-gray-100 px-3 py-2 cursor-pointer hover:bg-gray-50">
                <input
                  type="radio"
                  name="scope"
                  checked={scope === "users"}
                  onChange={() => setScope("users")}
                />
                <Users className="h-4 w-4 text-gray-600" />
                <span className="text-sm">Selected members</span>
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-gray-100 px-3 py-2 cursor-pointer hover:bg-gray-50">
                <input
                  type="radio"
                  name="scope"
                  checked={scope === "team"}
                  onChange={() => setScope("team")}
                />
                <Building2 className="h-4 w-4 text-gray-600" />
                <span className="text-sm">Whole team</span>
              </label>
              <label className="flex items-center gap-2 rounded-lg border border-gray-100 px-3 py-2 cursor-pointer hover:bg-gray-50">
                <input
                  type="radio"
                  name="scope"
                  checked={scope === "workspace"}
                  onChange={() => setScope("workspace")}
                />
                <Globe className="h-4 w-4 text-gray-600" />
                <span className="text-sm">Everyone in workspace</span>
              </label>
            </div>

            {scope === "users" && (
              <div className="border border-gray-100 rounded-lg max-h-40 overflow-y-auto p-2 space-y-1">
                {members.length === 0 ? (
                  <p className="text-xs text-gray-500">Loading members…</p>
                ) : (
                  members.map((m) => (
                    <label
                      key={m.id}
                      className="flex items-center gap-2 px-2 py-1 rounded hover:bg-gray-50 cursor-pointer text-sm"
                    >
                      <input
                        type="checkbox"
                        checked={selectedUserIds.has(m.user)}
                        onChange={() => toggleUser(m.user)}
                      />
                      <span className="truncate">
                        {m.user_name || m.user_email}
                      </span>
                    </label>
                  ))
                )}
              </div>
            )}

            {scope === "team" && (
              <select
                value={teamId}
                onChange={(e) => setTeamId(e.target.value)}
                className="rounded-lg border border-gray-200 px-3 py-2 text-sm"
              >
                <option value="">Select a team…</option>
                {teams.map((t) => (
                  <option key={t.team_id} value={t.team_id}>
                    {t.name}
                  </option>
                ))}
              </select>
            )}

            {scope === "workspace" && (
              <p className="text-xs text-amber-800 bg-amber-50 rounded-lg px-3 py-2">
                This updates every workspace member who has an account. Confirm
                before submitting.
              </p>
            )}

            <label className="flex items-center gap-2 text-sm cursor-pointer mt-1">
              <input
                type="checkbox"
                checked={createMissing}
                onChange={(e) => setCreateMissing(e.target.checked)}
              />
              Create cards for members who don&apos;t have one yet
            </label>
          </div>

          <div className="flex justify-end gap-2 pt-2 border-t border-gray-100">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => void handleSubmit()}
              disabled={submitting}
              className="inline-flex items-center gap-2 rounded-lg bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground hover:bg-primary/90 disabled:opacity-60"
            >
              {submitting ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : null}
              Apply
            </button>
          </div>
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
