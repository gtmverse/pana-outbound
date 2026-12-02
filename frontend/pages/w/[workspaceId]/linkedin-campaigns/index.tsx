// @ts-nocheck
import { useState, useEffect, useRef } from "react";
import { useRouter } from "next/router";
import useSWR from "swr";
import {
  Linkedin,
  GitBranch,
  UserCircle2,
  Plus,
  ExternalLink,
  Trash2,
  Star,
  RefreshCw,
  AlertCircle,
  Shield,
  MapPin,
} from "lucide-react";
import MainLayout from "@/components/main-layout";
import { InlineLoader } from "@/components/ui/loader";
import { Button } from "@/components/ui/button";
import { apiClient } from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { useHeader } from "@/lib/HeaderContext";
import {
  SettingsEntityTableShell,
  SettingsEntityTableHead,
  SettingsEntityTableCell,
  SettingsEntityEmptyRow,
  SettingsEntityPagination,
  SettingsPrimaryButton,
  SettingsPillTabs,
  formatSettingsDateTime,
} from "@/components/settings/settings-entity-ui";
import { LinkedInStatusBadge } from "@/components/linkedin-campaigns/LinkedInStatusBadge";
import { TableBody, TableHeader, TableRow } from "@/components/ui/table";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { cn } from "@/lib/utils";
import toast from "react-hot-toast";



function StatusPill({ status }) {
  const colors = {
    connected: "bg-emerald-50 text-emerald-700 border-emerald-200",
    disconnected: "bg-gray-100 text-gray-600 border-gray-200",
    error: "bg-red-50 text-red-700 border-red-200",
    active: "bg-emerald-50 text-emerald-700 border-emerald-200",
    paused: "bg-amber-50 text-amber-700 border-amber-200",
    draft: "bg-gray-100 text-gray-600 border-gray-200",
    completed: "bg-blue-50 text-blue-700 border-blue-200",
  };
  return (
    <span
      className={cn(
        "inline-flex rounded-full border px-2 py-0.5 text-xs font-medium capitalize",
        colors[status] || colors.draft,
      )}
    >
      {status}
    </span>
  );
}

// Approval polling cadence for the hosted-auth "mobile notification" step.
const APPROVAL_POLL_INTERVAL_MS = 3000;

import { ConnectLinkedInModal } from "@/components/linkedin-campaigns/ConnectLinkedInModal";

