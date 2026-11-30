// @ts-nocheck
import { useCallback, useEffect, useRef, useState } from "react";
import toast from "react-hot-toast";

import QRScanner from "@/components/qr/QRScanner";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { parseBadgeSlug } from "@/lib/parseBadgeSlug";
import { lookupBadgeLead, qrCheckin } from "@/lib/qrCodesService";

type Attendee = {
  lead_id: string;
  name: string;
  company: string;
  tier?: string;
  checked_in?: boolean;
  just_checked_in?: boolean;
};

type StaffScannerDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  eventId: string;
};

export default function StaffScannerDialog({
  open,
  onOpenChange,
  workspaceId,
  eventId,
}: StaffScannerDialogProps) {
  const [attendee, setAttendee] = useState<Attendee | null>(null);
  const [busy, setBusy] = useState(false);
  const pendingRef = useRef<{ eventId: string; slug: string; at: number }[]>(
    [],
  );
  const lastScanRef = useRef<{ key: string; at: number }>({ key: "", at: 0 });

  useEffect(() => {
    if (!open) {
      setAttendee(null);
      setBusy(false);
      lastScanRef.current = { key: "", at: 0 };
    }
  }, [open]);

  const resolveScan = useCallback(
    async (text: string) => {
      if (!workspaceId || !eventId) return;
      const parsed = parseBadgeSlug(text, eventId);
      if (!parsed) {
        toast.error("Could not read badge code");
        return;
      }
      if (parsed.eventId !== eventId) {
        toast.error("This pass is for a different event");
        return;
      }

      const scanKey = `${parsed.eventId}:${parsed.leadSlug}`;
      const now = Date.now();
      if (
        lastScanRef.current.key === scanKey &&
        now - lastScanRef.current.at < 2500
      ) {
        return;
      }
      lastScanRef.current = { key: scanKey, at: now };

      try {
        const data = await lookupBadgeLead(workspaceId, {
          event_id: parsed.eventId,
          slug: parsed.leadSlug,
        });
        const found = {
          lead_id: data.lead_id,
          name: data.name || "Guest",
          company: data.company || "",
          tier: data.tier,
          checked_in: Boolean(data.checked_in),
        };
        if (found.checked_in) {
          setAttendee(found);
          toast(`${found.name} is already checked in`);
          return;
        }
        // Scanning a pass checks the attendee in straight away.
        try {
          const result = await qrCheckin(workspaceId, {
            lead_id: found.lead_id,
            action: "checkin",
          });
          setAttendee({ ...found, checked_in: true, just_checked_in: !result?.already_checked_in });
          toast.success(
            result?.already_checked_in
              ? `${found.name} is already checked in`
              : `${found.name} checked in`,
          );
        } catch {
          setAttendee(found);
          toast.error("Check-in failed — try the Check in button");
        }
      } catch {
        if (!navigator.onLine) {
          pendingRef.current.push({
            eventId: parsed.eventId,
            slug: parsed.leadSlug,
            at: Date.now(),
          });
          toast("Offline — queued for sync");
          return;
        }
        toast.error("Attendee not found");
      }
    },
    [workspaceId, eventId],
  );

  const checkin = async (action: "checkin" | "add_lead") => {
    if (!attendee || !workspaceId) return;
    setBusy(true);
    try {
      const result = await qrCheckin(workspaceId, {
        lead_id: attendee.lead_id,
        action,
      });
      if (action === "checkin") {
        toast.success(
          result?.already_checked_in
            ? "Already checked in"
            : "Checked in",
        );
      } else {
        toast.success("Lead added");
      }
      setAttendee(null);
      lastScanRef.current = { key: "", at: 0 };
    } catch {
      toast.error("Check-in failed");
    }
    setBusy(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className="flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-lg [&>button]:z-10"
      >
        <DialogHeader className="shrink-0 border-b border-gray-100 px-6 py-4">
          <DialogTitle className="text-base font-semibold">Staff scanner</DialogTitle>
        </DialogHeader>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {open ? (
            <QRScanner active={open} onScanSuccess={(t) => void resolveScan(t)} showUpload />
          ) : null}

          {attendee ? (
            <div className="mt-5 rounded-xl border border-gray-200 bg-white p-4 shadow-sm">
              <p className="text-base font-semibold text-gray-900">{attendee.name}</p>
              {attendee.company ? (
                <p className="text-sm text-gray-600">{attendee.company}</p>
              ) : null}
              {attendee.tier ? (
                <p className="mt-1 text-xs font-medium text-purple-700">
                  Tier: {attendee.tier}
                </p>
              ) : null}
              {attendee.checked_in ? (
                <span className="mt-2 inline-flex rounded-full bg-emerald-50 px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide text-emerald-700">
                  {attendee.just_checked_in ? "Checked in" : "Already checked in"}
                </span>
              ) : null}
              <div className="mt-4 flex flex-wrap gap-2">
                {attendee.checked_in ? null : (
                  <Button disabled={busy} size="sm" onClick={() => void checkin("checkin")}>
                    Check in
                  </Button>
                )}
                <Button
                  variant="outline"
                  size="sm"
                  disabled={busy}
                  onClick={() => void checkin("add_lead")}
                >
                  Add as lead
                </Button>
              </div>
            </div>
          ) : null}
        </div>

        <DialogFooter className="shrink-0 border-t border-gray-100 bg-white px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Close
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
