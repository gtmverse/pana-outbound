"use client";

import { useState } from "react";
import { ArrowLeftRight, ReceiptText } from "lucide-react";
import { API_URL } from "@/lib/api";
import { formatMoney } from "@/lib/ticketCheckout";
import { cn } from "@/lib/utils";

export type RefundRequestState = {
  status: "pending" | "approved" | "declined";
  amount_cents: number;
  note: string;
  created_at: string;
} | null;

const inputClass =
  "h-10 w-full rounded-xl border border-zinc-200 bg-white px-3 text-sm text-zinc-900 placeholder:text-zinc-400 outline-none focus:border-zinc-900 focus:ring-2 focus:ring-zinc-900/10";

async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(`${API_URL}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      (typeof data?.detail === "string" && data.detail) ||
        (res.status === 429 ? "Too many attempts. Please wait a while." : "Something went wrong. Please try again."),
    );
  }
  return data as T;
}

/** Refund request status, shown whatever the ticket's state. */
export function RefundRequestStatus({ request, currency }: { request: RefundRequestState; currency: string }) {
  if (!request) return null;
  const text =
    request.status === "pending"
      ? "You asked for a refund. The organiser will email you their answer."
      : request.status === "approved"
        ? `Your refund${request.amount_cents ? ` of ${formatMoney(request.amount_cents, currency)}` : ""} was approved. It usually reaches your account in 5–10 business days.`
        : "The organiser declined your refund request. Your ticket is still valid.";
  return (
    <div
      className={cn(
        "rounded-2xl border px-4 py-3 text-sm",
        request.status === "declined" ? "border-zinc-200 bg-zinc-50 text-zinc-700" : "border-violet-200 bg-violet-50 text-violet-800",
      )}
    >
      {text}
      {request.note ? <p className="mt-1 text-xs opacity-80">Note from the organiser: {request.note}</p> : null}
    </div>
  );
}

/** Transfer the ticket or ask for a refund, from the attendee's ticket page. */
export function TicketActions<P>({
  code,
  canTransfer,
  canRequestRefund,
  refundEstimate,
  onPortal,
  onTransferred,
}: {
  code: string;
  canTransfer: boolean;
  canRequestRefund: boolean;
  refundEstimate: { amount_cents: number; currency: string } | null;
  onPortal: (portal: P) => void;
  onTransferred: (to: { name: string; email: string }) => void;
}) {
  const [mode, setMode] = useState<"transfer" | "refund" | null>(null);
  const [person, setPerson] = useState({ first_name: "", last_name: "", email: "" });
  const [reason, setReason] = useState("");
  const [confirmTransfer, setConfirmTransfer] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  if (!canTransfer && !canRequestRefund) return null;
  const base = `/public/attendee/${encodeURIComponent(code)}`;

  const transfer = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!confirmTransfer) {
      setConfirmTransfer(true);
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await post<{ transferred_to: string; email: string }>(`${base}/transfer/`, person);
      onTransferred({ name: res.transferred_to, email: res.email });
    } catch (err: unknown) {
      setError((err as Error).message);
      setConfirmTransfer(false);
    } finally {
      setBusy(false);
    }
  };

  const requestRefund = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      onPortal(await post<P>(`${base}/refund-request/`, { reason }));
      setMode(null);
    } catch (err: unknown) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-3 border-t border-zinc-100 pt-4">
      {mode === null ? (
        <div className="flex flex-wrap justify-center gap-2">
          {canTransfer ? (
            <button
              type="button"
              onClick={() => setMode("transfer")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <ArrowLeftRight className="h-4 w-4" aria-hidden /> Transfer ticket
            </button>
          ) : null}
          {canRequestRefund ? (
            <button
              type="button"
              onClick={() => setMode("refund")}
              className="inline-flex items-center gap-1.5 rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-800 hover:bg-zinc-50"
            >
              <ReceiptText className="h-4 w-4" aria-hidden /> Request a refund
            </button>
          ) : null}
        </div>
      ) : null}

      {mode === "transfer" ? (
        <form onSubmit={transfer} className="space-y-3">
          <div>
            <p className="text-sm font-semibold text-zinc-900">Transfer this ticket</p>
            <p className="text-xs text-zinc-500">
              The new holder gets their own ticket link by email. This page and its QR code stop working.
            </p>
          </div>
          <div className="grid gap-2 sm:grid-cols-2">
            <input
              required
              placeholder="First name"
              aria-label="New holder first name"
              value={person.first_name}
              onChange={(e) => setPerson({ ...person, first_name: e.target.value })}
              className={inputClass}
            />
            <input
              placeholder="Last name"
              aria-label="New holder last name"
              value={person.last_name}
              onChange={(e) => setPerson({ ...person, last_name: e.target.value })}
              className={inputClass}
            />
            <input
              required
              type="email"
              placeholder="Email"
              aria-label="New holder email"
              value={person.email}
              onChange={(e) => setPerson({ ...person, email: e.target.value })}
              className={cn(inputClass, "sm:col-span-2")}
            />
          </div>
          {confirmTransfer ? (
            <p className="rounded-xl border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-900">
              Send your ticket to {person.first_name || person.email}? You can&apos;t undo this.
            </p>
          ) : null}
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setMode(null);
                setConfirmTransfer(false);
                setError(null);
              }}
              className="rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
            >
              {busy ? "Sending…" : confirmTransfer ? "Yes, transfer" : "Continue"}
            </button>
          </div>
        </form>
      ) : null}

      {mode === "refund" ? (
        <form onSubmit={requestRefund} className="space-y-3">
          <div>
            <p className="text-sm font-semibold text-zinc-900">Request a refund</p>
            <p className="text-xs text-zinc-500">
              The organiser decides.
              {refundEstimate?.amount_cents
                ? ` If approved, you get ${formatMoney(refundEstimate.amount_cents, refundEstimate.currency)} back and this ticket is cancelled.`
                : " If approved, this ticket is cancelled."}
            </p>
          </div>
          <textarea
            rows={3}
            placeholder="Reason (optional)"
            aria-label="Reason for refund"
            value={reason}
            onChange={(e) => setReason(e.target.value)}
            className={cn(inputClass, "h-auto py-2")}
          />
          <div className="flex justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                setMode(null);
                setError(null);
              }}
              className="rounded-xl border border-zinc-200 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={busy}
              className="rounded-xl bg-zinc-900 px-4 py-2 text-sm font-medium text-white hover:bg-zinc-800 disabled:opacity-60"
            >
              {busy ? "Sending…" : "Send request"}
            </button>
          </div>
        </form>
      ) : null}
      {error ? <p className="text-center text-sm text-red-600">{error}</p> : null}
    </div>
  );
}
