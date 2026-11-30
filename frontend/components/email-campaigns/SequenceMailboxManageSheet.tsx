// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import { mutate as globalMutate } from "swr";
import toast from "react-hot-toast";
import {
  Info,
  Loader2,
  Mail,
  MoreVertical,
  Plus,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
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
} from "@/components/ui/dropdown-menu";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import { apiClient } from "@/lib/apiClient";
import { MAILBOX_DAILY_SEND_LIMIT_DEFAULT } from "@/lib/mailboxDailyLimit";
import { clearMailboxOAuthSession } from "@/lib/mailboxOAuth";
import {
  mailboxOAuthProviderId,
  reconnectOAuthMailbox,
  startMailboxOAuthConnect,
} from "@/lib/mailboxConnect";
import { cn } from "@/lib/utils";

const PROVIDERS = [
  {
    id: "gmail",
    name: "Gmail",
    kind: "oauth",
    logo: "https://cdn.simpleicons.org/gmail/EA4335",
  },
  {
    id: "outlook",
    name: "Outlook",
    kind: "oauth",
    logo: "/images/outlook-mail.svg",
  },
  {
    id: "zoho",
    name: "Zoho Mail",
    kind: "smtp",
    preset: "zoho",
    logo: "/images/zoho-mail.svg",
  },
  {
    id: "other-smtp",
    name: "Other SMTP",
    kind: "smtp",
    preset: "custom",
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

function providerMeta(mailbox) {
  if (!mailbox) return { name: "Mailbox", logo: null };
  if (mailbox.provider === "gmail") {
    return { name: "Gmail", logo: PROVIDERS[0].logo };
  }
  if (mailbox.provider === "outlook") {
    return { name: "Outlook", logo: PROVIDERS[1].logo };
  }
  if (
    mailbox.provider === "smtp" &&
    (mailbox.config?.preset === "zoho" || mailbox.config?.preset === "zoho_eu")
  ) {
    return { name: "Zoho Mail", logo: PROVIDERS[2].logo };
  }
  if (mailbox.provider === "smtp") {
    return { name: "SMTP", logo: null };
  }
  return { name: String(mailbox.provider || "Mailbox"), logo: null };
}

function formatAddedAgo(iso) {
  if (!iso) return null;
  const then = new Date(iso).getTime();
  if (!Number.isFinite(then)) return null;
  const days = Math.floor((Date.now() - then) / 86400000);
  if (days <= 0) return "Added today";
  if (days === 1) return "Added 1 day ago";
  if (days < 30) return `Added ${days} days ago`;
  const months = Math.floor(days / 30);
  if (months === 1) return "Added 1 month ago";
  return `Added ${months} months ago`;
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
        "flex items-center justify-center rounded-md border bg-muted/40",
        className,
      )}
      aria-hidden
    >
      <Mail className="h-4 w-4 text-muted-foreground" />
    </div>
  );
}

function StatusBadge({ kind }) {
  if (kind === "connected") {
    return (
      <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-medium text-emerald-700">
        Connected
      </span>
    );
  }
  if (kind === "available") {
    return (
      <span className="rounded-full bg-sky-50 px-2 py-0.5 text-[11px] font-medium text-sky-700">
        Available
      </span>
    );
  }
  if (kind === "attention") {
    return (
      <span className="rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-medium text-amber-800">
        Needs reconnect
      </span>
    );
  }
  return (
    <span className="rounded-full bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground capitalize">
      {kind}
    </span>
  );
}

/**
 * Campaign-scoped sheet to pick / connect mailboxes (Variation B manage drawer).
 */
