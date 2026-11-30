/** Door-staff check-in: the private /staff/<code> link is the credential. */

import { API_URL } from "@/lib/api";

export type StaffGuest = {
  id: string;
  display_name: string;
  email: string;
  company: string;
  role: string;
  role_label: string;
  status: string;
  status_label: string;
  ticket_type_name: string;
  checked_in_at: string | null;
  job_title: string;
  pass_code: string;
};

export type StaffEvent = {
  event: { id: string; name: string; venue_name: string; start_date: string | null; start_time: string | null };
  stats: { registered: number; checked_in: number; capacity: number | null };
};

export type StaffCheckInResult = {
  result: "checked_in" | "already_checked_in" | "refused" | "unknown";
  detail?: string;
  participant?: StaffGuest;
};

export class StaffLinkError extends Error {
  status: number;
  constructor(message: string, status: number) {
    super(message);
    this.status = status;
  }
}

const root = (code: string) => `${API_URL}/public/staff/${encodeURIComponent(code)}`;

async function read<T>(res: Response): Promise<T> {
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return parsed<T>(res, data);
}

function parsed<T>(res: Response, data: Record<string, unknown>): T {
  if (!res.ok) {
    const message =
      res.status === 404
        ? "This check-in link no longer works. Ask the organiser for the current one."
        : res.status === 429
          ? "Too many requests. Wait a moment and try again."
          : (typeof data.detail === "string" && data.detail) || "Something went wrong. Try again.";
    throw new StaffLinkError(message, res.status);
  }
  return data as T;
}

export async function getStaffEvent(code: string): Promise<StaffEvent> {
  return read(await fetch(`${root(code)}/`, { cache: "no-store" }));
}

export async function searchStaffGuests(code: string, q: string): Promise<StaffGuest[]> {
  const res = await fetch(`${root(code)}/guests/?q=${encodeURIComponent(q)}`, { cache: "no-store" });
  return (await read<{ results: StaffGuest[] }>(res)).results;
}

/** Check someone in. A refused or unknown pass comes back as a result, not an error. */
export async function staffCheckIn(
  code: string,
  target: { code: string } | { participant_id: string },
): Promise<StaffCheckInResult> {
  const res = await fetch(`${root(code)}/check-in/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(target),
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (typeof data.result === "string") return data as unknown as StaffCheckInResult;
  return parsed(res, data);
}

export async function staffUndo(code: string, participantId: string): Promise<StaffGuest> {
  const res = await fetch(`${root(code)}/undo/`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ participant_id: participantId }),
  });
  return (await read<{ participant: StaffGuest }>(res)).participant;
}
