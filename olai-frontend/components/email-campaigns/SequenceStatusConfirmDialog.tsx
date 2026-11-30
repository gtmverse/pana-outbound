// @ts-nocheck
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";
import {
  DEFAULT_SEND_WINDOW_END,
  DEFAULT_SEND_WINDOW_START,
} from "@/components/email-campaigns/SequenceSendSchedule";
import { MAILBOX_DAILY_SEND_LIMIT_DEFAULT } from "@/lib/mailboxDailyLimit";
import { DEFAULT_TIMEZONE } from "@/lib/timezoneOptions";
import {
  senderPoolHasHealthyMailboxes,
  unhealthyMailboxesInPool,
} from "@/lib/mailboxConnect";

function parseHmToMinutes(value, fallback = "09:00") {
  const raw = String(value || fallback).slice(0, 5);
  const [h, m] = raw.split(":").map((n) => Number(n));
  if (!Number.isFinite(h) || !Number.isFinite(m)) return 9 * 60;
  return h * 60 + m;
}

function formatHm(value, fallback = "09:00") {
  const raw = String(value || fallback).slice(0, 5);
  const [hStr, mStr] = raw.split(":");
  const h = Number(hStr);
  const m = Number(mStr) || 0;
  if (!Number.isFinite(h)) return fallback.slice(0, 5);
  const suffix = h >= 12 ? "PM" : "AM";
  const hour12 = h % 12 === 0 ? 12 : h % 12;
  return `${hour12}:${String(m).padStart(2, "0")} ${suffix}`;
}

function localMinutesNow(timeZone) {
  try {
    const parts = new Intl.DateTimeFormat("en-GB", {
      timeZone: timeZone || DEFAULT_TIMEZONE,
      hour: "2-digit",
      minute: "2-digit",
      hour12: false,
    }).formatToParts(new Date());
    const hour = Number(parts.find((p) => p.type === "hour")?.value);
    const minute = Number(parts.find((p) => p.type === "minute")?.value);
    if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
    return hour * 60 + minute;
  } catch {
    return null;
  }
}

/**
 * Mirror backend proportional remaining-window budget for Activate copy.
 */
export function estimateActivatePace({
  dailyCapacity,
  sendWindowStart,
  sendWindowEnd,
  timezone,
  pendingCount,
}) {
  const capacity = Math.max(1, Number(dailyCapacity) || 50);
  const pending = Math.max(0, Number(pendingCount) || 0);
  const startMin = parseHmToMinutes(sendWindowStart, "09:00");
  const endMin = parseHmToMinutes(sendWindowEnd, "17:00");
  const totalMins = Math.max(1, endMin - startMin);
  const nowMin = localMinutesNow(timezone);

  let todayBudget = capacity;
  if (nowMin != null) {
    if (nowMin < startMin) {
      todayBudget = capacity;
    } else if (nowMin >= endMin) {
      todayBudget = 0;
    } else {
      const remain = endMin - nowMin;
      todayBudget = Math.min(
        capacity,
        Math.max(1, Math.ceil((capacity * remain) / totalMins)),
      );
    }
  }

  const todaySends = Math.min(pending, todayBudget);
  const laterSends = Math.max(0, pending - todaySends);

  return {
    capacity,
    todayBudget,
    todaySends,
    laterSends,
    startLabel: formatHm(sendWindowStart, DEFAULT_SEND_WINDOW_START),
    endLabel: formatHm(sendWindowEnd, DEFAULT_SEND_WINDOW_END),
    timezone: timezone || DEFAULT_TIMEZONE,
  };
}

function poolDailyCapacity(mailboxes, senderPool) {
  const byId = new Map((mailboxes || []).map((m) => [String(m.id), m]));
  const pool = Array.isArray(senderPool) ? senderPool : [];
  if (pool.length === 0) return MAILBOX_DAILY_SEND_LIMIT_DEFAULT;
  let total = 0;
  for (const entry of pool) {
    const mb = byId.get(String(entry.mailbox_id || entry.id));
    total += Math.max(
      1,
      Number(mb?.daily_send_limit) || MAILBOX_DAILY_SEND_LIMIT_DEFAULT,
    );
  }
  return Math.max(1, total || MAILBOX_DAILY_SEND_LIMIT_DEFAULT);
}

/**
 * Confirm dialog for Activate / Pause on a sequence campaign.
 */
