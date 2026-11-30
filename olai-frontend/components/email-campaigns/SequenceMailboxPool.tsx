// @ts-nocheck
import { useState } from "react";
import { ChevronDown, Settings2 } from "lucide-react";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Button } from "@/components/ui/button";
import { SequenceMailboxManageSheet } from "@/components/email-campaigns/SequenceMailboxManageSheet";
import { reconnectOAuthMailbox } from "@/lib/mailboxConnect";
import {
  MAILBOX_DAILY_SEND_LIMIT_DEFAULT,
  MAILBOX_DAILY_SEND_LIMIT_MAX,
  MAILBOX_DAILY_SEND_LIMIT_MIN,
  clampMailboxDailySendLimit,
} from "@/lib/mailboxDailyLimit";
import { cn } from "@/lib/utils";

/**
 * Pick which workspace mailboxes may send for a sequence/campaign, with
 * relative weightage and per-mailbox daily send limits.
 */
export function SequenceMailboxPool({
  workspaceId,
  mailboxes = [],
  senderPool = [],
  onChange,
  onLimitChange,
  canManage = true,
  /** When true, pool/limit edits are blocked (active campaign — pause first). */
  capacityLocked = false,
  className,
  entityLabel = "sequence",
  /** panel = column card (Variation B); default = standalone section */
  variant = "default",
}) {
  const [manageOpen, setManageOpen] = useState(false);
  const [reconnectingId, setReconnectingId] = useState(null);
  const [showBalancing, setShowBalancing] = useState(false);
  const canEditPool = canManage && !capacityLocked;
  const allActive = (mailboxes || []).filter(
    (m) => m.status !== "disconnected",
  );
  const connected = allActive.filter((m) => m.status === "connected");
  const unhealthy = allActive.filter((m) => m.status !== "connected");
  const poolById = Object.fromEntries(
    (senderPool || []).map((e) => [String(e.mailbox_id), e]),
  );
  const selectedCount = (senderPool || []).length;
  const totalWeight = (senderPool || []).reduce(
    (sum, e) => sum + (Number(e.weight) || 0),
    0,
  );
  const allSelected =
    connected.length > 0 && selectedCount === connected.length;
  const isPanel = variant === "panel";
  const balancingVisible = showBalancing || selectedCount > 1;

  const toggleMailbox = (mailboxId, checked) => {
    if (!canEditPool) return;
    const id = String(mailboxId);
    if (checked) {
      onChange([
        ...(senderPool || []),
        { mailbox_id: id, weight: 1 },
      ]);
    } else {
      onChange((senderPool || []).filter((e) => String(e.mailbox_id) !== id));
    }
  };

  const selectAll = () => {
    if (!canEditPool) return;
    onChange(
      connected.map((m) => ({
        mailbox_id: String(m.id),
        weight: poolById[m.id]?.weight || 1,
      })),
    );
  };

  const clearSelection = () => {
    if (!canEditPool) return;
    onChange([]);
  };

  const setWeight = (mailboxId, weight) => {
    if (!canEditPool) return;
    const id = String(mailboxId);
    const next = Math.max(1, Math.min(1000, parseInt(weight, 10) || 1));
    onChange(
      (senderPool || []).map((e) =>
        String(e.mailbox_id) === id ? { ...e, weight: next } : e,
      ),
    );
  };

  const handleReconnect = async (mailbox) => {
    if (!canManage || !workspaceId) return;
    setReconnectingId(mailbox.id);
    try {
      await reconnectOAuthMailbox(workspaceId, mailbox);
    } finally {
      setReconnectingId(null);
    }
  };

  const manageButton = canManage ? (
    <Button
      type="button"
      variant="outline"
      size="sm"
      className="gap-1.5 shrink-0"
      onClick={() => setManageOpen(true)}
    >
      <Settings2 className="h-3.5 w-3.5" />
      {isPanel ? "Manage" : "Add or manage"}
    </Button>
  ) : null;

  const header = (
    <div
      className={cn(
        "flex gap-3",
        isPanel
          ? "items-start justify-between"
          : "flex-col sm:flex-row sm:items-end sm:justify-between",
      )}
    >
      <div className="min-w-0">
        <h2
          className={cn(
            "font-semibold text-gray-900",
            isPanel ? "text-base" : "text-sm",
          )}
        >
          {isPanel ? "Senders" : "Sender mailboxes"}
        </h2>
        <p className="text-xs text-muted-foreground mt-0.5">
          {isPanel
            ? capacityLocked
              ? "Pause this campaign to add or remove senders or change daily limits. Activate again to apply the new pace."
              : "Choose mailboxes for this campaign. Set a daily limit per sender, from 1 to 80. Leads keep their From address after the first send."
            : `Select which workspace mailboxes this ${entityLabel} may use. Leave unchecked to exclude a mailbox. Set daily limits and weightage for load balancing across the selected ones.`}
        </p>
      </div>
      {manageButton}
    </div>
  );

  const listContent =
    allActive.length === 0 ? (
      <div className="rounded-lg border border-dashed p-5 text-center space-y-3">
        <p className="text-sm text-muted-foreground">
          No connected mailboxes yet. Add a Gmail, Outlook, or SMTP mailbox to
          send this {entityLabel}.
        </p>
        {canManage ? (
          <Button
            type="button"
            onClick={() => setManageOpen(true)}
            className="gap-1.5"
          >
            <Settings2 className="h-4 w-4" />
            Connect mailbox
          </Button>
        ) : null}
      </div>
    ) : connected.length === 0 ? (
      <div className="space-y-3">
        <div className="rounded-lg border border-amber-200 bg-amber-50/60 p-4 space-y-2">
          <p className="text-sm font-medium text-amber-950">
            {unhealthy.length} mailbox{unhealthy.length === 1 ? "" : "es"} need
            attention before this {entityLabel} can send.
          </p>
          <p className="text-xs text-amber-900/80">
            Reconnect expired OAuth mailboxes or fix errors (Send test in
            Manage). Only mailboxes with status <strong>connected</strong>{" "}
            appear in the sender pool below.
          </p>
          {canManage ? (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="gap-1.5"
              onClick={() => setManageOpen(true)}
            >
              <Settings2 className="h-3.5 w-3.5" />
              Manage mailboxes
            </Button>
          ) : null}
        </div>
        <div className="rounded-lg border divide-y bg-card opacity-80">
          {unhealthy.map((mailbox) => (
            <div
              key={mailbox.id}
              className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="space-y-1 min-w-0">
                <p className="text-sm font-medium">{mailbox.email_address}</p>
                <p className="text-xs text-muted-foreground capitalize">
                  {mailbox.provider} · {mailbox.status}
                </p>
                {mailbox.last_error ? (
                  <p className="text-xs text-red-600">
                    Last error: {mailbox.last_error}
                  </p>
                ) : null}
              </div>
              {canManage &&
              (mailbox.status === "error" || mailbox.status === "expired") &&
              (mailbox.provider === "gmail" ||
                mailbox.provider === "outlook") ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={reconnectingId === mailbox.id}
                  onClick={() => handleReconnect(mailbox)}
                >
                  {reconnectingId === mailbox.id
                    ? "Reconnecting…"
                    : "Reconnect"}
                </Button>
              ) : null}
            </div>
          ))}
        </div>
      </div>
    ) : (
      <>
        {canEditPool && connected.length > 1 ? (
          <div className="flex flex-wrap gap-1">
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs"
              onClick={selectAll}
              disabled={allSelected}
            >
              Select all ({connected.length})
            </Button>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-8 px-2 text-xs"
              onClick={clearSelection}
              disabled={selectedCount === 0}
            >
              Clear
            </Button>
          </div>
        ) : null}
        <div className="rounded-lg border divide-y bg-card">
          {connected.map((mailbox) => {
            const selected = Boolean(poolById[mailbox.id]);
            const entry = poolById[mailbox.id];
            const weight = entry?.weight ?? 1;
            const share =
              selected && totalWeight > 0
                ? Math.round((weight / totalWeight) * 100)
                : 0;

            return (
              <div
                key={mailbox.id}
                className={cn(
                  "flex items-start gap-3 overflow-hidden p-3",
                  selected && isPanel && "bg-primary/[0.03]",
                  !selected && "opacity-70",
                )}
              >
                <div className="flex min-w-0 flex-1 items-start gap-3">
                  <Checkbox
                    id={`pool-${mailbox.id}`}
                    className="mt-0.5 shrink-0"
                    checked={selected}
                    disabled={!canEditPool}
                    onCheckedChange={(v) =>
                      toggleMailbox(mailbox.id, Boolean(v))
                    }
                  />
                  <div className="min-w-0 flex-1 overflow-hidden">
                    <Label
                      htmlFor={`pool-${mailbox.id}`}
                      title={mailbox.email_address}
                      className="block max-w-full cursor-pointer truncate font-medium leading-snug"
                    >
                      {mailbox.email_address}
                    </Label>
                    <p className="mt-0.5 truncate text-xs capitalize text-muted-foreground">
                      {mailbox.provider}
                      {mailbox.is_default ? " · Default" : ""}
                      {mailbox.label ? ` · ${mailbox.label}` : ""}
                      {!selected
                        ? ` · Not used for this ${entityLabel}`
                        : " · Ready"}
                    </p>
                  </div>
                </div>

                <div
                  className={cn(
                    "grid shrink-0 gap-x-2 gap-y-1",
                    balancingVisible
                      ? "grid-cols-[88px_72px_52px]"
                      : "w-[88px] grid-cols-1",
                  )}
                >
                  {balancingVisible ? (
                    <>
                      <span className="whitespace-nowrap text-[11px] font-medium text-muted-foreground">
                        Daily limit
                      </span>
                      <span className="whitespace-nowrap text-[11px] font-medium text-muted-foreground">
                        Weight
                      </span>
                      <span className="whitespace-nowrap text-right text-[11px] font-medium text-muted-foreground">
                        Share
                      </span>
                    </>
                  ) : (
                    <span className="whitespace-nowrap text-[11px] font-medium text-muted-foreground">
                      Daily limit
                    </span>
                  )}

                  <Input
                    type="number"
                    min={MAILBOX_DAILY_SEND_LIMIT_MIN}
                    max={MAILBOX_DAILY_SEND_LIMIT_MAX}
                    className="h-8"
                    disabled={!canEditPool || !selected}
                    title={`Daily send limit, ${MAILBOX_DAILY_SEND_LIMIT_MIN} to ${MAILBOX_DAILY_SEND_LIMIT_MAX}`}
                    value={
                      mailbox.daily_send_limit ??
                      MAILBOX_DAILY_SEND_LIMIT_DEFAULT
                    }
                    onChange={(e) =>
                      onLimitChange?.(
                        mailbox.id,
                        clampMailboxDailySendLimit(e.target.value),
                      )
                    }
                    onBlur={(e) =>
                      onLimitChange?.(
                        mailbox.id,
                        clampMailboxDailySendLimit(e.target.value),
                        true,
                      )
                    }
                  />
                  {balancingVisible ? (
                    <>
                      <Input
                        type="number"
                        min={1}
                        max={1000}
                        className="h-8"
                        disabled={!canEditPool || !selected}
                        value={selected ? weight : ""}
                        placeholder="—"
                        onChange={(e) =>
                          setWeight(mailbox.id, e.target.value)
                        }
                      />
                      <div className="flex h-8 items-center justify-end">
                        <span className="text-sm font-medium tabular-nums">
                          {selected ? `${share}%` : "—"}
                        </span>
                      </div>
                    </>
                  ) : null}

                  <p className="text-[10px] leading-4 text-muted-foreground col-span-full">
                    Used today: {mailbox.daily_send_count ?? 0}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
        {canEditPool && selectedCount <= 1 ? (
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs font-medium text-muted-foreground hover:text-foreground"
            onClick={() => setShowBalancing((v) => !v)}
          >
            <ChevronDown
              className={cn(
                "h-3.5 w-3.5 transition-transform",
                showBalancing && "rotate-180",
              )}
            />
            {showBalancing
              ? "Hide load balancing"
              : "Advanced load balancing"}
          </button>
        ) : null}
      </>
    );

  return (
    <div
      className={cn(
        isPanel
          ? "rounded-xl border border-record-detail-border bg-white p-4 sm:p-5 space-y-3 h-full"
          : "space-y-3",
        className,
      )}
    >
      {header}
      {listContent}

      <SequenceMailboxManageSheet
        open={manageOpen}
        onOpenChange={setManageOpen}
        workspaceId={workspaceId}
        mailboxes={mailboxes}
        senderPool={senderPool}
        onSavePool={onChange}
        canManage={canManage}
        canEditPool={canEditPool}
        entityLabel={entityLabel}
      />
    </div>
  );
}
