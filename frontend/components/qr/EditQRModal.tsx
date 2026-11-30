// @ts-nocheck
import { useEffect, useRef, useState } from "react";
import type { ComponentType } from "react";
import toast from "react-hot-toast";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import QrDesignStep from "@/components/qr/QrDesignStep";
import QrEditHistory from "@/components/qr/QrEditHistory";
import { getQrTypeVisual } from "@/lib/qr-config";
import {
  DEFAULT_QR_DESIGN,
  normalizeQrDesign,
  type QrDesignConfig,
} from "@/lib/qr-design-config";
import {
  getQrCode,
  mergeQrCodeRecord,
  updateQrCode,
  type QRCodeRecord,
} from "@/lib/qrCodesService";
import { listEventActivations } from "@/lib/eventActivationsService";
import { cn } from "@/lib/utils";
import useSWR from "swr";

type EditTab = "details" | "design" | "history";

const EDIT_TABS: { value: EditTab; label: string }[] = [
  { value: "details", label: "Details" },
  { value: "design", label: "Design" },
  { value: "history", label: "History" },
];

type EditQRModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  qrCode: QRCodeRecord | null;
  publicUrl: string;
  onUpdated: (qr: QRCodeRecord) => void;
};

export default function EditQRModal({
  open,
  onOpenChange,
  workspaceId,
  qrCode,
  publicUrl,
  onUpdated,
}: EditQRModalProps) {
  const [activeTab, setActiveTab] = useState<EditTab>("details");
  const [label, setLabel] = useState("");
  const [destination, setDestination] = useState("");
  const [activationId, setActivationId] = useState("");
  const [design, setDesign] = useState<QrDesignConfig>({ ...DEFAULT_QR_DESIGN });
  const [saving, setSaving] = useState(false);
  const formDirtyRef = useRef(false);

  const eventId = qrCode?.event_id;
  const { data: activations = [] } = useSWR(
    open && workspaceId && eventId
      ? ["qr-edit-activations", workspaceId, eventId]
      : null,
    () => listEventActivations(workspaceId, eventId),
  );

  const applyForm = (record: QRCodeRecord) => {
    setLabel(record.label);
    setDestination(record.destination || "");
    setActivationId(record.activation ? String(record.activation) : "");
    setDesign(normalizeQrDesign(record.design_config));
  };

  useEffect(() => {
    if (!open || !qrCode?.id) return;

    setActiveTab("details");
    formDirtyRef.current = false;
    applyForm(qrCode);

    let cancelled = false;
    void getQrCode(workspaceId, qrCode.id)
      .then((fresh) => {
        if (!cancelled && !formDirtyRef.current) {
          applyForm(fresh);
        }
      })
      .catch(() => {});

    return () => {
      cancelled = true;
    };
  }, [open, qrCode?.id, workspaceId]);

  if (!qrCode) return null;

  const cfg = getQrTypeVisual(qrCode.type, qrCode.custom_type);
  const TypeIcon = cfg.icon as ComponentType<{ className?: string; style?: React.CSSProperties }>;

  const markDirty = () => {
    formDirtyRef.current = true;
  };

  const submit = async () => {
    if (!label.trim()) {
      toast.error("Label is required");
      return;
    }
    if (!destination.trim()) {
      toast.error("Destination URL is required");
      return;
    }
    setSaving(true);
    try {
      const payload = {
        label: label.trim(),
        destination: destination.trim(),
        design_config: design,
        activation: activationId || null,
      };
      const updated = await updateQrCode(workspaceId, qrCode.id, payload);
      const merged = mergeQrCodeRecord(qrCode, {
        ...payload,
        ...updated,
      });
      onUpdated(merged);
      formDirtyRef.current = false;
      toast.success("QR code updated");
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message || "Failed to update QR code");
    }
    setSaving(false);
  };

  const onReverted = (updated: QRCodeRecord) => {
    const merged = mergeQrCodeRecord(qrCode, updated);
    onUpdated(merged);
    formDirtyRef.current = false;
    applyForm(merged);
    setActiveTab("details");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[min(92vh,880px)] max-h-[92vh] flex-col gap-0 overflow-hidden p-0 sm:max-w-4xl [&>button]:z-10">
        <DialogHeader className="shrink-0 border-b border-gray-100 px-6 py-4">
          <DialogTitle className="text-base font-semibold">Edit QR code</DialogTitle>
          <div className="mt-2 flex flex-wrap items-center gap-2">
            <span
              className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
              style={{ background: cfg.bg, color: cfg.color }}
            >
              <TypeIcon className="h-3 w-3" aria-hidden />
              {cfg.label}
            </span>
            <span className="font-mono text-xs text-gray-500">/qr/{qrCode.slug}</span>
          </div>
        </DialogHeader>

        <div className="shrink-0 border-b border-gray-100 px-6">
          <div className="flex flex-wrap gap-0.5 py-2">
            {EDIT_TABS.map((tab) => (
              <button
                key={tab.value}
                type="button"
                onClick={() => setActiveTab(tab.value)}
                className={cn(
                  "rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                  activeTab === tab.value
                    ? "bg-gray-100 text-gray-900"
                    : "text-gray-500 hover:bg-gray-50",
                )}
              >
                {tab.label}
              </button>
            ))}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {activeTab === "details" ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <div>
                <Label>Label</Label>
                <Input
                  className="mt-1"
                  value={label}
                  onChange={(e) => {
                    markDirty();
                    setLabel(e.target.value);
                  }}
                />
              </div>
              <div>
                <Label>
                  Activity{" "}
                  <span className="text-xs font-normal text-gray-500">
                    (optional)
                  </span>
                </Label>
                <Select
                  value={activationId || "none"}
                  onValueChange={(v) => {
                    markDirty();
                    setActivationId(v === "none" ? "" : v);
                  }}
                >
                  <SelectTrigger className="mt-1">
                    <SelectValue placeholder="Link to activity" />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="none">No activity</SelectItem>
                    {activations.map((row) => (
                      <SelectItem key={row.id} value={row.id}>
                        {row.name}
                        {row.touchpoint_type_name
                          ? ` · ${row.touchpoint_type_name}`
                          : ""}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
                <p className="mt-1.5 text-xs text-gray-500">
                  Attribute scans and leads to a booth, dinner, or other
                  activity.
                </p>
              </div>
              <div className="sm:col-span-2">
                <Label>Destination URL</Label>
                <Input
                  className="mt-1 font-mono text-xs"
                  value={destination}
                  onChange={(e) => {
                    markDirty();
                    setDestination(e.target.value);
                  }}
                  placeholder="https://…"
                />
                <p className="mt-1.5 text-xs text-gray-500">
                  Where users go after scanning. Channel and scan link (/qr/
                  {qrCode.slug}) stay fixed.
                </p>
              </div>
            </div>
          ) : null}

          {activeTab === "design" ? (
            <QrDesignStep
              previewUrl={publicUrl}
              design={design}
              onChange={(next) => {
                markDirty();
                setDesign(next);
              }}
            />
          ) : null}

          {activeTab === "history" ? (
            <QrEditHistory
              workspaceId={workspaceId}
              qrCode={qrCode}
              embedded
              onReverted={onReverted}
            />
          ) : null}
        </div>

        <DialogFooter className="shrink-0 border-t border-gray-100 bg-white px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          <Button onClick={() => void submit()} disabled={saving}>
            {saving ? "Saving…" : "Save changes"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