export function SequenceStatusConfirmDialog({
  open,
  mode, // "activate" | "pause"
  sequence,
  mailboxes = [],
  senderPool = [],
  busy = false,
  onOpenChange,
  onConfirm,
  onFixMailbox,
  onFixSequence,
}) {
  const isActivate = mode === "activate";
  const pending =
    Number(sequence?.enrollment_count) ||
    Number(sequence?.enrollments_count) ||
    0;
  const enabledSteps = (sequence?.steps || []).filter(
    (s) => s.is_enabled !== false,
  ).length;
  const hasMailboxes = (senderPool || []).length > 0;
  const healthyMailboxes = senderPoolHasHealthyMailboxes(mailboxes, senderPool);
  const unhealthySelected = unhealthyMailboxesInPool(mailboxes, senderPool);
  const capacity = poolDailyCapacity(mailboxes, senderPool);
  const pace = estimateActivatePace({
    dailyCapacity: capacity,
    sendWindowStart: sequence?.send_window_start || DEFAULT_SEND_WINDOW_START,
    sendWindowEnd: sequence?.send_window_end || DEFAULT_SEND_WINDOW_END,
    timezone: sequence?.timezone || DEFAULT_TIMEZONE,
    pendingCount: pending,
  });

  const blockers = [];
  if (isActivate) {
    if (!hasMailboxes) {
      blockers.push({
        key: "mailbox",
        message: "Select at least one sender mailbox on Mailbox config.",
        onFix: onFixMailbox,
        fixLabel: "Go to Mailbox config",
      });
    } else if (!healthyMailboxes) {
      const sample = unhealthySelected
        .slice(0, 2)
        .map((mb) => mb?.email_address)
        .filter(Boolean)
        .join(", ");
      blockers.push({
        key: "mailbox-health",
        message: sample
          ? `Reconnect sender mailbox(es) before activating (${sample}${unhealthySelected.length > 2 ? ", …" : ""}).`
          : "Reconnect sender mailboxes before activating.",
        onFix: onFixMailbox,
        fixLabel: "Go to Mailbox config",
      });
    }
    if (enabledSteps < 1) {
      blockers.push({
        key: "steps",
        message: "Add at least one enabled email on the Sequence tab.",
        onFix: onFixSequence,
        fixLabel: "Go to Sequence",
      });
    }
  }

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {isActivate ? "Activate campaign?" : "Pause campaign?"}
          </AlertDialogTitle>
          <AlertDialogDescription asChild>
            <div className="space-y-3 text-sm text-muted-foreground">
              {isActivate ? (
                <>
                  <p>
                    Activating starts (or resumes) sends and rebalances the
                    schedule for people already in the campaign.
                  </p>
                  <ul className="space-y-1.5 rounded-md border bg-muted/40 px-3 py-2.5 text-foreground">
                    <li>
                      <span className="text-muted-foreground">Pending leads:</span>{" "}
                      {pending}
                    </li>
                    <li>
                      <span className="text-muted-foreground">Daily limit:</span>{" "}
                      {pace.capacity}/day across selected mailboxes
                    </li>
                    <li>
                      <span className="text-muted-foreground">Send window:</span>{" "}
                      {pace.startLabel}–{pace.endLabel} ({pace.timezone})
                    </li>
                    <li>
                      <span className="text-muted-foreground">Pace:</span>{" "}
                      {pending < 1
                        ? "No one in the campaign yet — add people on Audience, then Activate."
                        : pace.todayBudget < 1
                          ? `Outside today’s window — ~${pending} start at ${pace.startLabel} next open day.`
                          : pace.laterSends > 0
                            ? `~${pace.todaySends} today (remaining window), ~${pace.laterSends} from tomorrow ${pace.startLabel}.`
                            : `~${pace.todaySends} within today’s remaining window.`}
                    </li>
                    <li>
                      <span className="text-muted-foreground">Email steps:</span>{" "}
                      {enabledSteps} enabled
                    </li>
                  </ul>
                  {blockers.length > 0 ? (
                    <ul className="space-y-2 text-amber-800">
                      {blockers.map((b) => (
                        <li key={b.key}>
                          • {b.message}
                          {b.onFix ? (
                            <>
                              {" "}
                              <button
                                type="button"
                                className="font-medium underline underline-offset-2"
                                onClick={() => {
                                  onOpenChange?.(false);
                                  b.onFix();
                                }}
                              >
                                {b.fixLabel}
                              </button>
                            </>
                          ) : null}
                        </li>
                      ))}
                    </ul>
                  ) : null}
                </>
              ) : (
                <p>
                  Pausing stops new sends. People already in the campaign keep their place in
                  the sequence; scheduled times stay until you Activate again.
                </p>
              )}
            </div>
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <AlertDialogCancel disabled={busy}>Cancel</AlertDialogCancel>
          <Button
            type="button"
            variant={isActivate ? "default" : "outline"}
            disabled={busy || (isActivate && blockers.length > 0)}
            onClick={onConfirm}
          >
            {busy
              ? isActivate
                ? "Activating…"
                : "Pausing…"
              : isActivate
                ? "Activate campaign"
                : "Pause campaign"}
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
