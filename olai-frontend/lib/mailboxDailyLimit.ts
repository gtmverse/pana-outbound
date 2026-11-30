export const MAILBOX_DAILY_SEND_LIMIT_MIN = 1;
export const MAILBOX_DAILY_SEND_LIMIT_MAX = 80;
export const MAILBOX_DAILY_SEND_LIMIT_DEFAULT = 30;

export function clampMailboxDailySendLimit(value) {
  const n = parseInt(value, 10);
  if (!Number.isFinite(n)) return MAILBOX_DAILY_SEND_LIMIT_MIN;
  return Math.min(
    MAILBOX_DAILY_SEND_LIMIT_MAX,
    Math.max(MAILBOX_DAILY_SEND_LIMIT_MIN, n),
  );
}
