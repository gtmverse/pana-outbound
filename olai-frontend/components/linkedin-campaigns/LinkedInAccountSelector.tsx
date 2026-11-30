// @ts-nocheck
import { useMemo, useEffect } from "react";
import useSWR from "swr";
import {
  Linkedin,
  CheckCircle2,
  AlertTriangle,
  XCircle,
  ShieldCheck,
  User,
  Zap,
  Users,
  CheckSquare,
  Square,
} from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { cn } from "@/lib/utils";

import { LinkedInAccountCapacity } from "@/components/linkedin-campaigns/LinkedInAccountCapacity";

export function LinkedInAccountSelector({
  workspaceId,
  selectedConnectionIds,
  onSelectConnections,
  compact = false,
}) {
  const { data: connectionsData, isLoading } = useSWR(
    workspaceId ? ["workspace-linkedin-connections", workspaceId] : null,
    () =>
      apiClient
        .get(`/v1/${workspaceId}/linkedin-connections/`)
        .then((r) => r.results ?? r.data ?? r ?? [])
  );

  const connections = Array.isArray(connectionsData) ? connectionsData : [];

  // Normalize effective selected IDs
  const effectiveSelectedIds = useMemo(() => {
    if (Array.isArray(selectedConnectionIds) && selectedConnectionIds.length > 0) {
      return selectedConnectionIds.map((id) => String(id));
    }
    return [];
  }, [selectedConnectionIds]);

  // Auto-select accounts if none explicitly selected yet
  useEffect(() => {
    if (connections.length > 0 && effectiveSelectedIds.length === 0) {
      const activeConns = connections.filter((c) => c.status === "connected" || c.is_default);
      const initialIds = activeConns.length > 0 ? activeConns.map((c) => c.id) : [connections[0].id];
      if (onSelectConnections) {
        onSelectConnections(initialIds);
      }
    }
  }, [connections, effectiveSelectedIds.length, onSelectConnections]);

  const allConnectedSelected = useMemo(() => {
    const connectedAccounts = connections.filter((c) => c.status === "connected");
    if (connectedAccounts.length === 0) return false;
    return connectedAccounts.every((c) => effectiveSelectedIds.includes(String(c.id)));
  }, [connections, effectiveSelectedIds]);

  const handleToggleAccount = (accountId) => {
    const strId = String(accountId);
    let nextIds = [];

    if (effectiveSelectedIds.includes(strId)) {
      // Don't allow unselecting if it's the only one selected
      if (effectiveSelectedIds.length === 1) {
        return;
      }
      nextIds = effectiveSelectedIds.filter((id) => id !== strId);
    } else {
      nextIds = [...effectiveSelectedIds, strId];
    }

    if (onSelectConnections) {
      onSelectConnections(nextIds);
    }
  };

  const handleToggleSelectAll = () => {
    const connectedAccounts = connections.filter((c) => c.status === "connected");
    const targetAccounts = connectedAccounts.length > 0 ? connectedAccounts : connections;

    if (allConnectedSelected) {
      // Keep only the first account selected
      const firstId = targetAccounts[0]?.id;
      if (firstId) {
        if (onSelectConnections) onSelectConnections([firstId]);
      }
    } else {
      // Select all connected accounts
      const allIds = targetAccounts.map((c) => c.id);
      if (onSelectConnections) onSelectConnections(allIds);
    }
  };

  if (isLoading) {
    return (
      <div className="rounded-2xl border border-slate-200 bg-slate-50/50 p-4 animate-pulse dark:border-slate-800 dark:bg-slate-900/40">
        <div className="h-4 w-36 rounded bg-slate-200 dark:bg-slate-800 mb-3" />
        <div className="h-16 w-full rounded-xl bg-slate-200 dark:bg-slate-800" />
      </div>
    );
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <label className="text-xs font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
          <Linkedin className="h-4 w-4 text-[#0A66C2]" /> Executing LinkedIn Accounts ({effectiveSelectedIds.length} Selected)
        </label>
        
        {connections.length > 1 && (
          <button
            type="button"
            onClick={handleToggleSelectAll}
            className="inline-flex items-center gap-1 text-[11px] font-semibold text-orange-600 dark:text-orange-400 hover:text-orange-700 hover:underline cursor-pointer"
          >
            {allConnectedSelected ? (
              <>
                <CheckSquare className="h-3.5 w-3.5 text-orange-500" /> Deselect Extra
              </>
            ) : (
              <>
                <Square className="h-3.5 w-3.5 text-slate-400" /> Select All Accounts
              </>
            )}
          </button>
        )}
      </div>

      {effectiveSelectedIds.length > 1 && (
        <div className="flex items-center gap-2 rounded-xl bg-blue-50/70 dark:bg-blue-950/40 border border-blue-200 dark:border-blue-900/60 px-3 py-2 text-xs font-medium text-blue-800 dark:text-blue-300">
          <Users className="h-4 w-4 shrink-0 text-[#0A66C2]" />
          <span>
            <strong>Multi-Account Distribution Enabled:</strong> Campaign leads will be distributed balanced across all <strong>{effectiveSelectedIds.length}</strong> selected LinkedIn accounts.
          </span>
        </div>
      )}

      {connections.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-rose-200 bg-rose-50/40 p-4 text-center dark:border-rose-900/60 dark:bg-rose-950/20">
          <XCircle className="mx-auto h-6 w-6 text-rose-500 mb-1.5" />
          <p className="text-xs font-bold text-rose-700 dark:text-rose-400">
            No connected LinkedIn account in workspace
          </p>
          <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
            Connect a LinkedIn account via Unipile in Workspace Settings to run campaigns.
          </p>
        </div>
      ) : (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {connections.map((account) => {
            const isSelected = effectiveSelectedIds.includes(String(account.id));
            const profileName =
              account.profile_name ||
              account.label ||
              account.linkedin_username ||
              account.unipile_account_id ||
              "LinkedIn Account";
            const avatarUrl =
              account.profile_image_url ||
              account.config?.profile_picture_url ||
              account.config?.avatar_url;

            return (
              <button
                key={account.id}
                type="button"
                onClick={() => handleToggleAccount(account.id)}
                className={cn(
                  "flex items-start gap-3 rounded-2xl border p-3.5 text-left transition-all cursor-pointer relative group",
                  isSelected
                    ? "border-orange-500 bg-orange-50/40 dark:bg-orange-950/20 shadow-xs ring-1 ring-orange-500/50"
                    : "border-slate-200 bg-white hover:border-slate-300 dark:border-slate-800 dark:bg-card opacity-70 hover:opacity-100"
                )}
              >
                {/* Selection checkbox badge */}
                <div className="absolute top-3 right-3">
                  <div
                    className={cn(
                      "h-5 w-5 rounded-md flex items-center justify-center transition-colors border",
                      isSelected
                        ? "bg-orange-500 border-orange-500 text-white"
                        : "border-slate-300 bg-white dark:border-slate-700 dark:bg-slate-800"
                    )}
                  >
                    {isSelected && <CheckCircle2 className="h-3.5 w-3.5 text-white" />}
                  </div>
                </div>

                {/* Profile Image Avatar */}
                <div className="relative shrink-0 mt-0.5">
                  {avatarUrl ? (
                    <img
                      src={avatarUrl}
                      alt={profileName}
                      className="h-10 w-10 rounded-full object-cover border border-slate-200 dark:border-slate-800 shadow-2xs"
                    />
                  ) : (
                    <div className="flex h-10 w-10 items-center justify-center rounded-full bg-blue-50 dark:bg-blue-950 border border-blue-200 dark:border-blue-800 text-[#0A66C2] font-extrabold text-sm">
                      <User className="h-5 w-5" />
                    </div>
                  )}
                  <div className="absolute -bottom-0.5 -right-0.5 rounded-full bg-white p-0.5 shadow-2xs dark:bg-slate-900">
                    <Linkedin className="h-3 w-3 text-[#0A66C2] fill-current" />
                  </div>
                </div>

                <div className="min-w-0 flex-1 space-y-1 pr-6">
                  <h4 className="text-xs font-bold text-foreground truncate">{profileName}</h4>

                  <p className="text-[10px] text-muted-foreground font-mono truncate">
                    ID: {account.unipile_account_id || account.linkedin_provider_id || "Unset"}
                  </p>

                  <div className="flex flex-wrap items-center gap-1.5 pt-1">
                    {/* Status badge */}
                    <span
                      className={cn(
                        "inline-flex items-center gap-1 rounded-md px-1.5 py-0.5 text-[9px] font-extrabold uppercase",
                        account.status === "connected"
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-950/60 dark:text-emerald-400 border border-emerald-200 dark:border-emerald-900"
                          : "bg-rose-50 text-rose-700 dark:bg-rose-950/60 dark:text-rose-400 border border-rose-200 dark:border-rose-900"
                      )}
                    >
                      <span
                        className={cn(
                          "h-1.5 w-1.5 rounded-full",
                          account.status === "connected" ? "bg-emerald-500" : "bg-rose-500"
                        )}
                      />
                      {account.status || "disconnected"}
                    </span>

                    {/* Daily Capacity */}
                    <div className="w-full mt-2">
                      <LinkedInAccountCapacity 
                        dailyActionsUsed={account.daily_actions_used ?? account.daily_send_count}
                        dailyActionsLimit={account.daily_actions_limit ?? account.daily_send_limit}
                        dailyActionsRemaining={account.daily_actions_remaining ?? account.available_sending_capacity}
                        actionCapacity={account.action_capacity}
                      />
                    </div>
                  </div>
                </div>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
