import { useState, useRef, useMemo } from "react";
import { withQrSource } from "@/lib/publicCardTracking";
import * as Tabs from "@radix-ui/react-tabs";
import { QRCodeCanvas } from "qrcode.react";
import {
  Minus,
  Plus,
} from "lucide-react";
import toast from "react-hot-toast";
import {
  BusinessCard,
  BusinessCardConfiguration,
  BusinessCardTemplate,
  CardColors,
} from "./types";
import { DEFAULT_COLORS } from "./color-palettes";
import BusinessCardPreview from "./BusinessCardPreview";
import {
  downloadBlob,
  renderVirtualBackgroundPng,
  type VbQrCorner,
} from "@/lib/virtualBackgroundDownload";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import { getPublicShareUrl } from "@/lib/publicShareUrl";
import VirtualBackgroundPreview, {
  type VbQrPreset,
} from "./VirtualBackgroundPreview";

export type VirtualBackgroundState = {
  customBgDataUrl: string | null;
  onCustomBgDataUrlChange: (v: string | null) => void;
  /** Pending upload for template save; cleared when image removed or after upload. */
  customBgFile: File | null;
  onCustomBgFileChange: (f: File | null) => void;
  qrPreset: VbQrPreset;
  onQrPresetChange: (v: VbQrPreset) => void;
  showQr: boolean;
  onShowQrChange: (v: boolean) => void;
  qrScale: number;
  onQrScaleChange: (v: number) => void;
  qrPosition: VbQrCorner;
  onQrPositionChange: (v: VbQrCorner) => void;
  showCenterLogo: boolean;
  onShowCenterLogoChange: (v: boolean) => void;
};

export type { VbQrCorner };

interface ShareTabProps {
  form: BusinessCard;
  workspaceId?: string;
  workspaceLogoUrl?: string;
  /** Workspace template sample logos — merged into preview when card fields are empty. */
  workspaceTemplate?: Pick<
    BusinessCardConfiguration,
    "sample_company_logo_url" | "sample_badge_logo_url"
  >;
  template?: BusinessCardTemplate;
  colors?: CardColors;
  bannerImageUrl?: string;
  /** When set (e.g. template editor preview), QR / background use this URL instead of /bc/{form.id}. */
  shareUrlOverride?: string;
  /** Shown under link & QR when there is no personal card yet (fallback URL in use). */
  shareUrlPreviewNote?: string;
  /** Hide the built-in card preview column (e.g. editor already shows preview beside this panel). */
  hideInlinePreview?: boolean;
  /** When set, show only this panel and hide the tab row (e.g. template editor sidebar). */
  forcedPanel?: "link" | "background";
  /** Sync virtual background controls with an external preview (e.g. template editor right column). */
  virtualBackground?: VirtualBackgroundState;
  /** Call after share actions that should refresh workspace card list (e.g. SWR mutate). */
  onWorkspaceCardsMutate?: () => void;
  /** Workspace public subdomain slug for share URLs. */
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
}

