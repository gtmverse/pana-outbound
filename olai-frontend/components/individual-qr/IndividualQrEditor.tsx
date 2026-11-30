import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/router";
import {
  AppWindow,
  ArrowLeft,
  Contact,
  Download,
  FileText,
  Globe,
  IdCard,
  Images,
  Link2,
  Loader2,
  Mail,
  MessageCircle,
  MessageSquare,
  Phone,
  QrCode,
  Share2,
  Type,
  Video,
  Wifi,
  type LucideIcon,
} from "lucide-react";
import toast from "react-hot-toast";
import { IndividualQrAnalytics } from "@/components/individual-qr/IndividualQrAnalytics";
import { IndividualQrContentPanel } from "@/components/individual-qr/IndividualQrContentPanel";
import { IndividualQrDesignPanel } from "@/components/individual-qr/IndividualQrDesignPanel";
import { IndividualQrPhonePreview } from "@/components/individual-qr/IndividualQrPhonePreview";
import { IndividualQrPreview } from "@/components/individual-qr/IndividualQrPreview";
import { IndividualQrShareDialog } from "@/components/individual-qr/IndividualQrShareDialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import apiClient from "@/lib/apiClient";
import { renderIndividualQrPng } from "@/lib/individualQrDownload";
import { uploadIndividualQrFile } from "@/lib/individualQrUpload";
import {
  DYNAMIC_QR_TYPES,
  STATIC_QR_TYPES,
  absoluteHttpUrl,
  buildQrPayload,
  defaultDesign,
  qrContentError,
  emptyFields,
  hostedContent,
  hostedQrUrl,
  hostKind,
  loadIndividualQrs,
  normalizeStoredQr,
  saveIndividualQr,
  typeNeedsHost,
  type IndividualQrDesign,
  type IndividualQrFields,
  type IndividualQrType,
  type StoredIndividualQr,
} from "@/lib/individualQr";
import { downloadBlob } from "@/lib/virtualBackgroundDownload";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";

