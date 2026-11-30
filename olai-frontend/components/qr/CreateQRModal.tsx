// @ts-nocheck
import { useEffect, useMemo, useState } from "react";
import type { ComponentType } from "react";
import Link from "next/link";
import { Info } from "lucide-react";
import { HiOutlinePaintBrush, HiOutlineQrCode } from "react-icons/hi2";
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
import { Switch } from "@/components/ui/switch";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import QrDesignStep from "@/components/qr/QrDesignStep";
import apiClient from "@/lib/apiClient";
import {
  DEFAULT_QR_CHANNEL_TYPE,
  QR_CHANNEL_TYPE_KEYS,
  QR_TYPE_CONFIG,
  defaultDestinationForType,
  type QRTypeKey,
} from "@/lib/qr-config";
import {
  DEFAULT_QR_DESIGN,
  type QrDesignConfig,
} from "@/lib/qr-design-config";
import { createEventQrCode, type QRCodeRecord } from "@/lib/qrCodesService";
import { listEventActivations } from "@/lib/eventActivationsService";
import { getPublicShareUrl } from "@/lib/publicShareUrl";
import { getTrackableQrShareUrl } from "@/lib/trackableQrUrl";
import { workspacePath } from "@/lib/workspacePath";
import { cn } from "@/lib/utils";
import useSWR from "swr";

type DestinationMode = "url" | "form";

type CreateQRModalProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  eventId: string;
  eventPublicUrl: string;
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
  initialActivationId?: string;
  initialLabel?: string;
  onCreated: (qr: QRCodeRecord) => void;
};

const STEPS = [
  { id: 0, label: "Details", icon: HiOutlineQrCode },
  { id: 1, label: "Design", icon: HiOutlinePaintBrush },
] as const;

function TypeSelectItem({ typeKey }: { typeKey: QRTypeKey }) {
  const cfg = QR_TYPE_CONFIG[typeKey];
  const Icon = cfg.icon as ComponentType<{ className?: string }>;
  return (
    <span className="flex items-center gap-2">
      <Icon className="h-4 w-4 text-gray-500" aria-hidden />
      {cfg.label}
    </span>
  );
}

function buildFormDestinationUrl(
  formId: string,
  eventId: string,
  workspaceSlug?: string | null,
  subdomainEnabled?: boolean,
  activationId?: string | null,
): string {
  const base = getPublicShareUrl({
    workspaceSlug,
    subdomainEnabled,
    type: "form",
    id: formId,
  });
  try {
    const url = new URL(base);
    if (eventId) url.searchParams.set("event_id", eventId);
    if (activationId) url.searchParams.set("activation_id", activationId);
    return url.toString();
  } catch {
    const sep = base.includes("?") ? "&" : "?";
    let built = `${base}${sep}event_id=${encodeURIComponent(eventId)}`;
    if (activationId) {
      built += `&activation_id=${encodeURIComponent(activationId)}`;
    }
    return built;
  }
}

