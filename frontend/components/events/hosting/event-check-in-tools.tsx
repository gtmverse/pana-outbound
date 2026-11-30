import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";
import { AlertTriangle, CheckCircle2, Copy, ExternalLink, KeyRound, Loader2, RefreshCw, XCircle } from "lucide-react";

import QRScanner from "@/components/qr/QRScanner";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { cn } from "@/lib/utils";
import {
  checkInParticipant,
  getHostingSettings,
  regenerateCheckinCode,
  type CheckInResponse,
  type HostingSettings,
  type CheckInSummary,
} from "@/lib/eventHosting";

// The same badge often stays in front of the camera for a second or two.
const SAME_CODE_COOLDOWN_MS = 4000;

const RESULT_STYLE: Record<CheckInResponse["result"], { title: string; tone: string; icon: typeof CheckCircle2 }> = {
  checked_in: { title: "Checked in", tone: "border-emerald-200 bg-emerald-50 text-emerald-900", icon: CheckCircle2 },
  already_checked_in: { title: "Already checked in", tone: "border-amber-200 bg-amber-50 text-amber-900", icon: AlertTriangle },
  refused: { title: "Can't check in", tone: "border-red-200 bg-red-50 text-red-900", icon: XCircle },
  unknown: { title: "Pass not found", tone: "border-red-200 bg-red-50 text-red-900", icon: XCircle },
};

export function CheckInResultCard({ result }: { result: CheckInResponse }) {
  const style = RESULT_STYLE[result.result] ?? RESULT_STYLE.unknown;
  const p = result.participant;
  const Icon = style.icon;
  return (
    <div className={cn("flex items-start gap-3 rounded-xl border p-3", style.tone)} role="status" aria-live="polite">
      <Icon className="mt-0.5 h-5 w-5 shrink-0" aria-hidden />
      <div className="min-w-0 text-sm">
        <p className="font-semibold">{style.title}</p>
        {p ? (
          <p className="truncate">
            {p.display_name}
            {p.company ? ` · ${p.company}` : ""}
            {p.ticket_type_name ? ` · ${p.ticket_type_name}` : ` · ${p.role_label}`}
          </p>
        ) : null}
        {result.detail ? <p className="mt-0.5 opacity-80">{result.detail}</p> : null}
      </div>
    </div>
  );
}

/** Scan a badge (or type its code) and check the person in from the dashboard. */
export function ScanCheckInDialog({
  open,
  onOpenChange,
  workspaceId,
  eventId,
  onCheckedIn,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  eventId: string;
  /** Called with the guest who was just checked in (for printing their badge). */
  onCheckedIn: (participant?: CheckInSummary) => void;
}) {
  const [result, setResult] = useState<CheckInResponse | null>(null);
  const [busy, setBusy] = useState(false);
  const [manual, setManual] = useState("");
  const last = useRef<{ code: string; at: number }>({ code: "", at: 0 });
  const busyRef = useRef(false);

  useEffect(() => {
    if (!open) {
      setResult(null);
      setManual("");
      last.current = { code: "", at: 0 };
    }
  }, [open]);

  const submit = useCallback(
    async (raw: string) => {
      const code = raw.trim();
      if (!code || busyRef.current) return;
      const now = Date.now();
      if (code === last.current.code && now - last.current.at < SAME_CODE_COOLDOWN_MS) return;
      last.current = { code, at: now };
      busyRef.current = true;
      setBusy(true);
      try {
        const res = await checkInParticipant(workspaceId, eventId, { code });
        setResult(res);
        if (res.result === "checked_in") onCheckedIn(res.participant);
      } catch (err: unknown) {
        toast.error((err as Error)?.message || "Check-in failed. Try again.");
      } finally {
        busyRef.current = false;
        setBusy(false);
      }
    },
    [workspaceId, eventId, onCheckedIn],
  );

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Scan to check in</DialogTitle>
          <DialogDescription>Point the camera at the QR on the attendee&apos;s badge, pass or ticket email.</DialogDescription>
        </DialogHeader>
        <QRScanner active={open} onScanSuccess={(text: string) => void submit(text)} showUpload={false} />
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            last.current = { code: "", at: 0 };
            void submit(manual);
          }}
        >
          <input
            value={manual}
            onChange={(e) => setManual(e.target.value)}
            placeholder="Or type the pass / ticket code"
            aria-label="Pass or ticket code"
            className="h-9 flex-1 rounded-lg border border-gray-200 px-3 text-sm outline-none focus:border-gray-300 focus:ring-4 focus:ring-gray-100 dark:border-border dark:bg-card"
          />
          <Button type="submit" size="sm" disabled={busy || !manual.trim()}>
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Check in"}
          </Button>
        </form>
        {result ? <CheckInResultCard result={result} /> : null}
      </DialogContent>
    </Dialog>
  );
}