function AccountCard({ connection, workspaceId, onMutateConnections, onOpenConnectModal }) {
  const [settingDefault, setSettingDefault] = useState(false);
  const [disconnecting, setDisconnecting] = useState(false);
  const [editingLimit, setEditingLimit] = useState(false);
  const [limitInputs, setLimitInputs] = useState({
    message_daily_limit: connection.message_daily_limit ?? 40,
    connection_request_daily_limit: connection.connection_request_daily_limit ?? 30,
    inmail_daily_limit: connection.inmail_daily_limit ?? 20,
  });
  const [savingLimit, setSavingLimit] = useState(false);
  const [refreshingProfile, setRefreshingProfile] = useState(false);

  const config = connection.config || {};
  const profilePicture = connection.profile_image_url || config.profile_picture_url;
  const fullName =
    connection.profile_name ||
    [config.first_name, config.last_name].filter(Boolean).join(" ") ||
    connection.linkedin_username ||
    connection.label ||
    "LinkedIn Account";
  const headline = connection.profile_headline || config.headline || "";
  const location = connection.profile_location || config.location || "";
  const email = connection.profile_email || config.email || "";
  const publicIdentifier = connection.public_identifier || config.public_identifier || "";
  const profileSyncError = connection.profile_sync_error || config.profile_sync_error || "";
  const profileUrl = connection.linkedin_profile_url;

  // Sends are counted per action type (message / invite / InMail) — the generic
  // `daily_send_count` only covers action types with no dedicated cap, so it stays at
  // zero no matter how many messages go out. Aggregate the three real buckets.
  const messageSent = connection.message_daily_send_count ?? 0;
  const inviteSent = connection.connection_request_daily_send_count ?? 0;
  const inmailSent = connection.inmail_daily_send_count ?? 0;
  const messageLimit = connection.message_daily_limit ?? 40;
  const inviteLimit = connection.connection_request_daily_limit ?? 30;
  const inmailLimit = connection.inmail_daily_limit ?? 20;

  const dailySendCount =
    connection.daily_actions_used ?? messageSent + inviteSent + inmailSent;
  const dailySendLimit =
    connection.daily_actions_limit ?? messageLimit + inviteLimit + inmailLimit;
  const capacity =
    connection.daily_actions_remaining ?? Math.max(0, dailySendLimit - dailySendCount);
  const sendPercentage = Math.min(100, Math.round((dailySendCount / Math.max(1, dailySendLimit)) * 100));

  const LIMIT_FIELDS = [
    { field: "message_daily_limit", label: "Messages", sent: messageSent, limit: messageLimit },
    {
      field: "connection_request_daily_limit",
      label: "Invites",
      sent: inviteSent,
      limit: inviteLimit,
    },
    { field: "inmail_daily_limit", label: "InMail", sent: inmailSent, limit: inmailLimit },
  ];

  const handleSetDefault = async () => {
    if (!workspaceId || settingDefault) return;
    setSettingDefault(true);
    try {
      await apiClient.post(`/v1/${workspaceId}/linkedin-connections/${connection.id}/set-default/`);
      toast.success(`${fullName} set as default sending account`);
      onMutateConnections?.();
    } catch (err) {
      toast.error(err?.message || "Failed to set default account");
    } finally {
      setSettingDefault(false);
    }
  };

  const handleDisconnect = async () => {
    if (!workspaceId || disconnecting) return;
    if (!confirm(`Are you sure you want to disconnect ${fullName}?`)) return;

    setDisconnecting(true);
    try {
      await apiClient.post(`/v1/${workspaceId}/linkedin-connections/${connection.id}/disconnect/`);
      toast.success("LinkedIn account disconnected");
      onMutateConnections?.();
    } catch (err) {
      toast.error(err?.message || "Failed to disconnect account");
    } finally {
      setDisconnecting(false);
    }
  };

  const handleRefreshProfile = async () => {
    if (!workspaceId || refreshingProfile) return;
    setRefreshingProfile(true);
    try {
      await apiClient.post(`/v1/${workspaceId}/linkedin-connections/${connection.id}/refresh-profile/`);
      toast.success("LinkedIn profile refreshed");
      onMutateConnections?.();
    } catch (err) {
      toast.error(err?.message || "Failed to refresh LinkedIn profile");
    } finally {
      setRefreshingProfile(false);
    }
  };

  const handleSaveLimit = async () => {
    const payload = Object.fromEntries(
      Object.entries(limitInputs).map(([field, value]) => [field, parseInt(value, 10)]),
    );
    if (Object.values(payload).some((v) => isNaN(v) || v < 1 || v > 100000)) {
      toast.error("Each daily limit must be a whole number between 1 and 100000");
      return;
    }
    setSavingLimit(true);
    try {
      await apiClient.patch(
        `/v1/${workspaceId}/linkedin-connections/${connection.id}/`,
        payload,
      );
      toast.success("Daily send limits updated successfully!");
      setEditingLimit(false);
      onMutateConnections?.();
    } catch (err) {
      toast.error(err?.message || "Failed to update daily limit");
    } finally {
      setSavingLimit(false);
    }
  };

  return (
    <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4 rounded-2xl border border-border/60 bg-card p-5 shadow-sm hover:shadow-md transition-all">
      <div className="flex items-start gap-4 min-w-0 flex-1">
        <div className="relative h-14 w-14 flex-shrink-0 overflow-hidden rounded-full bg-muted border border-border shadow-xs">
          {profilePicture ? (
            <img
              src={profilePicture}
              alt={fullName}
              className="h-full w-full object-cover"
            />
          ) : (
            <div className="flex h-full w-full items-center justify-center bg-orange-500/10 text-orange-500">
              <Linkedin className="h-7 w-7" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex items-center gap-2 flex-wrap">
            <p className="truncate font-semibold text-foreground text-[15px]">{fullName}</p>
            <StatusPill status={connection.status} />
            {connection.is_default && (
              <span className="inline-flex items-center gap-1 rounded-full bg-orange-50 border border-orange-200 px-2 py-0.5 text-[10px] uppercase tracking-wider font-bold text-orange-600 dark:bg-orange-500/10 dark:border-orange-500/20 dark:text-orange-400">
                <Star className="h-3 w-3 fill-orange-500 text-orange-500" /> Default
              </span>
            )}
          </div>

          {headline && (
            <p className="truncate text-xs font-medium text-foreground/80">{headline}</p>
          )}

          <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-xs text-muted-foreground">
            {location && (
              <span className="inline-flex items-center gap-1">
                <MapPin className="h-3 w-3" />
                {location}
              </span>
            )}
            {publicIdentifier && (
              <span className="truncate">in/{publicIdentifier}</span>
            )}
            {email && <span className="truncate">{email}</span>}
          </div>

          {profileSyncError && !headline && (
            <p className="text-[11px] text-amber-600">
              Profile details unavailable — try Refresh, or reconnect the account.
            </p>
          )}

          {/* Usage Meter */}
          <div className="pt-1.5 max-w-md space-y-1">
            <div className="flex items-center justify-between text-xs text-muted-foreground">
              <span>
                Sent today:{" "}
                <span className="font-bold text-foreground">
                  {dailySendCount} / {dailySendLimit}
                </span>
              </span>
              <div className="flex items-center gap-2">
                <span className="font-medium text-xs text-emerald-600">
                  {capacity} remaining
                </span>
                <button
                  onClick={() => {
                    setLimitInputs({
                      message_daily_limit: messageLimit,
                      connection_request_daily_limit: inviteLimit,
                      inmail_daily_limit: inmailLimit,
                    });
                    setEditingLimit((prev) => !prev);
                  }}
                  className="text-[11px] text-orange-600 hover:underline font-medium"
                  title="Edit this account's per-day send limits"
                >
                  {editingLimit ? "Close" : "Edit Limits"}
                </button>
              </div>
            </div>
            <div className="h-1.5 w-full rounded-full bg-muted overflow-hidden">
              <div
                className="h-full rounded-full bg-orange-500 transition-all duration-300"
                style={{ width: `${sendPercentage}%` }}
              />
            </div>

            {/* Per-action breakdown — these are the buckets sends are actually counted against */}
            {!editingLimit ? (
              <div className="flex flex-wrap items-center gap-x-3 gap-y-0.5 text-[11px] text-muted-foreground">
                {LIMIT_FIELDS.map(({ field, label, sent, limit }) => (
                  <span key={field}>
                    {label}{" "}
                    <span className="font-semibold text-foreground">
                      {sent}/{limit}
                    </span>
                  </span>
                ))}
              </div>
            ) : (
              <div className="space-y-1.5 pt-0.5">
                {LIMIT_FIELDS.map(({ field, label }) => (
                  <div key={field} className="flex items-center gap-2">
                    <span className="text-[11px] text-muted-foreground w-28 shrink-0">
                      {label}
                    </span>
                    <Input
                      type="number"
                      min={1}
                      max={100000}
                      value={limitInputs[field]}
                      onChange={(e) =>
                        setLimitInputs((prev) => ({ ...prev, [field]: e.target.value }))
                      }
                      className="h-6 w-20 text-xs px-1 py-0"
                    />
                    <span className="text-[11px] text-muted-foreground">/ day</span>
                  </div>
                ))}
                <div className="flex items-center gap-1 pt-0.5">
                  <Button
                    size="sm"
                    onClick={handleSaveLimit}
                    disabled={savingLimit}
                    className="h-6 text-[10px] px-2 bg-orange-500 hover:bg-orange-600 text-white"
                  >
                    {savingLimit ? "Saving..." : "Save"}
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => setEditingLimit(false)}
                    className="h-6 text-[10px] px-1 text-muted-foreground"
                  >
                    Cancel
                  </Button>
                </div>
              </div>
            )}
          </div>

          {connection.last_error && (
            <div className="mt-2 flex items-center gap-1.5 text-xs text-red-500 font-medium">
              <AlertCircle className="h-3.5 w-3.5 flex-shrink-0" />
              <span className="truncate">Error: {connection.last_error}</span>
            </div>
          )}
        </div>
      </div>

      {/* Action Buttons */}
      <div className="flex items-center gap-2 flex-shrink-0 w-full sm:w-auto justify-end pt-2 sm:pt-0 border-t sm:border-t-0 border-border">
        {profileUrl && (
          <a
            href={profileUrl}
            target="_blank"
            rel="noopener noreferrer"
            title="View LinkedIn profile"
          >
            <Button size="sm" variant="ghost" className="h-8 w-8 p-0 text-muted-foreground hover:text-foreground">
              <ExternalLink className="h-4 w-4" />
            </Button>
          </a>
        )}

        <Button
          size="sm"
          variant="ghost"
          onClick={handleRefreshProfile}
          disabled={refreshingProfile}
          className="h-8 w-8 p-0 text-muted-foreground hover:text-orange-500"
          title="Refresh LinkedIn profile details"
        >
          <RefreshCw className={`h-4 w-4 ${refreshingProfile ? "animate-spin" : ""}`} />
        </Button>

        {!connection.is_default && connection.status === "connected" && (
          <Button
            size="sm"
            variant="outline"
            onClick={handleSetDefault}
            disabled={settingDefault}
            className="h-8 text-xs gap-1.5 rounded-lg border-border hover:bg-orange-50 hover:text-orange-600 hover:border-orange-200"
            title="Make default outreach account"
          >
            <Star className="h-3.5 w-3.5" />
            Set Default
          </Button>
        )}

        {(connection.status !== "connected" || connection.last_error) && (
          <Button
            size="sm"
            variant="outline"
            onClick={onOpenConnectModal}
            className="h-8 text-xs gap-1.5 rounded-lg border-orange-200 text-orange-600 hover:bg-orange-50"
          >
            <RefreshCw className="h-3.5 w-3.5" />
            Reconnect
          </Button>
        )}

        <Button
          size="sm"
          variant="ghost"
          onClick={handleDisconnect}
          disabled={disconnecting}
          className="h-8 w-8 p-0 text-muted-foreground hover:text-red-600 hover:bg-red-50"
          title="Disconnect account"
        >
          <Trash2 className="h-4 w-4" />
        </Button>
      </div>
    </div>
  );
}

function GlobalLimitsCard({ workspaceId, connection, onMutateConnections }) {
  // The workspace record is the source of truth: it keeps the configured caps when
  // every account is disconnected, so reconnecting does not fall back to defaults.
  const { data: savedLimits, mutate: mutateLimits } = useSWR(
    workspaceId ? ["linkedin-global-limits", workspaceId] : null,
    () =>
      apiClient
        .get(`/v1/${workspaceId}/linkedin-connections/global-limits/`)
        .then((r) => r.data ?? r),
  );

  const [dmLimit, setDmLimit] = useState(connection?.message_daily_limit ?? 40);
  const [connectLimit, setConnectLimit] = useState(connection?.connection_request_daily_limit ?? 30);
  const [inmailLimit, setInmailLimit] = useState(connection?.inmail_daily_limit ?? 20);
  const [saving, setSaving] = useState(false);

  // Seed each input from the saved workspace limits, falling back to the account's
  // own cap so the card shows what the sequence engine is actually enforcing.
  useEffect(() => {
    if (!savedLimits && !connection) return;
    setDmLimit(savedLimits?.message_daily_limit ?? connection?.message_daily_limit ?? 40);
    setConnectLimit(
      savedLimits?.connection_request_daily_limit ?? connection?.connection_request_daily_limit ?? 30,
    );
    setInmailLimit(savedLimits?.inmail_daily_limit ?? connection?.inmail_daily_limit ?? 20);
  }, [
    savedLimits?.message_daily_limit,
    savedLimits?.connection_request_daily_limit,
    savedLimits?.inmail_daily_limit,
    connection?.message_daily_limit,
    connection?.connection_request_daily_limit,
    connection?.inmail_daily_limit,
  ]);

  const handleSaveGlobalLimits = async () => {
    if (!workspaceId) return;
    const payload = {
      message_daily_limit: parseInt(dmLimit, 10),
      connection_request_daily_limit: parseInt(connectLimit, 10),
      inmail_daily_limit: parseInt(inmailLimit, 10),
    };
    if (Object.values(payload).some((v) => isNaN(v) || v < 1 || v > 100000)) {
      toast.error("Each daily limit must be a whole number between 1 and 100000");
      return;
    }
    setSaving(true);
    try {
      await apiClient.post(
        `/v1/${workspaceId}/linkedin-connections/update-global-limits/`,
        payload,
      );
      toast.success("Global daily send limits saved & applied to all accounts!");
      await mutateLimits();
      onMutateConnections?.();
    } catch (err) {
      toast.error(err?.message || "Failed to update global limits");
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-2xl border border-border/60 bg-card p-6 shadow-sm space-y-5">
      <div className="flex items-center justify-between border-b border-border pb-4">
        <div>
          <h3 className="text-[15px] font-semibold text-foreground flex items-center gap-2">
            <Shield className="h-4 w-4 text-orange-500" />
            Global Outreach Daily Limits
          </h3>
          <p className="text-[13px] text-muted-foreground mt-1">
            Configure safety thresholds per calendar day. Every connected LinkedIn account will inherit these settings.
          </p>
        </div>
        <Button
          onClick={handleSaveGlobalLimits}
          disabled={saving}
          className="bg-orange-500 hover:bg-orange-600 text-white font-medium shadow-sm text-xs h-8 px-4 rounded-lg"
        >
          {saving ? "Saving..." : "Save Limits"}
        </Button>
      </div>

      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        {/* Direct Messages */}
        <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-semibold text-foreground">Direct Messages</Label>
            <span className="text-[11px] text-emerald-600 font-medium">Active</span>
          </div>
          <p className="text-[11px] text-muted-foreground">Messages to 1st-degree connections per day</p>
          <div className="flex items-center gap-2 pt-1">
            <Input
              type="number"
              min={1}
              max={100000}
              value={dmLimit}
              onChange={(e) => setDmLimit(e.target.value)}
              className="h-8 text-xs bg-background"
            />
            <span className="text-xs font-medium text-muted-foreground shrink-0">/ day</span>
          </div>
        </div>

        {/* Connection Requests */}
        <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-semibold text-foreground">Connection Requests</Label>
            <span className="text-[11px] text-emerald-600 font-medium">Active</span>
          </div>
          <p className="text-[11px] text-muted-foreground">Outbound connection invitations per day</p>
          <div className="flex items-center gap-2 pt-1">
            <Input
              type="number"
              min={1}
              max={100000}
              value={connectLimit}
              onChange={(e) => setConnectLimit(e.target.value)}
              className="h-8 text-xs bg-background"
            />
            <span className="text-xs font-medium text-muted-foreground shrink-0">/ day</span>
          </div>
        </div>

        {/* InMail Messages */}
        <div className="space-y-1.5 rounded-lg border border-border bg-muted/30 p-3.5">
          <div className="flex items-center justify-between">
            <Label className="text-xs font-semibold text-foreground">InMail Messages</Label>
            <span className="text-[11px] text-emerald-600 font-medium">Active</span>
          </div>
          <p className="text-[11px] text-muted-foreground">InMail outreach to 2nd & 3rd degree connections</p>
          <div className="flex items-center gap-2 pt-1">
            <Input
              type="number"
              min={1}
              max={100000}
              value={inmailLimit}
              onChange={(e) => setInmailLimit(e.target.value)}
              className="h-8 text-xs bg-background"
            />
            <span className="text-xs font-medium text-muted-foreground shrink-0">/ day</span>
          </div>
        </div>
      </div>
    </div>
  );
}

function AutomationHubContent() {
  const router = useRouter();
  const { setTitle, setSubtitle, setActions, clearHeader } = useHeader();
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());

  const rawWs = router.query.workspaceId;
  const pathWorkspaceId =
    typeof rawWs === "string"
      ? rawWs
      : Array.isArray(rawWs)
        ? rawWs[0]
        : undefined;
  const workspaceId = pathWorkspaceId || userData?.active_workspace?.id;

  const [connectModalOpen, setConnectModalOpen] = useState(false);

  const { data: connectionsData, isLoading: loadingConnections, mutate: mutateConnections } = useSWR(
    workspaceId ? ["linkedin-connections", workspaceId] : null,
    () =>
      apiClient
        .get(`/v1/${workspaceId}/linkedin-connections/`)
        .then((r) => r.results ?? r.data ?? r ?? []),
  );

  const connections = Array.isArray(connectionsData) ? connectionsData : [];

  useEffect(() => {
    setTitle("Account Center");
    setSubtitle(
      <span className="text-sm font-medium uppercase tracking-wider text-gray-500">
        LinkedIn
      </span>,
    );

    setActions(null);

    return () => clearHeader();
  }, [workspaceId, setTitle, setSubtitle, setActions, clearHeader, router]);

  if (!workspaceId) {
    return <InlineLoader />;
  }

  return (
    <div className="space-y-6 p-6 max-w-5xl mx-auto">
      <ConnectLinkedInModal
        open={connectModalOpen}
        onOpenChange={setConnectModalOpen}
        workspaceId={workspaceId}
        onSuccess={mutateConnections}
      />

        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-4 bg-card border border-border/60 rounded-2xl p-5 shadow-sm">
            <div>
              <h2 className="text-[15px] font-semibold text-foreground flex items-center gap-2">
                <Linkedin className="h-4 w-4 text-orange-500" />
                LinkedIn Accounts ({connections.length})
              </h2>
              <p className="text-[13px] text-muted-foreground mt-1">
                Connect and manage multiple LinkedIn accounts for event outreach and campaign automation.
              </p>
            </div>
            <Button
              onClick={() => setConnectModalOpen(true)}
              className="bg-orange-500 hover:bg-orange-600 text-white font-medium shadow-sm gap-1.5 rounded-xl text-xs h-9 px-4"
            >
              <Plus className="h-4 w-4" />
              Add Account
            </Button>
          </div>

          {loadingConnections ? (
            <InlineLoader />
          ) : connections.length === 0 ? (
            <div className="flex flex-col items-center justify-center gap-4 rounded-xl border border-dashed border-border py-16 text-center bg-card shadow-sm">
              <div className="flex h-14 w-14 items-center justify-center rounded-full bg-orange-500/10 text-orange-500">
                <Linkedin className="h-7 w-7" />
              </div>
              <div className="max-w-md space-y-1">
                <p className="font-bold text-foreground text-base">No LinkedIn accounts connected</p>
                <p className="text-xs text-muted-foreground">
                  Connect your LinkedIn profile to launch outreach campaigns, automate connection requests, and send direct messages.
                </p>
              </div>
              <Button
                onClick={() => setConnectModalOpen(true)}
                className="bg-orange-500 hover:bg-orange-600 text-white font-medium shadow-sm gap-2 rounded-xl text-xs h-9 px-4 mt-2"
              >
                <Plus className="h-4 w-4" />
                Add LinkedIn Account
              </Button>
            </div>
          ) : (
            <div className="space-y-4">
              <div className="space-y-3">
                {connections.map((conn) => (
                  <AccountCard
                    key={conn.id}
                    connection={conn}
                    workspaceId={workspaceId}
                    onMutateConnections={mutateConnections}
                    onOpenConnectModal={() => setConnectModalOpen(true)}
                  />
                ))}
              </div>

              {/* Global Outreach Limits Section */}
              <GlobalLimitsCard
                workspaceId={workspaceId}
                connection={connections[0]}
                onMutateConnections={mutateConnections}
              />
            </div>
          )}
        </div>
    </div>
  );
}

export default function AutomationHubPage() {
  return (
    <MainLayout>
      <AutomationHubContent />
    </MainLayout>
  );
}

AutomationHubPage.getLayout = function getLayout(page) {
  return page;
};
