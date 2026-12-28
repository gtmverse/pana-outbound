// @ts-nocheck
import { useMemo, useState } from "react";
import useSWR, { mutate } from "swr";
import toast from "react-hot-toast";
import { Info, Loader2, Mail, Settings2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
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
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import { apiClient } from "@/lib/apiClient";
import { clearMailboxOAuthSession } from "@/lib/mailboxOAuth";
import { SETUP_CONNECTED_EVENT } from "@/components/outbound/setup-return-banner";
import {
  mailboxOAuthProviderId,
  reconnectOAuthMailbox,
  startMailboxOAuthConnect,
} from "@/lib/mailboxConnect";
import { cn } from "@/lib/utils";
import { IntegrationInfoDialog } from "@/components/integrations/IntegrationInfoDialog";
import { getIntegrationInfoContent } from "@/lib/integrations/info-content";

/** @deprecated Use multi-mailbox connect; kept for any external imports. */
export const MAILBOX_PHASE_ONE_LIMIT = 10;

const PROVIDERS = [
  {
    id: "gmail",
    name: "Gmail",
    kind: "oauth",
    description:
      "Send customer emails from your Google Workspace or Gmail inbox",
    logo: "https://cdn.simpleicons.org/gmail/EA4335",
  },
  {
    id: "outlook",
    name: "Outlook",
    kind: "oauth",
    description: "Send customer emails from Microsoft Outlook / Microsoft 365",
    logo: "/images/outlook-mail.svg",
  },
  {
    id: "zoho",
    name: "Zoho Mail",
    kind: "smtp",
    preset: "zoho",
    description: "Connect Zoho Mail with an app-specific password over SMTP",
    logo: "/images/zoho-mail.svg",
  },
  {
    id: "other-smtp",
    name: "Other SMTP",
    kind: "smtp",
    preset: "custom",
    description: "Connect any provider with host, port, and app password",
    logo: null,
  },
];

const EMPTY_SMTP = {
  preset: "custom",
  host: "",
  port: "587",
  encryption: "starttls",
  username: "",
  password: "",
  from_email: "",
  display_name: "",
  label: "",
  imap_enabled: true,
  imap_host: "",
  imap_port: "993",
  imap_encryption: "ssl",
  imap_username: "",
  imap_password: "",
};

function imapDefaultsForPreset(preset) {
  if (preset === "zoho") {
    return { imap_host: "imap.zoho.com", imap_port: "993", imap_encryption: "ssl" };
  }
  if (preset === "zoho_eu") {
    return { imap_host: "imap.zoho.eu", imap_port: "993", imap_encryption: "ssl" };
  }
  return { imap_host: "", imap_port: "993", imap_encryption: "ssl" };
}

function providerMatchesConnection(provider, connection) {
  if (!connection) return false;
  if (provider.kind === "oauth") {
    return connection.provider === provider.id;
  }
  if (provider.id === "zoho") {
    return (
      connection.provider === "smtp" &&
      (connection.config?.preset === "zoho" ||
        connection.config?.preset === "zoho_eu")
    );
  }
  return (
    connection.provider === "smtp" &&
    connection.config?.preset !== "zoho" &&
    connection.config?.preset !== "zoho_eu"
  );
}

function connectionProviderLabel(connection) {
  const provider = PROVIDERS.find((p) =>
    providerMatchesConnection(p, connection),
  );
  if (provider) return provider.name;
  return connection.provider || "Mailbox";
}

function ProviderLogo({ logo, className }) {
  if (logo) {
    return (
      <img
        src={logo}
        alt=""
        className={cn("rounded-md object-contain", className)}
      />
    );
  }
  return (
    <div
      className={cn(
        "flex items-center justify-center rounded-md border bg-gray-50",
        className,
      )}
      aria-hidden
    >
      <Mail className="h-5 w-5 text-gray-500" />
    </div>
  );
}

export function MailboxIntegrationsSection({
  workspaceId,
  canManage = true,
  className,
  compact = false,
}) {
  const swrKey = workspaceId ? `mailbox-connections-${workspaceId}` : null;
  const { data: connections = [], isLoading } = useSWR(swrKey, () =>
    apiClient.getMailboxConnections(workspaceId),
  );
  const [connecting, setConnecting] = useState(null);
  const [manageOpen, setManageOpen] = useState(false);
  const [smtpOpen, setSmtpOpen] = useState(false);
  const [smtpBusy, setSmtpBusy] = useState(false);
  const [smtpForm, setSmtpForm] = useState(EMPTY_SMTP);
  const [infoProviderKey, setInfoProviderKey] = useState(null);

  const activeConnections = useMemo(
    () =>
      (connections || []).filter(
        (c) =>
          c.status === "connected" ||
          c.status === "error" ||
          c.status === "expired",
      ),
    [connections],
  );

  const healthyConnections = useMemo(
    () => activeConnections.filter((c) => c.status === "connected"),
    [activeConnections],
  );

  const needsAttentionCount = activeConnections.length - healthyConnections.length;

  const refresh = () => mutate(swrKey);

  const handleConnectOAuth = async (providerId) => {
    if (!canManage) return;
    setConnecting(providerId);
    try {
      await startMailboxOAuthConnect(workspaceId, providerId);
    } catch (err) {
      clearMailboxOAuthSession();
      toast.error(err?.message || "Failed to start mailbox connection");
      setConnecting(null);
      refresh();
    }
  };

  const handleReconnect = async (mailbox) => {
    if (!canManage) return;
    const providerId = mailboxOAuthProviderId(mailbox);
    if (!providerId) {
      toast.error(
        "Update SMTP credentials using Connect for that provider, or disconnect and reconnect.",
      );
      return;
    }
    setConnecting(providerId);
    const started = await reconnectOAuthMailbox(workspaceId, mailbox);
    if (!started) {
      setConnecting(null);
    }
  };

  const openSmtpDialog = (preset) => {
    if (!canManage) return;
    const nextPreset = preset || "custom";
    setSmtpForm({
      ...EMPTY_SMTP,
      preset: nextPreset,
      host: nextPreset === "zoho" ? "smtp.zoho.com" : nextPreset === "zoho_eu" ? "smtp.zoho.eu" : "",
      port: "587",
      encryption: "starttls",
      imap_enabled: true,
      ...imapDefaultsForPreset(nextPreset),
    });
    setSmtpOpen(true);
  };

  const handleSmtpSubmit = async () => {
    if (!canManage) return;
    setSmtpBusy(true);
    try {
      const payload = {
        preset: smtpForm.preset,
        host: smtpForm.host,
        port: Number(smtpForm.port) || 587,
        encryption: smtpForm.encryption,
        username: smtpForm.username || smtpForm.from_email,
        password: smtpForm.password,
        from_email: smtpForm.from_email,
        display_name: smtpForm.display_name,
        label: smtpForm.label,
        imap_enabled: Boolean(smtpForm.imap_enabled),
        imap_host: smtpForm.imap_host,
        imap_port: Number(smtpForm.imap_port) || 993,
        imap_encryption: smtpForm.imap_encryption || "ssl",
        imap_username: smtpForm.imap_username || undefined,
        imap_password: smtpForm.imap_password || undefined,
      };
      await apiClient.createSmtpMailbox(workspaceId, payload);
      toast.success("SMTP mailbox connected");
      window.dispatchEvent(new Event(SETUP_CONNECTED_EVENT));
      setSmtpOpen(false);
      setSmtpForm(EMPTY_SMTP);
      refresh();
    } catch (err) {
      toast.error(err?.message || "Failed to connect SMTP mailbox");
      refresh();
    } finally {
      setSmtpBusy(false);
    }
  };

  const handleDisconnect = async (connectionId) => {
    try {
      await apiClient.disconnectMailbox(workspaceId, connectionId);
      toast.success("Mailbox disconnected");
      refresh();
    } catch (err) {
      toast.error(err?.message || "Failed to disconnect");
    }
  };

  const handleTest = async (connectionId) => {
    try {
      await apiClient.testMailboxConnection(workspaceId, connectionId);
      toast.success("Test email sent");
      refresh();
    } catch (err) {
      toast.error(err?.message || "Test send failed");
      refresh();
    }
  };

  const handleSetDefault = async (connectionId) => {
    try {
      await apiClient.setDefaultMailbox(workspaceId, connectionId);
      toast.success("Default mailbox updated");
      refresh();
    } catch (err) {
      toast.error(err?.message || "Failed to set default");
    }
  };

  if (isLoading) {
    return (
      <div className="flex items-center gap-2 text-sm text-muted-foreground py-4">
        <Loader2 className="h-4 w-4 animate-spin" />
        Loading mailboxes...
      </div>
    );
  }

  return (
    <div className={cn("space-y-4", className)}>
      {!compact && activeConnections.length > 0 ? (
        <div className="flex justify-end">
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="shrink-0 gap-1.5"
            onClick={() => setManageOpen(true)}
          >
            <Settings2 className="h-3.5 w-3.5" />
            Manage ({activeConnections.length})
          </Button>
        </div>
      ) : null}
      {compact && activeConnections.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-lg border border-gray-200 bg-gray-50/60 px-3 py-2">
          <p className="text-sm text-muted-foreground">
            <span className="font-medium text-gray-900">
              {healthyConnections.length}
            </span>{" "}
            ready
            {needsAttentionCount > 0 ? (
              <>
                {" "}
                ·{" "}
                <span className="font-medium text-amber-800">
                  {needsAttentionCount}
                </span>{" "}
                need{needsAttentionCount === 1 ? "s" : ""} reconnect
              </>
            ) : null}
          </p>
          <Button
            type="button"
            variant="outline"
            size="sm"
            className="gap-1.5"
            onClick={() => setManageOpen(true)}
          >
            <Settings2 className="h-3.5 w-3.5" />
            Manage
          </Button>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        {PROVIDERS.map((provider) => {
          const matching = activeConnections.filter((c) =>
            providerMatchesConnection(provider, c),
          );
          const matchingCount = matching.length;
          const healthyCount = matching.filter(
            (c) => c.status === "connected",
          ).length;
          const isConnecting = connecting === provider.id;

          return (
            <div
              key={provider.id}
              className={cn(
                "group flex flex-col gap-3 rounded-xl border bg-white p-5 transition-colors hover:border-gray-300",
                matchingCount > 0 ? "border-emerald-300" : "border-gray-200",
              )}
            >
              <div className="flex items-center justify-between gap-3">
                <div className="flex min-w-0 items-center gap-3">
                  <div className="flex h-10 w-10 shrink-0 items-center justify-center overflow-hidden rounded-lg border border-gray-100 bg-white">
                    <ProviderLogo
                      logo={provider.logo}
                      className="h-6 w-6"
                    />
                  </div>
                  <div className="flex min-w-0 flex-wrap items-center gap-2">
                    <h4 className="text-sm font-semibold text-gray-900">
                      {provider.name}
                    </h4>
                    {matchingCount > 0 && (
                      <button
                        type="button"
                        onClick={() => setManageOpen(true)}
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs font-medium hover:opacity-90",
                          healthyCount === matchingCount
                            ? "bg-emerald-50 text-emerald-700 hover:bg-emerald-100"
                            : "bg-amber-50 text-amber-800 hover:bg-amber-100",
                        )}
                      >
                        {healthyCount === matchingCount
                          ? `${matchingCount} connected`
                          : `${healthyCount}/${matchingCount} ready`}
                      </button>
                    )}
                  </div>
                </div>
                {getIntegrationInfoContent(provider.id) ? (
                  <button
                    type="button"
                    onClick={() => setInfoProviderKey(provider.id)}
                    aria-label={`${provider.name} info`}
                    className="flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-400 opacity-0 transition-all hover:bg-gray-50 hover:text-gray-700 focus-visible:opacity-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-300 group-hover:opacity-100"
                  >
                    <Info className="h-3.5 w-3.5" aria-hidden />
                  </button>
                ) : null}
              </div>
              <p className="text-sm leading-relaxed text-gray-600">
                {provider.description}
              </p>
              {canManage && (
                <div className="flex flex-wrap gap-2 border-t border-gray-100 pt-4">
                  <Button
                    type="button"
                    size="sm"
                    disabled={isConnecting}
                    onClick={() => {
                      if (provider.kind === "oauth") {
                        handleConnectOAuth(provider.id);
                      } else {
                        openSmtpDialog(provider.preset);
                      }
                    }}
                  >
                    {isConnecting ? (
                      <>
                        <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                        Connecting…
                      </>
                    ) : matchingCount > 0 ? (
                      "Connect another"
                    ) : (
                      "Connect"
                    )}
                  </Button>
                  {matchingCount > 0 && (
                    <Button
                      type="button"
                      size="sm"
                      variant="outline"
                      onClick={() => setManageOpen(true)}
                    >
                      Manage
                    </Button>
                  )}
                </div>
              )}
            </div>
          );
        })}
      </div>

      <IntegrationInfoDialog
        open={Boolean(infoProviderKey)}
        onOpenChange={(open) => {
          if (!open) setInfoProviderKey(null);
        }}
        providerKey={infoProviderKey}
      />

      <Sheet open={manageOpen} onOpenChange={setManageOpen}>
        <SheetContent className="flex w-full flex-col sm:max-w-lg">
          <SheetHeader>
            <SheetTitle>Connected mailboxes</SheetTitle>
            <SheetDescription>
              Test, set a default, or disconnect workspace mailboxes used for
              customer email.
            </SheetDescription>
          </SheetHeader>
          <div className="mt-6 flex-1 space-y-3 overflow-y-auto pb-6">
            {activeConnections.length === 0 ? (
              <p className="text-sm text-muted-foreground">
                No mailboxes connected yet.
              </p>
            ) : (
              activeConnections.map((mailbox) => {
                const needsReconnect =
                  mailbox.status === "error" || mailbox.status === "expired";
                const oauthProvider = mailboxOAuthProviderId(mailbox);
                const isReconnecting = connecting === oauthProvider;

                return (
                <div
                  key={mailbox.id}
                  className={cn(
                    "space-y-3 rounded-xl border p-4",
                    needsReconnect
                      ? "border-amber-200 bg-amber-50/40"
                      : "border-emerald-200 bg-emerald-50/40",
                  )}
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-gray-900">
                        {mailbox.display_name || mailbox.email_address}
                      </span>
                      <span
                        className={cn(
                          "rounded-full px-2 py-0.5 text-xs capitalize",
                          needsReconnect
                            ? "bg-amber-100 text-amber-900"
                            : "bg-emerald-100 text-emerald-800",
                        )}
                      >
                        {mailbox.status}
                      </span>
                      {mailbox.is_default && (
                        <span className="rounded-full bg-blue-50 px-2 py-0.5 text-xs text-blue-700">
                          Default
                        </span>
                      )}
                      {mailbox.warmup_status && mailbox.warmup_status !== "none" ? (
                        <span
                          className={cn(
                            "rounded-full px-2 py-0.5 text-xs",
                            mailbox.warmup_status === "ready"
                              ? "bg-emerald-50 text-emerald-700"
                              : "bg-amber-50 text-amber-800",
                          )}
                          title={mailbox.paused_reason || undefined}
                        >
                          {mailbox.warmup_status === "ready" ? "Warmed up" : "Warming up"}
                        </span>
                      ) : null}
                    </div>
                    <p className="mt-0.5 text-sm text-muted-foreground">
                      {mailbox.email_address} ·{" "}
                      {connectionProviderLabel(mailbox)}
                      {mailbox.config?.preset
                        ? ` (${mailbox.config.preset})`
                        : ""}
                      {mailbox.provider === "smtp" &&
                      mailbox.config?.imap_enabled
                        ? " · reply tracking"
                        : mailbox.provider === "smtp"
                          ? " · no reply tracking"
                          : ""}
                    </p>
                    {mailbox.last_error ? (
                      <p className="mt-2 text-xs text-red-600">
                        Last error: {mailbox.last_error}
                      </p>
                    ) : null}
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {needsReconnect && oauthProvider && canManage ? (
                      <Button
                        type="button"
                        size="sm"
                        disabled={isReconnecting}
                        onClick={() => handleReconnect(mailbox)}
                      >
                        {isReconnecting ? (
                          <>
                            <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                            Reconnecting…
                          </>
                        ) : (
                          "Reconnect"
                        )}
                      </Button>
                    ) : null}
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      onClick={() => handleTest(mailbox.id)}
                    >
                      Send test
                    </Button>
                    {canManage && (
                      <>
                        {!mailbox.is_default &&
                          mailbox.status === "connected" && (
                            <Button
                              type="button"
                              variant="outline"
                              size="sm"
                              onClick={() => handleSetDefault(mailbox.id)}
                            >
                              Set default
                            </Button>
                          )}
                        <Button
                          type="button"
                          variant="ghost"
                          size="sm"
                          className="text-destructive"
                          onClick={() => handleDisconnect(mailbox.id)}
                        >
                          Disconnect
                        </Button>
                      </>
                    )}
                  </div>
                </div>
              );
              })
            )}
          </div>
        </SheetContent>
      </Sheet>

      <Dialog open={smtpOpen} onOpenChange={setSmtpOpen}>
        <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Connect SMTP mailbox</DialogTitle>
            <DialogDescription>
              Use an app-specific password. Enable IMAP so sequence stop-on-reply
              can detect inbound replies. Passwords are stored encrypted and
              never shown again.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-2">
            <div className="space-y-1.5">
              <Label>Provider preset</Label>
              <Select
                value={smtpForm.preset}
                onValueChange={(value) =>
                  setSmtpForm((f) => ({
                    ...f,
                    preset: value,
                    host:
                      value === "zoho"
                        ? "smtp.zoho.com"
                        : value === "zoho_eu"
                          ? "smtp.zoho.eu"
                          : f.host,
                    ...imapDefaultsForPreset(value),
                  }))
                }
              >
                <SelectTrigger>
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="zoho">Zoho Mail</SelectItem>
                  <SelectItem value="zoho_eu">Zoho Mail (EU)</SelectItem>
                  <SelectItem value="custom">Other SMTP</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="smtp-host">SMTP host</Label>
              <Input
                id="smtp-host"
                value={smtpForm.host}
                onChange={(e) =>
                  setSmtpForm((f) => ({ ...f, host: e.target.value }))
                }
                placeholder="smtp.example.com"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label htmlFor="smtp-port">SMTP port</Label>
                <Input
                  id="smtp-port"
                  value={smtpForm.port}
                  onChange={(e) =>
                    setSmtpForm((f) => ({ ...f, port: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>SMTP encryption</Label>
                <Select
                  value={smtpForm.encryption}
                  onValueChange={(value) =>
                    setSmtpForm((f) => ({ ...f, encryption: value }))
                  }
                >
                  <SelectTrigger>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="starttls">STARTTLS</SelectItem>
                    <SelectItem value="ssl">SSL</SelectItem>
                    <SelectItem value="none">None</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="smtp-from">Sender email</Label>
              <Input
                id="smtp-from"
                type="email"
                value={smtpForm.from_email}
                onChange={(e) =>
                  setSmtpForm((f) => ({ ...f, from_email: e.target.value }))
                }
                placeholder="you@company.com"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="smtp-user">Username</Label>
              <Input
                id="smtp-user"
                value={smtpForm.username}
                onChange={(e) =>
                  setSmtpForm((f) => ({ ...f, username: e.target.value }))
                }
                placeholder="Defaults to sender email"
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="smtp-pass">App password</Label>
              <Input
                id="smtp-pass"
                type="password"
                autoComplete="new-password"
                value={smtpForm.password}
                onChange={(e) =>
                  setSmtpForm((f) => ({ ...f, password: e.target.value }))
                }
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="smtp-name">Display name</Label>
              <Input
                id="smtp-name"
                value={smtpForm.display_name}
                onChange={(e) =>
                  setSmtpForm((f) => ({ ...f, display_name: e.target.value }))
                }
              />
            </div>

            <div className="rounded-md border px-3 py-3 space-y-3">
              <div className="flex items-center justify-between gap-3">
                <div>
                  <Label htmlFor="smtp-imap-enabled">Reply tracking (IMAP)</Label>
                  <p className="text-xs text-muted-foreground mt-0.5">
                    Required for stop-on-reply with SMTP mailboxes
                  </p>
                </div>
                <Switch
                  id="smtp-imap-enabled"
                  checked={Boolean(smtpForm.imap_enabled)}
                  onCheckedChange={(checked) =>
                    setSmtpForm((f) => ({ ...f, imap_enabled: checked }))
                  }
                />
              </div>
              {smtpForm.imap_enabled ? (
                <>
                  <div className="space-y-1.5">
                    <Label htmlFor="imap-host">IMAP host</Label>
                    <Input
                      id="imap-host"
                      value={smtpForm.imap_host}
                      onChange={(e) =>
                        setSmtpForm((f) => ({ ...f, imap_host: e.target.value }))
                      }
                      placeholder="imap.example.com"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div className="space-y-1.5">
                      <Label htmlFor="imap-port">IMAP port</Label>
                      <Input
                        id="imap-port"
                        value={smtpForm.imap_port}
                        onChange={(e) =>
                          setSmtpForm((f) => ({
                            ...f,
                            imap_port: e.target.value,
                          }))
                        }
                      />
                    </div>
                    <div className="space-y-1.5">
                      <Label>IMAP encryption</Label>
                      <Select
                        value={smtpForm.imap_encryption}
                        onValueChange={(value) =>
                          setSmtpForm((f) => ({
                            ...f,
                            imap_encryption: value,
                          }))
                        }
                      >
                        <SelectTrigger>
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="ssl">SSL</SelectItem>
                          <SelectItem value="starttls">STARTTLS</SelectItem>
                          <SelectItem value="none">None</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="imap-user">IMAP username (optional)</Label>
                    <Input
                      id="imap-user"
                      value={smtpForm.imap_username}
                      onChange={(e) =>
                        setSmtpForm((f) => ({
                          ...f,
                          imap_username: e.target.value,
                        }))
                      }
                      placeholder="Defaults to SMTP username"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label htmlFor="imap-pass">IMAP password (optional)</Label>
                    <Input
                      id="imap-pass"
                      type="password"
                      autoComplete="new-password"
                      value={smtpForm.imap_password}
                      onChange={(e) =>
                        setSmtpForm((f) => ({
                          ...f,
                          imap_password: e.target.value,
                        }))
                      }
                      placeholder="Defaults to app password"
                    />
                  </div>
                </>
              ) : null}
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSmtpOpen(false)}
              disabled={smtpBusy}
            >
              Cancel
            </Button>
            <Button type="button" onClick={handleSmtpSubmit} disabled={smtpBusy}>
              {smtpBusy ? (
                <>
                  <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" />
                  Connecting…
                </>
              ) : (
                "Connect"
              )}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