export function IndividualQrEditor({
  workspaceId,
  qrId,
}: {
  workspaceId: string;
  qrId?: string;
}) {
  const router = useRouter();
  const publicOrigin = usePublicSiteOrigin();
  const [recordId, setRecordId] = useState(qrId || "");
  const [createdAt, setCreatedAt] = useState("");
  const [title, setTitle] = useState("QR code");
  const [type, setType] = useState<IndividualQrType | null>(null);
  const [fields, setFields] = useState<IndividualQrFields>(emptyFields);
  const [design, setDesign] = useState<IndividualQrDesign>(defaultDesign);
  const [step, setStep] = useState(0);
  const [showAnalytics, setShowAnalytics] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  useEffect(() => {
    if (!qrId) {
      setHydrated(true);
      return;
    }
    const found = loadIndividualQrs(workspaceId).find((row) => row.id === qrId);
    if (found) {
      const item = normalizeStoredQr(found);
      setRecordId(item.id);
      setCreatedAt(item.createdAt);
      setTitle(item.title || "QR code");
      setType(item.type);
      setFields(item.fields);
      setDesign(item.design);
      setStep(1);
    }
    setHydrated(true);
  }, [workspaceId, qrId]);

  const payload = useMemo(
    () => (type ? buildQrPayload(type, fields, publicOrigin) : ""),
    [type, fields, publicOrigin],
  );

  async function persist(): Promise<StoredIndividualQr> {
    if (!type) throw new Error("Choose a QR type");
    if (!buildQrPayload(type, fields, "")) throw new Error(qrContentError(type));

    let nextFields = fields;
    const kind = hostKind(type);
    if (kind) {
      const saved = (await apiClient.post(
        `/v1/users/workspaces/${workspaceId}/individual-qr/`,
        {
          kind,
          slug: fields.hostedSlug || undefined,
          title: title.trim() || "QR code",
          fileUrl: fields.fileUrl,
          fileName: fields.fileName,
          links: fields.links
            .map((row) => ({ label: row.label.trim(), url: absoluteHttpUrl(row.url) }))
            .filter((row) => row.url),
          content: hostedContent(type, fields),
          trackGps: design.trackGps,
        },
      )) as { slug: string };
      nextFields = { ...fields, hostedSlug: saved.slug };
      setFields(nextFields);
    } else if (fields.hostedSlug) {
      await apiClient
        .delete(`/v1/users/workspaces/${workspaceId}/individual-qr/${fields.hostedSlug}/`)
        .catch(() => undefined);
      nextFields = { ...fields, hostedSlug: "" };
      setFields(nextFields);
    }

    const value = buildQrPayload(type as IndividualQrType, nextFields, publicOrigin);
    if (!value) throw new Error(qrContentError(type));

    const now = new Date().toISOString();
    const item: StoredIndividualQr = {
      id: recordId || crypto.randomUUID(),
      title: title.trim() || "QR code",
      type,
      fields: nextFields,
      design,
      createdAt: createdAt || now,
      updatedAt: now,
    };
    saveIndividualQr(workspaceId, item);
    setRecordId(item.id);
    setCreatedAt(item.createdAt);
    return item;
  }

  async function onSave() {
    setSaving(true);
    try {
      await persist();
      toast.success("QR code saved");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save");
    } finally {
      setSaving(false);
    }
  }

  async function onDownload() {
    setDownloading(true);
    try {
      const item = await persist();
      const value = buildQrPayload(item.type, item.fields, publicOrigin);
      const blob = await renderIndividualQrPng(value, item.design);
      const name = (item.title || "qr-code").replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "");
      downloadBlob(blob, `${name || "qr-code"}.png`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not download");
    } finally {
      setDownloading(false);
    }
  }

  async function onUpload(file: File, target: "file" | "image" | "video") {
    setUploading(true);
    try {
      const url = await uploadIndividualQrFile(workspaceId, file);
      setFields((current) => {
        if (target === "image") {
          return { ...current, images: [...current.images, { id: crypto.randomUUID(), url, name: file.name }] };
        }
        if (target === "video") return { ...current, videoUrl: url };
        return { ...current, fileUrl: url, fileName: file.name };
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  if (!hydrated) return null;

  return (
    <div className="flex h-full min-h-0 w-full flex-1 flex-col bg-white">
      <header className="grid h-14 shrink-0 grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-3 border-b border-gray-200 px-3">
        <div className="flex min-w-0 items-center gap-1">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            aria-label="Back"
            onClick={() => router.push(workspacePath(workspaceId, "/qr-code"))}
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="QR code"
            aria-label="Title"
            className="h-9 max-w-sm border-transparent bg-transparent px-2 text-sm font-semibold shadow-none focus-visible:border-gray-200 focus-visible:bg-white focus-visible:ring-0"
          />
        </div>
        <div className="flex items-center gap-1">
          {(
            [
              { id: 0, label: "Type of QR" },
              { id: 1, label: "Content" },
              { id: 2, label: "QR design" },
            ] as const
          ).map((tab) => {
            const active = !showAnalytics && step === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => {
                  if (tab.id !== 0 && !type) return;
                  setShowAnalytics(false);
                  setStep(tab.id);
                }}
                className={cn(
                  "rounded-lg px-3 py-1.5 text-sm font-medium",
                  active ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-100",
                  tab.id !== 0 && !type ? "cursor-default text-gray-300 hover:bg-transparent" : "",
                )}
              >
                {tab.label}
              </button>
            );
          })}
          <button
            type="button"
            onClick={() => setShowAnalytics(true)}
            className={cn(
              "rounded-lg px-3 py-1.5 text-sm font-medium",
              showAnalytics ? "bg-gray-900 text-white" : "text-gray-600 hover:bg-gray-100",
            )}
          >
            Analytics
          </button>
        </div>
        <div className="flex shrink-0 items-center justify-end gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={!payload}
            onClick={() => setShareOpen(true)}
          >
            <Share2 className="mr-1.5 h-4 w-4" />
            Share
          </Button>
          <Button type="button" size="sm" variant="outline" disabled={downloading || saving} onClick={() => void onDownload()}>
            {downloading ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : <Download className="mr-1.5 h-4 w-4" />}
            Download
          </Button>
          <Button type="button" size="sm" disabled={saving || downloading} onClick={() => void onSave()}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Save
          </Button>
        </div>
      </header>

      <IndividualQrShareDialog
        open={shareOpen}
        onOpenChange={setShareOpen}
        title={title}
        value={payload}
        design={design}
        workspaceId={workspaceId}
        qrUrl={fields.hostedSlug ? hostedQrUrl(publicOrigin, fields.hostedSlug) : ""}
      />
      {showAnalytics ? (
        <div className="min-h-0 flex-1">
          <IndividualQrAnalytics
            workspaceId={workspaceId}
            slug={fields.hostedSlug}
            hosted={Boolean(type && typeNeedsHost(type))}
          />
        </div>
      ) : (
      <div className="flex min-h-0 flex-1 flex-col overflow-hidden lg:flex-row">
        <aside className="min-h-0 w-full overflow-y-auto border-gray-200 px-6 py-6 lg:w-[560px] lg:min-w-[560px] lg:border-r">
          {step === 0 ? (
            <div className="space-y-8">
              <div>
                <h2 className="text-lg font-semibold text-gray-900">Select a QR type</h2>
                <p className="mt-3 text-sm font-medium text-gray-900">
                  Dynamic QR <span className="ml-1 rounded bg-emerald-100 px-1.5 py-0.5 text-[11px] font-semibold text-emerald-700">with tracking</span>
                </p>
                <p className="mt-1 text-xs text-gray-500">Update the content later. The printed code stays the same.</p>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {DYNAMIC_QR_TYPES.map((item) => (
                    <TypeCard key={item.id} item={item} selected={type === item.id} onClick={() => setType(item.id)} />
                  ))}
                </div>
              </div>
              <div>
                <p className="text-sm font-medium text-gray-900">
                  Static QR <span className="ml-1 rounded bg-orange-100 px-1.5 py-0.5 text-[11px] font-semibold text-orange-700">no tracking</span>
                </p>
                <p className="mt-1 text-xs text-gray-500">The data is stored in the image. Changing it means a new download.</p>
                <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">
                  {STATIC_QR_TYPES.map((item) => (
                    <TypeCard key={item.id} item={item} selected={type === item.id} onClick={() => setType(item.id)} />
                  ))}
                </div>
              </div>
            </div>
          ) : null}
          {step === 1 && type ? (
            <IndividualQrContentPanel
              type={type}
              title={title}
              fields={fields}
              uploading={uploading}
              onTitle={setTitle}
              onFields={(patch) => setFields((current) => ({ ...current, ...patch }))}
              onUpload={(file, target) => void onUpload(file, target)}
            />
          ) : null}
          {step === 2 ? (
            <IndividualQrDesignPanel
              design={design}
              previewValue={payload}
              onChange={setDesign}
            />
          ) : null}
        </aside>
        <div className="relative min-h-[420px] flex-1 bg-gray-100 lg:min-h-0">
          {step === 2 ? (
            <div className="flex h-full items-center justify-center overflow-auto p-6">
              <IndividualQrPreview value={payload} design={design} size={220} />
            </div>
          ) : (
            <IndividualQrPhonePreview type={type} title={title} fields={fields} />
          )}
        </div>
      </div>
      )}
    </div>
  );
}

const TYPE_ICONS: Record<string, LucideIcon> = {
  website: Globe,
  file: FileText,
  images: Images,
  "vcard-plus": Contact,
  video: Video,
  "multi-url": Link2,
  socials: Share2,
  app: AppWindow,
  text: Type,
  vcard: IdCard,
  url: Link2,
  whatsapp: MessageCircle,
  wifi: Wifi,
  email: Mail,
  sms: MessageSquare,
  phone: Phone,
};

function TypeCard({
  item,
  selected,
  onClick,
}: {
  item: { id: string; label: string; hint: string };
  selected: boolean;
  onClick: () => void;
}) {
  const Icon = TYPE_ICONS[item.id] || QrCode;
  return (
    <button
      type="button"
      onClick={onClick}
      className={cn(
        "flex items-center gap-3 rounded-xl border px-3 py-3 text-left",
        selected ? "border-blue-500 bg-blue-50" : "border-gray-200 bg-white hover:border-gray-300",
      )}
    >
      <span className="grid h-10 w-10 shrink-0 place-items-center rounded-lg bg-blue-50 text-blue-600">
        <Icon className="h-5 w-5" />
      </span>
      <span>
        <span className="block text-sm font-medium text-gray-900">{item.label}</span>
        <span className="block text-xs text-gray-500">{item.hint}</span>
      </span>
    </button>
  );
}