/** The private door-staff link: anyone with it can check guests in, no Pana login needed. */
export function DoorStaffLinkDialog({
  open,
  onOpenChange,
  workspaceId,
  eventId,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  eventId: string;
}) {
  const [settings, setSettings] = useState<HostingSettings | null>(null);
  const [rotating, setRotating] = useState(false);
  const [confirmRotate, setConfirmRotate] = useState(false);

  useEffect(() => {
    if (!open) {
      setConfirmRotate(false);
      return;
    }
    getHostingSettings(workspaceId, eventId)
      .then(setSettings)
      .catch(() => toast.error("Couldn't load the door-staff link."));
  }, [open, workspaceId, eventId]);

  const url = settings?.staff_checkin_url ?? "";

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(url);
      toast.success("Link copied");
    } catch {
      toast.error("Couldn't copy. Select the link and copy it.");
    }
  };

  const rotate = async () => {
    setRotating(true);
    try {
      setSettings(await regenerateCheckinCode(workspaceId, eventId));
      setConfirmRotate(false);
      toast.success("New link created. The old one no longer works.");
    } catch (err: unknown) {
      toast.error((err as Error)?.message || "Couldn't create a new link.");
    } finally {
      setRotating(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Door-staff check-in link</DialogTitle>
          <DialogDescription>
            Share this with the people on the door. It opens a scanner and guest list on any phone, with no Pana account
            needed. Anyone who has the link can check guests in, so only share it with your staff.
          </DialogDescription>
        </DialogHeader>
        {!settings ? (
          <div className="h-10 animate-pulse rounded-lg bg-gray-100 dark:bg-muted" />
        ) : (
          <div className="space-y-3">
            <div className="flex items-center gap-2 rounded-lg border border-gray-200 bg-gray-50 px-3 py-2 dark:border-border dark:bg-muted/30">
              <KeyRound className="h-4 w-4 shrink-0 text-gray-400" aria-hidden />
              <code className="min-w-0 flex-1 select-all truncate text-xs text-gray-800 dark:text-gray-200">{url}</code>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => void copy()}>
                <Copy className="mr-1.5 h-3.5 w-3.5" /> Copy link
              </Button>
              <Button size="sm" variant="outline" asChild>
                <a href={url} target="_blank" rel="noreferrer">
                  <ExternalLink className="mr-1.5 h-3.5 w-3.5" /> Open
                </a>
              </Button>
              {confirmRotate ? (
                <Button size="sm" variant="destructive" disabled={rotating} onClick={() => void rotate()}>
                  {rotating ? <Loader2 className="mr-1.5 h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="mr-1.5 h-3.5 w-3.5" />}
                  Yes, replace the link
                </Button>
              ) : (
                <Button size="sm" variant="ghost" onClick={() => setConfirmRotate(true)}>
                  <RefreshCw className="mr-1.5 h-3.5 w-3.5" /> New link
                </Button>
              )}
            </div>
            {confirmRotate ? (
              <p className="text-xs text-gray-500">
                The current link stops working straight away. Use this if it was shared with someone it shouldn&apos;t have been.
              </p>
            ) : null}
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}