export default function CreateQRModal({
  open,
  onOpenChange,
  workspaceId,
  eventId,
  eventPublicUrl,
  workspaceSlug,
  subdomainEnabled,
  initialActivationId = "",
  initialLabel = "",
  onCreated,
}: CreateQRModalProps) {
  const [step, setStep] = useState(0);
  const [type, setType] = useState<QRTypeKey>(DEFAULT_QR_CHANNEL_TYPE);
  const [customType, setCustomType] = useState("");
  const [label, setLabel] = useState("");
  const [destinationMode, setDestinationMode] =
    useState<DestinationMode>("url");
  const [destination, setDestination] = useState(eventPublicUrl);
  const [formId, setFormId] = useState("");
  const [gated, setGated] = useState(false);
  const [maxScans, setMaxScans] = useState("");
  const [expiresAt, setExpiresAt] = useState("");
  const [activationId, setActivationId] = useState("");
  const [design, setDesign] = useState<QrDesignConfig>({ ...DEFAULT_QR_DESIGN });
  const [saving, setSaving] = useState(false);

  const { data: activations = [] } = useSWR(
    open && workspaceId && eventId
      ? ["qr-create-activations", workspaceId, eventId]
      : null,
    () => listEventActivations(workspaceId, eventId),
  );

  const { data: formsRaw } = useSWR(
    open && workspaceId ? ["qr-create-forms", workspaceId] : null,
    () => apiClient.getForms(workspaceId),
  );

  const publishedForms = useMemo(() => {
    const formsList = Array.isArray(formsRaw)
      ? formsRaw
      : formsRaw?.results ?? [];
    const published = formsList.filter((f) => f.status === "published");
    const eventForms = published.filter((f) => f.module === "events");
    return (eventForms.length > 0 ? eventForms : published).map((f) => ({
      id: f.id,
      name: f.name || "Untitled form",
    }));
  }, [formsRaw]);

  useEffect(() => {
    if (!open) return;
    setStep(0);
    setType(DEFAULT_QR_CHANNEL_TYPE);
    setCustomType("");
    setDestinationMode("url");
    setDestination(eventPublicUrl);
    setFormId("");
    setGated(false);
    setMaxScans("");
    setExpiresAt("");
    setDesign({ ...DEFAULT_QR_DESIGN });
    setActivationId(initialActivationId || "");
    setLabel(initialLabel || "");
  }, [open, eventPublicUrl, initialActivationId, initialLabel]);

  useEffect(() => {
    if (!open || destinationMode !== "url") return;
    setDestination(defaultDestinationForType(type, eventPublicUrl));
  }, [open, type, eventPublicUrl, destinationMode]);

  useEffect(() => {
    if (!open || destinationMode !== "form" || !formId) return;
    setDestination(
      buildFormDestinationUrl(
        formId,
        eventId,
        workspaceSlug,
        subdomainEnabled,
        activationId || null,
      ),
    );
  }, [
    open,
    destinationMode,
    formId,
    eventId,
    workspaceSlug,
    subdomainEnabled,
    activationId,
  ]);

  const selectedCfg = QR_TYPE_CONFIG[type];
  const SelectedIcon = selectedCfg?.icon as ComponentType<{ className?: string }>;

  const designPreviewUrl = getTrackableQrShareUrl({
    slug: "preview",
    workspaceSlug,
    subdomainEnabled,
  });

  const formsSettingsHref = workspacePath(workspaceId, "/settings/forms");

  const onActivationChange = (value: string) => {
    const nextId = value === "none" ? "" : value;
    setActivationId(nextId);
    if (!nextId || label.trim()) return;
    const row = activations.find((a) => a.id === nextId);
    if (row?.name) setLabel(row.name);
  };

  const onFormChange = (value: string) => {
    setFormId(value);
    setDestination(
      buildFormDestinationUrl(
        value,
        eventId,
        workspaceSlug,
        subdomainEnabled,
      ),
    );
  };

  const validateDetails = () => {
    if (!label.trim()) {
      toast.error("Label is required");
      return false;
    }
    if (type === "CUSTOM" && !customType.trim()) {
      toast.error("Custom channel name is required");
      return false;
    }
    if (destinationMode === "form" && !formId) {
      toast.error("Select a form");
      return false;
    }
    if (!destination.trim()) {
      toast.error(
        destinationMode === "form"
          ? "Select a form"
          : "Destination URL is required",
      );
      return false;
    }
    return true;
  };

  const goNext = () => {
    if (!validateDetails()) return;
    setStep(1);
  };

  const submit = async () => {
    if (!validateDetails()) {
      setStep(0);
      return;
    }
    setSaving(true);
    try {
      const payload: Record<string, unknown> = {
        type,
        label: label.trim(),
        destination: destination.trim(),
        gated,
        design_config: design,
      };
      if (type === "CUSTOM") {
        payload.custom_type = customType.trim();
      }
      if (maxScans) payload.max_scans = parseInt(maxScans, 10);
      if (expiresAt) payload.expires_at = new Date(expiresAt).toISOString();
      if (activationId) payload.activation = activationId;
      const created = await createEventQrCode(workspaceId, eventId, payload);
      onCreated(created);
      toast.success("QR code created");
      onOpenChange(false);
    } catch (e: any) {
      toast.error(e?.message || "Failed to create QR code");
    }
    setSaving(false);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        aria-describedby={undefined}
        className={cn(
          "flex max-h-[92vh] flex-col gap-0 overflow-hidden p-0 [&>button]:z-10",
          step === 0 ? "sm:max-w-lg" : "sm:max-w-4xl",
        )}
      >
        <DialogHeader className="shrink-0 border-b border-gray-100 px-6 py-4">
          <DialogTitle className="text-base font-semibold">
            Create QR code
          </DialogTitle>
        </DialogHeader>

        <div className="shrink-0 border-b border-gray-100 px-6">
          <div className="flex gap-0.5 py-2">
            {STEPS.map((s) => {
              const Icon = s.icon;
              const isActive = step === s.id;
              const isDone = step > s.id;
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    if (s.id === 1 && !validateDetails()) return;
                    setStep(s.id);
                  }}
                  className={cn(
                    "flex items-center gap-2 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-gray-100 text-gray-900"
                      : isDone
                        ? "text-gray-700 hover:bg-gray-50"
                        : "text-gray-400 hover:bg-gray-50",
                  )}
                >
                  <Icon className="h-4 w-4 shrink-0" aria-hidden />
                  {s.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto px-6 py-5">
          {step === 0 ? (
            <div className="space-y-5">
              <div>
                <Label>
                  Activity{" "}
                  <span className="text-xs font-normal text-gray-500">
                    (optional)
                  </span>
                </Label>
                <Select
                  value={activationId || "none"}
                  onValueChange={onActivationChange}
                >
                  <SelectTrigger className="mt-1.5">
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
                  Attribute scans and leads to a booth, dinner, or other event
                  activity.
                  {activations.length === 0
                    ? " Add activities from the Activities tab first."
                    : ""}
                </p>
              </div>

              <div>
                <Label>Label</Label>
                <Input
                  className="mt-1.5"
                  value={label}
                  onChange={(e) => setLabel(e.target.value)}
                  placeholder="Coffee shop QR — Hall A"
                />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div
                  className={type === "CUSTOM" ? "sm:col-span-1" : "sm:col-span-2"}
                >
                  <Label>Channel</Label>
                  <Select
                    value={type}
                    onValueChange={(v) => setType(v as QRTypeKey)}
                  >
                    <SelectTrigger className="mt-1.5">
                      <SelectValue>
                        <span className="flex items-center gap-2">
                          {SelectedIcon ? (
                            <SelectedIcon className="h-4 w-4 text-gray-500" />
                          ) : null}
                          {type === "CUSTOM" && customType.trim()
                            ? customType.trim()
                            : selectedCfg?.label}
                        </span>
                      </SelectValue>
                    </SelectTrigger>
                    <SelectContent>
                      {QR_CHANNEL_TYPE_KEYS.map((key) => (
                        <SelectItem key={key} value={key}>
                          <TypeSelectItem typeKey={key} />
                        </SelectItem>
                      ))}
                      <SelectItem value="CUSTOM">
                        <TypeSelectItem typeKey="CUSTOM" />
                      </SelectItem>
                    </SelectContent>
                  </Select>
                  <p className="mt-1.5 text-xs text-gray-500">
                    How this QR is used (registration, badge, networking) — not
                    the physical touchpoint. Use Activity for that.
                  </p>
                </div>
                {type === "CUSTOM" ? (
                  <div>
                    <Label>Custom channel</Label>
                    <Input
                      className="mt-1.5"
                      value={customType}
                      onChange={(e) => setCustomType(e.target.value)}
                      placeholder="e.g. Feedback form"
                    />
                  </div>
                ) : null}
              </div>

              <div>
                <Label>Destination</Label>
                <div className="mt-1.5 flex gap-1 rounded-lg border border-gray-200 bg-gray-50 p-1">
                  <button
                    type="button"
                    onClick={() => {
                      setDestinationMode("url");
                      setFormId("");
                      setDestination(
                        defaultDestinationForType(type, eventPublicUrl),
                      );
                    }}
                    className={cn(
                      "flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                      destinationMode === "url"
                        ? "bg-white text-gray-900 shadow-sm"
                        : "text-gray-500 hover:text-gray-700",
                    )}
                  >
                    Custom URL
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setDestinationMode("form");
                      setDestination("");
                    }}
                    className={cn(
                      "flex-1 rounded-md px-3 py-1.5 text-sm font-medium transition-colors",
                      destinationMode === "form"
                        ? "bg-white text-gray-900 shadow-sm"
                        : "text-gray-500 hover:text-gray-700",
                    )}
                  >
                    Form
                  </button>
                </div>

                {destinationMode === "url" ? (
                  <Input
                    className="mt-2 font-mono text-xs"
                    value={destination}
                    onChange={(e) => setDestination(e.target.value)}
                    placeholder="https://…"
                  />
                ) : (
                  <div className="mt-2 space-y-2">
                    {publishedForms.length > 0 ? (
                      <Select value={formId || undefined} onValueChange={onFormChange}>
                        <SelectTrigger>
                          <SelectValue placeholder="Select a published form" />
                        </SelectTrigger>
                        <SelectContent>
                          {publishedForms.map((f) => (
                            <SelectItem key={f.id} value={f.id}>
                              {f.name}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                    ) : (
                      <p className="rounded-md border border-dashed border-gray-200 bg-gray-50 px-3 py-3 text-xs text-gray-500">
                        No published forms yet.
                      </p>
                    )}
                    <p className="text-xs text-gray-500">
                      Link a form for lead capture, or{" "}
                      <Link
                        href={formsSettingsHref}
                        className="font-medium text-blue-600 hover:underline"
                        target="_blank"
                        rel="noreferrer"
                      >
                        create a form in Settings
                      </Link>
                      .
                    </p>
                  </div>
                )}
              </div>

              <div className="flex items-center justify-between gap-3 rounded-lg border border-gray-100 bg-gray-50/80 px-4 py-3">
                <div className="flex items-center gap-1.5">
                  <Label className="text-gray-900">Gated</Label>
                  <TooltipProvider delayDuration={200}>
                    <Tooltip>
                      <TooltipTrigger asChild>
                        <button
                          type="button"
                          className="inline-flex shrink-0 rounded-sm text-gray-400 transition-colors hover:text-gray-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-gray-300"
                          aria-label="About gated QR codes"
                        >
                          <Info className="h-3.5 w-3.5" aria-hidden />
                        </button>
                      </TooltipTrigger>
                      <TooltipContent
                        side="top"
                        align="start"
                        className="max-w-xs text-xs leading-relaxed"
                      >
                        When enabled, visitors enter their email before reaching
                        the destination URL. Each submission creates a lead in
                        your workspace.
                      </TooltipContent>
                    </Tooltip>
                  </TooltipProvider>
                </div>
                <Switch checked={gated} onCheckedChange={setGated} />
              </div>

              <div className="grid gap-4 sm:grid-cols-2">
                <div>
                  <Label>Max scans</Label>
                  <Input
                    className="mt-1.5"
                    type="number"
                    min={1}
                    value={maxScans}
                    onChange={(e) => setMaxScans(e.target.value)}
                    placeholder="Unlimited"
                  />
                </div>
                <div>
                  <Label>Expires</Label>
                  <Input
                    className="mt-1.5"
                    type="datetime-local"
                    value={expiresAt}
                    onChange={(e) => setExpiresAt(e.target.value)}
                  />
                </div>
              </div>
            </div>
          ) : (
            <QrDesignStep
              previewUrl={designPreviewUrl}
              design={design}
              onChange={setDesign}
            />
          )}
        </div>

        <DialogFooter className="shrink-0 border-t border-gray-100 bg-white px-6 py-4">
          <Button variant="outline" onClick={() => onOpenChange(false)}>
            Cancel
          </Button>
          {step === 0 ? (
            <Button onClick={goNext}>Next</Button>
          ) : (
            <>
              <Button variant="outline" onClick={() => setStep(0)}>
                Back
              </Button>
              <Button onClick={() => void submit()} disabled={saving}>
                {saving ? "Creating…" : "Create"}
              </Button>
            </>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
