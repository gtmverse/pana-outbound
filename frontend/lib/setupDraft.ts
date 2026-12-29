/**
 * Keeps the autopilot setup (which step, which segment, the launch plan) in
 * sessionStorage, so leaving the page (connecting a mailbox or LinkedIn,
 * a reload) brings the user back to where they left off instead of the start.
 */
const KEY = (workspaceId: string, part: string) => `autopilot_setup:${workspaceId}:${part}`;

export function readSetupDraft<T>(workspaceId: string, part: string): T | null {
  if (typeof window === "undefined" || !workspaceId) return null;
  try {
    const raw = sessionStorage.getItem(KEY(workspaceId, part));
    return raw ? (JSON.parse(raw) as T) : null;
  } catch {
    return null;
  }
}

export function writeSetupDraft(workspaceId: string, part: string, value: unknown) {
  if (typeof window === "undefined" || !workspaceId) return;
  try {
    sessionStorage.setItem(KEY(workspaceId, part), JSON.stringify(value));
  } catch {
    /* storage unavailable or full */
  }
}

export function clearSetupDraft(workspaceId: string) {
  if (typeof window === "undefined" || !workspaceId) return;
  try {
    sessionStorage.removeItem(KEY(workspaceId, "flow"));
    sessionStorage.removeItem(KEY(workspaceId, "plan"));
  } catch {
    /* storage unavailable */
  }
}