export default function ShareTab({
  form,
  workspaceId,
  workspaceLogoUrl,
  workspaceTemplate,
  template,
  colors = DEFAULT_COLORS,
  bannerImageUrl,
  shareUrlOverride,
  shareUrlPreviewNote,
  hideInlinePreview = false,
  forcedPanel,
  virtualBackground,
  onWorkspaceCardsMutate,
  workspaceSlug,
  subdomainEnabled,
}: ShareTabProps) {
  const [copied, setCopied] = useState(false);
  const [embedCopied, setEmbedCopied] = useState(false);
  const [qrDownloading, setQrDownloading] = useState(false);
  const [vbLoading, setVbLoading] = useState(false);
  const [vbCustomBgDataUrlInternal, setVbCustomBgDataUrlInternal] = useState<
    string | null
  >(null);
  const [vbQrPresetInternal, setVbQrPresetInternal] =
    useState<VbQrPreset>("black");
  const [vbShowQrInternal, setVbShowQrInternal] = useState(true);
  const [vbQrScaleInternal, setVbQrScaleInternal] = useState(0.14);
  const [vbQrPositionInternal, setVbQrPositionInternal] =
    useState<VbQrCorner>("top-right");
  const [vbShowCenterLogoInternal, setVbShowCenterLogoInternal] =
    useState(false);
  const [vbCustomBgFileInternal, setVbCustomBgFileInternal] =
    useState<File | null>(null);

  const vbCustomBgDataUrl =
    virtualBackground?.customBgDataUrl ?? vbCustomBgDataUrlInternal;
  const setVbCustomBgDataUrl =
    virtualBackground?.onCustomBgDataUrlChange ??
    setVbCustomBgDataUrlInternal;
  const vbCustomBgFile =
    virtualBackground?.customBgFile ?? vbCustomBgFileInternal;
  const setVbCustomBgFile =
    virtualBackground?.onCustomBgFileChange ?? setVbCustomBgFileInternal;
  const vbQrPreset = virtualBackground?.qrPreset ?? vbQrPresetInternal;
  const setVbQrPreset = virtualBackground?.onQrPresetChange ?? setVbQrPresetInternal;
  const vbShowQr = virtualBackground?.showQr ?? vbShowQrInternal;
  const setVbShowQr = virtualBackground?.onShowQrChange ?? setVbShowQrInternal;
  const vbQrScale = virtualBackground?.qrScale ?? vbQrScaleInternal;
  const setVbQrScale =
    virtualBackground?.onQrScaleChange ?? setVbQrScaleInternal;
  const vbQrPosition = virtualBackground?.qrPosition ?? vbQrPositionInternal;
  const setVbQrPosition =
    virtualBackground?.onQrPositionChange ?? setVbQrPositionInternal;
  const vbShowCenterLogo =
    virtualBackground?.showCenterLogo ?? vbShowCenterLogoInternal;
  const setVbShowCenterLogo =
    virtualBackground?.onShowCenterLogoChange ?? setVbShowCenterLogoInternal;
  const visiblePreviewRef = useRef<HTMLDivElement>(null);
  const linkQrWrapRef = useRef<HTMLDivElement>(null);
  const [shareTab, setShareTab] = useState<"link" | "background">("link");
  const activeShareTab = forcedPanel ?? shareTab;

  /** Virtual background is QR-only; kept false so legacy JSX never throws ReferenceError. */
  const vbShowName = false;
  const vbShowTitle = false;
  const vbShowCompany = false;
  const vbShowLocation = false;
  void [vbShowName, vbShowTitle, vbShowCompany, vbShowLocation];

  const publicOrigin = usePublicSiteOrigin();

  const previewForm = useMemo((): BusinessCard => {
    const logo =
      (form.company_logo && String(form.company_logo).trim()) ||
      workspaceTemplate?.sample_company_logo_url?.trim() ||
      workspaceLogoUrl?.trim() ||
      "";
    const badge =
      (form.company_badge_logo && String(form.company_badge_logo).trim()) ||
      workspaceTemplate?.sample_badge_logo_url?.trim() ||
      "";
    return {
      ...form,
      company_logo: logo,
      company_badge_logo: badge || undefined,
    };
  }, [form, workspaceTemplate, workspaceLogoUrl]);

  const effectiveShareUrl = getEffectiveShareUrl({
    cardId: form.id,
    publicSlug: form.public_slug,
    workspaceId,
    workspaceSlug,
    subdomainEnabled,
    publicOrigin,
    shareUrlOverride,
  });

  const embedShareId = (form.public_slug || form.id || "").toString();
  const embedUrl = embedShareId
    ? getPublicShareUrl({
        workspaceSlug,
        subdomainEnabled,
        type: "bc",
        id: embedShareId,
        embed: true,
      })
    : "";

  const embedCode = embedUrl
    ? `<iframe src="${embedUrl}" width="100%" height="700" frameborder="0" style="border: none; border-radius: 8px;" title="Business card"></iframe>`
    : "";

  const copyEmbed = async () => {
    if (!embedCode) return;
    await navigator.clipboard.writeText(embedCode);
    setEmbedCopied(true);
    setTimeout(() => setEmbedCopied(false), 2000);
  };

  const copyToClipboard = async () => {
    if (!effectiveShareUrl) return;
    await navigator.clipboard.writeText(effectiveShareUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 2000);
  };

  const triggerBlobDownload = (blob: Blob, filename: string) => {
    downloadBlob(blob, filename);
  };

  const downloadLinkQrPng = () => {
    const canvas = linkQrWrapRef.current?.querySelector("canvas");
    if (!canvas || !(canvas instanceof HTMLCanvasElement)) {
      toast.error("QR is not ready yet.");
      return;
    }
    setQrDownloading(true);
    canvas.toBlob(
      (blob) => {
        setQrDownloading(false);
        if (!blob) {
          toast.error("Could not export QR.");
          return;
        }
        triggerBlobDownload(blob, "business-card-qr.png");
        toast.success("QR image downloaded");
      },
      "image/png",
    );
  };

  const cardUrl = effectiveShareUrl;

  const qrColorsForPreset = () => {
    if (vbQrPreset === "white") {
      return { qrDark: "#ffffffff", qrLight: "#1a1a1aff" };
    }
    if (vbQrPreset === "brand") {
      return { qrDark: `${colors.primary}ff`, qrLight: "#ffffffff" };
    }
    return { qrDark: "#000000ff", qrLight: "#ffffffff" };
  };

  const downloadVirtualBackground = async () => {
    setVbLoading(true);
    try {
      const qc = qrColorsForPreset();
      const blob = await renderVirtualBackgroundPng({
        cardUrl: cardUrl || "",
        primary: colors.primary,
        secondary: colors.secondary,
        backgroundImageDataUrl: vbCustomBgDataUrl,
        qrDark: qc.qrDark,
        qrLight: qc.qrLight,
        showQr: vbShowQr,
        qrScale: vbQrScale,
        qrPosition: vbQrPosition,
        showCenterLogo: vbShowCenterLogo,
        logoUrl:
          previewForm.company_logo?.trim() ||
          workspaceLogoUrl?.trim() ||
          null,
      });
      downloadBlob(
        blob,
        `virtual-background-${(form.full_name || "card").replace(/\s+/g, "-")}.png`,
      );
      toast.success("Downloaded virtual background");
    } catch (e) {
      console.error(e);
      toast.error("Could not create background. Try again.");
    } finally {
      setVbLoading(false);
    }
  };

  const previewNote =
    !form?.id && effectiveShareUrl
      ? shareUrlPreviewNote?.trim() ||
      "QR encodes your workspace Business cards page until you save your personal card (then it uses your `/bc/…` link)."
      : "";

  return (
    <div
      className={`box-border grid h-full min-h-0 w-full flex-1 grid-cols-1 gap-0 overflow-hidden ${hideInlinePreview
          ? "lg:grid-cols-1"
          : "lg:grid-cols-[minmax(300px,40%)_minmax(0,1fr)]"
        }`}
    >
      <Tabs.Root
        value={activeShareTab}
        onValueChange={(v) => {
          if (!forcedPanel) {
            setShareTab(v as "link" | "background");
          }
        }}
        className="grid h-full min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] gap-3 overflow-hidden border-gray-100 px-5 py-4 lg:border-r"
      >
        <Tabs.List
          className={`grid shrink-0 grid-cols-2 gap-1 rounded-lg border border-gray-200 bg-gray-50 p-1 ${forcedPanel ? "hidden" : ""
            }`}
        >
          <Tabs.Trigger
            value="link"
            className="rounded-md px-3 py-2 text-center text-xs font-medium text-gray-600 transition-colors data-[state=active]:bg-white data-[state=active]:text-gray-900 data-[state=active]:shadow-sm"
          >
            Link &amp; QR
          </Tabs.Trigger>
          <Tabs.Trigger
            value="background"
            className="rounded-md px-3 py-2 text-center text-xs font-medium text-gray-600 transition-colors data-[state=active]:bg-white data-[state=active]:text-gray-900 data-[state=active]:shadow-sm"
          >
            Background
          </Tabs.Trigger>
        </Tabs.List>

        <div className="relative min-h-0 overflow-hidden">
          <Tabs.Content
            value="link"
            className="absolute inset-0 overflow-y-auto overscroll-contain outline-none data-[state=inactive]:hidden"
          >
            <div className="flex flex-col gap-4 pb-2">
            {!effectiveShareUrl ? (
              <p className="text-sm text-gray-500">Loading share link…</p>
            ) : (
              <>
                <div ref={linkQrWrapRef} className="flex justify-center py-1">
                  <div className="rounded-lg border border-gray-200 bg-white p-3">
                    <QRCodeCanvas
                      value={withQrSource(effectiveShareUrl)}
                      size={160}
                      level="M"
                      marginSize={1}
                    />
                  </div>
                </div>

                <div className="flex w-full items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2">
                  <input
                    type="text"
                    value={effectiveShareUrl}
                    readOnly
                    className="min-w-0 flex-1 truncate bg-transparent text-xs text-gray-700 outline-none"
                  />
                  <button
                    type="button"
                    onClick={copyToClipboard}
                    className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                  >
                    {copied ? "Copied" : "Copy"}
                  </button>
                </div>

                <button
                  type="button"
                  onClick={downloadLinkQrPng}
                  disabled={qrDownloading}
                  className="w-full rounded-lg border border-gray-200 bg-white px-4 py-2 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {qrDownloading ? "Downloading…" : "Download QR"}
                </button>

                {embedCode ? (
                  <div className="space-y-2 border-t border-gray-100 pt-4">
                    <p className="text-xs font-medium text-gray-600">Embed</p>
                    <pre className="max-h-24 overflow-x-auto whitespace-pre-wrap break-all rounded-lg bg-gray-950 p-3 text-[10px] leading-relaxed text-gray-100">
                      {embedCode}
                    </pre>
                    <button
                      type="button"
                      onClick={copyEmbed}
                      className="rounded-lg border border-gray-200 bg-white px-3 py-1.5 text-xs font-medium text-gray-700 hover:bg-gray-50"
                    >
                      {embedCopied ? "Copied" : "Copy embed code"}
                    </button>
                  </div>
                ) : null}
              </>
            )}
          </div>
          </Tabs.Content>

        {forcedPanel !== "link" && (
          <Tabs.Content
            value="background"
            className="absolute inset-0 overflow-y-auto overscroll-contain outline-none data-[state=inactive]:hidden"
          >
            <div className="flex flex-col gap-4 pb-2">
              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600">
                  Share URL
                </label>
                {effectiveShareUrl ? (
                  <div className="flex w-full items-center gap-2 rounded-lg border border-gray-200 bg-white px-3 py-2">
                    <input
                      type="text"
                      value={effectiveShareUrl}
                      readOnly
                      className="min-w-0 flex-1 truncate bg-transparent text-xs text-gray-700 outline-none"
                    />
                    <button
                      type="button"
                      onClick={copyToClipboard}
                      className="shrink-0 rounded-md bg-primary px-3 py-1.5 text-xs font-medium text-primary-foreground transition-colors hover:bg-primary/90"
                    >
                      {copied ? "Copied" : "Copy"}
                    </button>
                  </div>
                ) : (
                  <p className="text-xs text-gray-500">
                    {previewNote || "Loading share URL…"}
                  </p>
                )}
              </div>

              <div>
                <label className="mb-1 block text-xs font-medium text-gray-600">
                  Background image
                </label>
                <input
                  type="file"
                  accept="image/*"
                  className="block w-full rounded-lg border border-gray-200 bg-white px-3 py-2 text-xs text-gray-600 file:mr-3 file:rounded-md file:border-0 file:bg-gray-100 file:px-3 file:py-1.5 file:text-xs file:font-medium file:text-gray-800"
                  onChange={(e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    setVbCustomBgFile(f);
                    const reader = new FileReader();
                    reader.onload = () => {
                      setVbCustomBgDataUrl(
                        typeof reader.result === "string" ? reader.result : null,
                      );
                    };
                    reader.readAsDataURL(f);
                    e.target.value = "";
                  }}
                />
                {vbCustomBgDataUrl ? (
                  <button
                    type="button"
                    onClick={() => {
                      setVbCustomBgDataUrl(null);
                      setVbCustomBgFile(null);
                    }}
                    className="mt-1.5 text-xs text-gray-500 hover:text-gray-700"
                  >
                    Remove image
                  </button>
                ) : null}
              </div>

              <label className="flex cursor-pointer items-center gap-2 text-xs text-gray-700">
                <input
                  type="checkbox"
                  checked={vbShowQr}
                  onChange={(e) => setVbShowQr(e.target.checked)}
                  className="rounded border-gray-300"
                />
                Show QR code
              </label>

              <div className="flex items-center justify-between gap-3 rounded-lg border border-gray-200 bg-white px-3 py-2">
                <span className="text-xs font-medium text-gray-600">
                  Logo in center
                </span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={vbShowCenterLogo}
                  onClick={() => setVbShowCenterLogo(!vbShowCenterLogo)}
                  className={`relative h-6 w-11 shrink-0 rounded-full transition-colors ${vbShowCenterLogo ? "bg-primary" : "bg-gray-300"
                    }`}
                >
                  <span
                    className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow transition-transform ${vbShowCenterLogo ? "left-[1.375rem]" : "left-0.5"
                      }`}
                  />
                </button>
              </div>

              <div>
                <label
                  htmlFor="vb-qr-placement"
                  className="mb-1 block text-xs font-medium text-gray-600"
                >
                  QR placement
                </label>
                <select
                  id="vb-qr-placement"
                  value={vbQrPosition}
                  onChange={(e) =>
                    setVbQrPosition(e.target.value as VbQrCorner)
                  }
                  className="h-10 w-full rounded-lg border border-gray-200 bg-white px-3 text-sm text-gray-900"
                >
                  <option value="top-left">Top left</option>
                  <option value="top-right">Top right</option>
                  <option value="bottom-left">Bottom left</option>
                  <option value="bottom-right">Bottom right</option>
                </select>
              </div>

              <div>
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-gray-600">
                    QR size
                  </span>
                  <span className="text-xs tabular-nums text-gray-500">
                    {Math.round(vbQrScale * 100)}%
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      setVbQrScale(
                        Math.max(0.08, Math.round((vbQrScale - 0.01) * 100) / 100),
                      )
                    }
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    aria-label="Decrease QR size"
                  >
                    <Minus className="h-3.5 w-3.5" />
                  </button>
                  <input
                    type="range"
                    min={8}
                    max={24}
                    step={1}
                    value={Math.round(vbQrScale * 100)}
                    onChange={(e) =>
                      setVbQrScale(Number(e.target.value) / 100)
                    }
                    className="min-w-0 flex-1 accent-primary"
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setVbQrScale(
                        Math.min(0.24, Math.round((vbQrScale + 0.01) * 100) / 100),
                      )
                    }
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                    aria-label="Increase QR size"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              <div>
                <span className="mb-2 block text-xs font-medium text-gray-600">
                  QR colors
                </span>
                <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
                  {(
                    [
                      ["black", "Black on white"],
                      ["white", "White on dark"],
                      ["brand", "Brand"],
                    ] as const
                  ).map(([id, label]) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setVbQrPreset(id)}
                      className={`rounded-lg border px-2 py-2 text-center text-xs font-medium ${vbQrPreset === id
                          ? "border-primary bg-primary/10 text-primary"
                          : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50"
                        }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              <button
                type="button"
                onClick={downloadVirtualBackground}
                disabled={vbLoading}
                className="w-full rounded-lg border border-gray-200 bg-white px-4 py-2.5 text-xs font-medium text-gray-700 transition-colors hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                {vbLoading ? "Generating…" : "Download background (1920×1080)"}
              </button>
            </div>
          </Tabs.Content>
        )}
        </div>
      </Tabs.Root>

      {!hideInlinePreview ? (
        <div
          ref={visiblePreviewRef}
          className="flex h-full min-h-0 min-w-0 flex-col overflow-hidden bg-gray-50/60 px-5 py-4"
        >
          <p className="mb-4 shrink-0 text-xs font-medium text-gray-500">
            Preview
          </p>
          <div
            className={`flex min-h-0 flex-1 overflow-y-auto overscroll-contain rounded-lg border border-gray-100 bg-white p-5 ${activeShareTab === "background" ? "items-center justify-center" : "items-start justify-center"
              }`}
          >
            {activeShareTab === "background" ? (
              <VirtualBackgroundPreview
                cardUrl={cardUrl || ""}
                colors={colors}
                customBgDataUrl={vbCustomBgDataUrl}
                qrPreset={vbQrPreset}
                showQr={vbShowQr}
                qrScale={vbQrScale}
                qrPosition={vbQrPosition}
                showCenterLogo={vbShowCenterLogo}
                logoUrl={previewForm.company_logo || workspaceLogoUrl}
                className="w-full max-h-[min(70vh,640px)]"
              />
            ) : (
              <BusinessCardPreview
                form={previewForm}
                template={template}
                colors={colors}
                id={form.id || ""}
                bannerImageUrl={bannerImageUrl}
              />
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