export function SequenceMailboxManageSheet({
  open,
  onOpenChange,
  workspaceId,
  mailboxes = [],
  senderPool = [],
  onSavePool,
  canManage = true,
  /** Pool membership toggles (false when campaign is active). */
  canEditPool = true,
  entityLabel = "sequence",
}) {
  const [tab, setTab] = useState("all");
  const [draftPool, setDraftPool] = useState([]);
  const [connecting, setConnecting] = useState(null);
  const [smtpOpen, setSmtpOpen] = useState(false);
  const [smtpBusy, setSmtpBusy] = useState(false);
  const [smtpForm, setSmtpForm] = useState(EMPTY_SMTP);
  const [busyId, setBusyId] = useState(null);

  useEffect(() => {
    if (!open) return;
    setTab("all");
    setDraftPool(
      (senderPool || []).map((e) => ({
        mailbox_id: String(e.mailbox_id),
        weight: Number(e.weight) || 1,
      })),
    );
  }, [open, senderPool]);

  const activeMailboxes = useMemo(
    () =>
      (mailboxes || []).filter(
        (m) =>
          m.status === "connected" ||
          m.status === "error" ||
          m.status === "expired",
      ),
    [mailboxes],
  );

  const healthy = activeMailboxes.filter((m) => m.status === "connected");
  const draftById = useMemo(
    () => Object.fromEntries(draftPool.map((e) => [String(e.mailbox_id), e])),
    [draftPool],
  );
  const selectedHealthy = healthy.filter((m) => draftById[String(m.id)]);
  const availableHealthy = healthy.length - selectedHealthy.length;
  const totalWeight = draftPool.reduce(
    (sum, e) => sum + (Number(e.weight) || 0),
    0,
  );
  const dirty = useMemo(() => {
    const a = [...(senderPool || [])]
      .map((e) => `${e.mailbox_id}:${e.weight || 1}`)
      .sort()
      .join("|");
    const b = [...draftPool]
      .map((e) => `${e.mailbox_id}:${e.weight || 1}`)
      .sort()
      .join("|");
    return a !== b;
  }, [senderPool, draftPool]);

  const refreshMailboxes = () => {
    if (workspaceId) {
      globalMutate(`mailbox-connections-${workspaceId}`);
    }
  };

  const toggleDraft = (mailboxId, enabled) => {
    if (!canEditPool) return;
    const id = String(mailboxId);
    if (enabled) {
      if (draftById[id]) return;
      setDraftPool((prev) => [...prev, { mailbox_id: id, weight: 1 }]);
      return;
    }
    setDraftPool((prev) => prev.filter((e) => String(e.mailbox_id) !== id));
  };

  const setDraftWeight = (mailboxId, weight) => {
    if (!canEditPool) return;
    const id = String(mailboxId);
    const next = Math.max(1, Math.min(1000, parseInt(weight, 10) || 1));
    setDraftPool((prev) =>
      prev.map((e) =>
        String(e.mailbox_id) === id ? { ...e, weight: next } : e,
      ),
    );
  };

  const handleClose = (nextOpen) => {
    if (!nextOpen) {
      setDraftPool(
        (senderPool || []).map((e) => ({
          mailbox_id: String(e.mailbox_id),
          weight: Number(e.weight) || 1,
        })),
      );
    }
    onOpenChange?.(nextOpen);
  };

  const handleCancel = () => handleClose(false);

  const handleSave = () => {
    onSavePool?.(draftPool);
    onOpenChange?.(false);
  };

  const handleConnectOAuth = async (providerId) => {
    if (!canManage || !workspaceId) return;
    setConnecting(providerId);
    try {
      await startMailboxOAuthConnect(workspaceId, providerId);
    } catch (err) {
      clearMailboxOAuthSession();
      toast.error(err?.message || "Failed to start mailbox connection");
      setConnecting(null);
      refreshMailboxes();
    }
  };

  const openSmtpDialog = (preset) => {
    if (!canManage) return;
    const nextPreset = preset || "custom";
    setSmtpForm({
      ...EMPTY_SMTP,
      preset: nextPreset,
      host:
        nextPreset === "zoho"
          ? "smtp.zoho.com"
          : nextPreset === "zoho_eu"
            ? "smtp.zoho.eu"
            : "",
      port: "587",
      encryption: "starttls",
      imap_enabled: true,
      ...imapDefaultsForPreset(nextPreset),
    });
    setSmtpOpen(true);
  };

  const handleSmtpSubmit = async () => {
    if (!canManage || !workspaceId) return;
    setSmtpBusy(true);
    try {
      await apiClient.createSmtpMailbox(workspaceId, {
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
      });
      toast.success("SMTP mailbox connected");
      setSmtpOpen(false);
      setSmtpForm(EMPTY_SMTP);
      refreshMailboxes();
      setTab("all");
    } catch (err) {
      toast.error(err?.message || "Failed to connect SMTP mailbox");
      refreshMailboxes();
    } finally {
      setSmtpBusy(false);
    }
  };

  const handleReconnect = async (mailbox) => {
    if (!canManage || !workspaceId) return;
    const providerId = mailboxOAuthProviderId(mailbox);
    if (!providerId) {
      toast.error("Update SMTP credentials from Settings → Integrations.");
      return;
    }
    setBusyId(mailbox.id);
    try {
      await reconnectOAuthMailbox(workspaceId, mailbox);
    } finally {
      setBusyId(null);
    }
  };

  const handleTest = async (mailboxId) => {
    if (!workspaceId) return;
    setBusyId(mailboxId);
    try {
      await apiClient.testMailboxConnection(workspaceId, mailboxId);
      toast.success("Test email sent");
      refreshMailboxes();
    } catch (err) {
      toast.error(err?.message || "Test send failed");
      refreshMailboxes();
    } finally {
      setBusyId(null);
    }
  };

  const handleSetDefault = async (mailboxId) => {
    if (!workspaceId) return;
    setBusyId(mailboxId);
    try {
      await apiClient.setDefaultMailbox(workspaceId, mailboxId);
      toast.success("Default mailbox updated");
      refreshMailboxes();
    } catch (err) {
      toast.error(err?.message || "Failed to set default");
    } finally {
      setBusyId(null);
    }
  };

  const handleDisconnect = async (mailboxId) => {
    if (!workspaceId) return;
    setBusyId(mailboxId);
    try {
      await apiClient.disconnectMailbox(workspaceId, mailboxId);
      toast.success("Mailbox disconnected");
      setDraftPool((prev) =>
        prev.filter((e) => String(e.mailbox_id) !== String(mailboxId)),
      );
      refreshMailboxes();
    } catch (err) {
      toast.error(err?.message || "Failed to disconnect");
    } finally {
      setBusyId(null);
    }
  };

  return (
    <>
      <Sheet open={open} onOpenChange={handleClose}>
        <SheetContent className="flex w-full flex-col gap-0 p-0 sm:max-w-lg">
          <div className="border-b px-6 py-5 pr-12">
            <SheetHeader className="space-y-1 text-left">
              <SheetTitle>Add or manage mailboxes</SheetTitle>
              <SheetDescription>
                Connect your email accounts to use in this {entityLabel}.
                {!canEditPool ? (
                  <>
                    {" "}
                    Pause this campaign to change which mailboxes are selected
                    for sending.
                  </>
                ) : null}
              </SheetDescription>
            </SheetHeader>
          </div>

          <div className="flex flex-1 flex-col min-h-0">
            <div className="flex items-center justify-between gap-3 px-6 pt-4">
              <p className="text-sm text-muted-foreground">
                <span className="font-medium text-foreground">
                  {selectedHealthy.length}
                </span>{" "}
                connected
                {availableHealthy > 0 ? (
                  <>
                    {" "}
                    ·{" "}
                    <span className="font-medium text-foreground">
                      {availableHealthy}
                    </span>{" "}
                    available
                  </>
                ) : null}
              </p>
              {canManage ? (
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="gap-1.5 border-primary/40 text-primary hover:bg-primary/5 hover:text-primary"
                  onClick={() => setTab("manage")}
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add mailbox
                </Button>
              ) : null}
            </div>

            <div
              className="mt-3 flex gap-4 border-b px-6"
              role="tablist"
              aria-label="Mailbox sheet tabs"
            >
              {[
                { id: "all", label: "All mailboxes" },
                { id: "manage", label: "Manage" },
              ].map((item) => {
                const active = tab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="tab"
                    aria-selected={active}
                    onClick={() => setTab(item.id)}
                    className={cn(
                      "-mb-px border-b-2 px-0.5 pb-2.5 text-sm font-medium transition-colors",
                      active
                        ? "border-primary text-primary"
                        : "border-transparent text-muted-foreground hover:text-foreground",
                    )}
                  >
                    {item.label}
                  </button>
                );
              })}
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-4 space-y-3">
              {tab === "all" ? (
                activeMailboxes.length === 0 ? (
                  <div className="rounded-xl border border-dashed px-4 py-8 text-center space-y-3">
                    <p className="text-sm text-muted-foreground">
                      No mailboxes yet. Connect Gmail, Outlook, or SMTP to send
                      this {entityLabel}.
                    </p>
                    {canManage ? (
                      <Button
                        type="button"
                        size="sm"
                        onClick={() => setTab("manage")}
                      >
                        <Plus className="mr-1.5 h-3.5 w-3.5" />
                        Add mailbox
                      </Button>
                    ) : null}
                  </div>
                ) : (
                  activeMailboxes.map((mailbox) => {
                    const id = String(mailbox.id);
                    const selected = Boolean(draftById[id]);
                    const healthyMailbox = mailbox.status === "connected";
                    const needsAttention =
                      mailbox.status === "error" ||
                      mailbox.status === "expired";
                    const meta = providerMeta(mailbox);
                    const weight = draftById[id]?.weight ?? 1;
                    const share =
                      selected && totalWeight > 0
                        ? Math.round((weight / totalWeight) * 100)
                        : null;
                    const added = formatAddedAgo(mailbox.created_at);
                    const badgeKind = needsAttention
                      ? "attention"
                      : selected
                        ? "connected"
                        : healthyMailbox
                          ? "available"
                          : mailbox.status;
                    const subtitleParts = [
                      meta.name,
                      mailbox.is_default
                        ? "Primary"
                        : mailbox.label || added || null,
                    ].filter(Boolean);

                    return (
                      <div
                        key={mailbox.id}
                        className="rounded-xl border bg-card px-3.5 py-3 space-y-2.5"
                      >
                        <div className="flex items-start gap-3">
                          <div className="mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white">
                            <ProviderLogo
                              logo={meta.logo}
                              className="h-5 w-5"
                            />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <p className="truncate text-sm font-semibold text-foreground">
                                {mailbox.email_address}
                              </p>
                              <StatusBadge kind={badgeKind} />
                            </div>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              {subtitleParts.join(" · ")}
                            </p>
                          </div>
                          <div className="flex shrink-0 items-center gap-1">
                            <Switch
                              checked={selected}
                              disabled={
                                !canEditPool ||
                                (!healthyMailbox && !selected)
                              }
                              onCheckedChange={(checked) =>
                                toggleDraft(mailbox.id, checked)
                              }
                              aria-label={`Use ${mailbox.email_address} for this ${entityLabel}`}
                            />
                            <DropdownMenu>
                              <DropdownMenuTrigger asChild>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon"
                                  className="h-8 w-8 text-muted-foreground"
                                  disabled={busyId === mailbox.id}
                                >
                                  <MoreVertical className="h-4 w-4" />
                                  <span className="sr-only">Mailbox actions</span>
                                </Button>
                              </DropdownMenuTrigger>
                              <DropdownMenuContent align="end">
                                {healthyMailbox ? (
                                  <DropdownMenuItem
                                    onClick={() => handleTest(mailbox.id)}
                                  >
                                    Send test
                                  </DropdownMenuItem>
                                ) : null}
                                {needsAttention &&
                                mailboxOAuthProviderId(mailbox) ? (
                                  <DropdownMenuItem
                                    onClick={() => handleReconnect(mailbox)}
                                  >
                                    Reconnect
                                  </DropdownMenuItem>
                                ) : null}
                                {healthyMailbox && !mailbox.is_default ? (
                                  <DropdownMenuItem
                                    onClick={() =>
                                      handleSetDefault(mailbox.id)
                                    }
                                  >
                                    Set as primary
                                  </DropdownMenuItem>
                                ) : null}
                                {canManage ? (
                                  <DropdownMenuItem
                                    className="text-red-600 focus:text-red-600"
                                    onClick={() =>
                                      handleDisconnect(mailbox.id)
                                    }
                                  >
                                    Disconnect
                                  </DropdownMenuItem>
                                ) : null}
                              </DropdownMenuContent>
                            </DropdownMenu>
                          </div>
                        </div>

                        <div className="flex flex-wrap gap-x-4 gap-y-1 pl-12 text-[11px] text-muted-foreground">
                          <span>
                            Daily limit{" "}
                            <span className="font-medium text-foreground/80">
                              {mailbox.daily_send_limit ??
                                MAILBOX_DAILY_SEND_LIMIT_DEFAULT}
                            </span>
                          </span>
                          {selected ? (
                            <>
                              <span className="inline-flex items-center gap-1">
                                Weight
                                {canEditPool ? (
                                  <Input
                                    type="number"
                                    min={1}
                                    max={1000}
                                    className="h-6 w-12 px-1 text-[11px]"
                                    value={weight}
                                    onChange={(e) =>
                                      setDraftWeight(
                                        mailbox.id,
                                        e.target.value,
                                      )
                                    }
                                  />
                                ) : (
                                  <span className="font-medium text-foreground/80">
                                    {weight}
                                  </span>
                                )}
                              </span>
                              <span>
                                Share{" "}
                                <span className="font-medium text-foreground/80">
                                  {share != null ? `${share}%` : "—"}
                                </span>
                              </span>
                            </>
                          ) : null}
                          <span>
                            Used today{" "}
                            <span className="font-medium text-foreground/80">
                              {mailbox.daily_send_count ?? 0}
                            </span>
                          </span>
                        </div>
                      </div>
                    );
                  })
                )
              ) : (
                <div className="space-y-3">
                  <p className="text-xs text-muted-foreground">
                    Connect a provider at the workspace level, then enable it on
                    All mailboxes for this {entityLabel}.
                  </p>
                  <div className="grid gap-2.5">
                    {PROVIDERS.map((provider) => {
                      const isConnecting = connecting === provider.id;
                      return (
                        <div
                          key={provider.id}
                          className="flex items-center justify-between gap-3 rounded-xl border px-3.5 py-3"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <div className="flex h-9 w-9 shrink-0 items-center justify-center overflow-hidden rounded-lg border bg-white">
                              <ProviderLogo
                                logo={provider.logo}
                                className="h-5 w-5"
                              />
                            </div>
                            <p className="text-sm font-medium">
                              {provider.name}
                            </p>
                          </div>
                          {canManage ? (
                            <Button
                              type="button"
                              size="sm"
                              variant="outline"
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
                              ) : (
                                "Connect"
                              )}
                            </Button>
                          ) : null}
                        </div>
                      );
                    })}
                  </div>
                </div>
              )}

              {tab === "all" && activeMailboxes.length > 0 ? (
                <div className="flex gap-2.5 rounded-xl border border-sky-100 bg-sky-50/70 px-3.5 py-3">
                  <Info className="mt-0.5 h-4 w-4 shrink-0 text-sky-600" />
                  <p className="text-xs leading-relaxed text-sky-900/80">
                    Tip: Use multiple mailboxes to increase deliverability.
                    Emails will be distributed based on the weight and
                    availability.
                  </p>
                </div>
              ) : null}
            </div>
          </div>

          <SheetFooter className="mt-auto flex-row justify-end gap-2 border-t bg-background px-6 py-4 sm:space-x-0">
            <Button type="button" variant="ghost" onClick={handleCancel}>
              Cancel
            </Button>
            <Button
              type="button"
              disabled={!canEditPool || (!dirty && tab === "all")}
              onClick={handleSave}
            >
              Save changes
            </Button>
          </SheetFooter>
        </SheetContent>
      </Sheet>

      <Dialog open={smtpOpen} onOpenChange={setSmtpOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle>Connect SMTP mailbox</DialogTitle>
            <DialogDescription>
              Use an app password from your provider. IMAP is recommended for
              reply detection.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3 py-1">
            <div className="space-y-1.5">
              <Label>From email</Label>
              <Input
                value={smtpForm.from_email}
                onChange={(e) =>
                  setSmtpForm((f) => ({ ...f, from_email: e.target.value }))
                }
                placeholder="you@company.com"
              />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <div className="space-y-1.5">
                <Label>SMTP host</Label>
                <Input
                  value={smtpForm.host}
                  onChange={(e) =>
                    setSmtpForm((f) => ({ ...f, host: e.target.value }))
                  }
                />
              </div>
              <div className="space-y-1.5">
                <Label>Port</Label>
                <Input
                  value={smtpForm.port}
                  onChange={(e) =>
                    setSmtpForm((f) => ({ ...f, port: e.target.value }))
                  }
                />
              </div>
            </div>
            <div className="space-y-1.5">
              <Label>Encryption</Label>
              <Select
                value={smtpForm.encryption}
                onValueChange={(v) =>
                  setSmtpForm((f) => ({ ...f, encryption: v }))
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
            <div className="space-y-1.5">
              <Label>Username</Label>
              <Input
                value={smtpForm.username}
                onChange={(e) =>
                  setSmtpForm((f) => ({ ...f, username: e.target.value }))
                }
                placeholder="Defaults to from email"
              />
            </div>
            <div className="space-y-1.5">
              <Label>App password</Label>
              <Input
                type="password"
                value={smtpForm.password}
                onChange={(e) =>
                  setSmtpForm((f) => ({ ...f, password: e.target.value }))
                }
              />
            </div>
          </div>
          <DialogFooter>
            <Button
              type="button"
              variant="outline"
              onClick={() => setSmtpOpen(false)}
            >
              Cancel
            </Button>
            <Button
              type="button"
              disabled={smtpBusy}
              onClick={handleSmtpSubmit}
            >
              {smtpBusy ? "Connecting…" : "Connect"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
}
