import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import { ArrowLeft, Download, ImagePlus, Loader2, Search } from "lucide-react";
import toast from "react-hot-toast";
import { VirtualBackgroundQrPanel } from "@/components/virtual-backgrounds/VirtualBackgroundQrPanel";
import { VirtualBackgroundStage } from "@/components/virtual-backgrounds/VirtualBackgroundStage";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import type { BusinessCard } from "@/components/business-cards/types";
import { useOwnBusinessCard } from "@/components/individual/useOwnBusinessCard";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";
import {
  filterBackgroundCatalog,
  type BackgroundPhoto,
} from "@/lib/virtualBackgroundCatalog";
import {
  DEFAULT_QR_DESIGN,
  normalizeQrDesign,
  styledQrToDataUrl,
  type QrDesignConfig,
} from "@/lib/qr-design-config";
import {
  downloadBlob,
  renderVirtualBackgroundPng,
  VIRTUAL_BG_QR_CAPTION,
  type VbQrCorner,
} from "@/lib/virtualBackgroundDownload";
import { searchUnsplashPhotos, trackUnsplashDownload } from "@/lib/unsplashClient";
import { uploadVirtualBackgroundImage } from "@/lib/virtualBackgroundUpload";
import {
  loadVirtualBackgrounds,
  saveVirtualBackground,
  type StoredVirtualBackground,
} from "@/lib/virtualBackgroundStorage";
import { cn } from "@/lib/utils";
import { workspacePath } from "@/lib/workspacePath";

type SelectedImage = {
  imageUrl: string;
  thumbUrl: string;
  source: "unsplash" | "upload";
  unsplashPhotoId?: string;
  photographerName?: string;
  photographerUrl?: string;
  alt?: string;
};

function shareUrlForCard(
  card: BusinessCard,
  workspaceId: string,
  publicOrigin: string,
) {
  return getEffectiveShareUrl({
    cardId: card.id,
    publicSlug: card.public_slug,
    workspaceId,
    publicOrigin,
    shareUrlOverride: card.public_url,
  });
}

export function VirtualBackgroundEditor({
  workspaceId,
  backgroundId,
}: {
  workspaceId: string;
  backgroundId?: string;
}) {
  const router = useRouter();
  const publicOrigin = usePublicSiteOrigin();
  const { cards, isLoading } = useOwnBusinessCard(workspaceId);
  const fileRef = useRef<HTMLInputElement>(null);

  const [recordId, setRecordId] = useState(backgroundId || "");
  const [title, setTitle] = useState("Virtual background");
  const [cardId, setCardId] = useState("");
  const [image, setImage] = useState<SelectedImage | null>(null);
  const [search, setSearch] = useState("");
  const [debounced, setDebounced] = useState("");
  const [photos, setPhotos] = useState<BackgroundPhoto[]>([]);
  const [photosLoading, setPhotosLoading] = useState(true);
  const [usingApi, setUsingApi] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [downloading, setDownloading] = useState(false);
  const [hydrated, setHydrated] = useState(false);
  const [tab, setTab] = useState<"general" | "qr">("general");
  const [showQr, setShowQr] = useState(true);
  const [qrPosition, setQrPosition] = useState<VbQrCorner>("top-right");
  const [qrScale, setQrScale] = useState(0.18);
  const [qrCaption, setQrCaption] = useState(VIRTUAL_BG_QR_CAPTION);
  const [qrDesign, setQrDesign] = useState<QrDesignConfig>(DEFAULT_QR_DESIGN);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 300);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (!backgroundId) {
      setHydrated(true);
      return;
    }
    const found = loadVirtualBackgrounds(workspaceId).find(
      (row) => row.id === backgroundId,
    );
    if (found) {
      setRecordId(found.id);
      setTitle(found.title || "Virtual background");
      setCardId(found.cardId || "");
      setImage({
        imageUrl: found.imageUrl,
        thumbUrl: found.thumbUrl || found.imageUrl,
        source: found.source,
        unsplashPhotoId: found.unsplashPhotoId,
        photographerName: found.photographerName,
        photographerUrl: found.photographerUrl,
        alt: found.alt,
      });
      setShowQr(found.showQr !== false);
      setQrPosition(found.qrPosition || "top-right");
      setQrScale(found.qrScale || 0.18);
      setQrCaption(found.qrCaption ?? VIRTUAL_BG_QR_CAPTION);
      setQrDesign(normalizeQrDesign(found.qrDesign as Partial<QrDesignConfig>));
    }
    setHydrated(true);
  }, [workspaceId, backgroundId]);

  useEffect(() => {
    if (cardId || !cards.length) return;
    const first = cards.find((card) => card.id);
    if (first?.id) setCardId(String(first.id));
  }, [cards, cardId]);

  useEffect(() => {
    let cancelled = false;
    setPhotosLoading(true);
    searchUnsplashPhotos(debounced)
      .then((res) => {
        if (cancelled) return;
        if (res.configured && res.results.length) {
          setPhotos(res.results);
          setUsingApi(true);
          return;
        }
        setPhotos(filterBackgroundCatalog(debounced));
        setUsingApi(false);
      })
      .catch(() => {
        if (cancelled) return;
        setPhotos(filterBackgroundCatalog(debounced));
        setUsingApi(false);
      })
      .finally(() => {
        if (!cancelled) setPhotosLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced]);

  useEffect(() => {
    if (!hydrated || image || photosLoading || !photos.length) return;
    const first = photos[0];
    setImage({
      imageUrl: first.imageUrl,
      thumbUrl: first.thumbUrl,
      source: "unsplash",
      unsplashPhotoId: first.id.startsWith("photo-") ? undefined : first.id,
      photographerName: first.photographerName,
      photographerUrl: first.photographerUrl,
      alt: first.alt,
    });
  }, [hydrated, image, photos, photosLoading]);

  const selectedCard = useMemo(
    () => cards.find((card) => String(card.id) === String(cardId)) || null,
    [cards, cardId],
  );
  const shareUrl = selectedCard
    ? shareUrlForCard(selectedCard, workspaceId, publicOrigin)
    : "";

  function selectPhoto(photo: BackgroundPhoto) {
    setImage({
      imageUrl: photo.imageUrl,
      thumbUrl: photo.thumbUrl,
      source: "unsplash",
      unsplashPhotoId: photo.id.startsWith("photo-") ? undefined : photo.id,
      photographerName: photo.photographerName,
      photographerUrl: photo.photographerUrl,
      alt: photo.alt,
    });
  }

  async function onUpload(file: File | undefined) {
    if (!file) return;
    setUploading(true);
    try {
      const url = await uploadVirtualBackgroundImage(workspaceId, file);
      setImage({
        imageUrl: url,
        thumbUrl: url,
        source: "upload",
        alt: file.name,
      });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Upload failed");
    } finally {
      setUploading(false);
    }
  }

  function persist(): StoredVirtualBackground | null {
    const name = title.trim();
    if (!name) {
      toast.error("Add a title");
      return null;
    }
    if (!selectedCard?.id) {
      toast.error("Select a business card");
      return null;
    }
    if (!image?.imageUrl) {
      toast.error("Select a background image");
      return null;
    }
    const existing = recordId
      ? loadVirtualBackgrounds(workspaceId).find((row) => row.id === recordId)
      : undefined;
    const now = new Date().toISOString();
    const item: StoredVirtualBackground = {
      id: recordId || crypto.randomUUID(),
      title: name,
      cardId: String(selectedCard.id),
      imageUrl: image.imageUrl,
      thumbUrl: image.thumbUrl || image.imageUrl,
      source: image.source,
      unsplashPhotoId: image.unsplashPhotoId,
      photographerName: image.photographerName,
      photographerUrl: image.photographerUrl,
      alt: image.alt,
      createdAt: existing?.createdAt || existing?.updatedAt || now,
      updatedAt: now,
      showQr,
      qrPosition,
      qrScale,
      qrCaption,
      qrDesign,
    };
    saveVirtualBackground(workspaceId, item);
    setRecordId(item.id);
    if (item.id !== backgroundId) {
      void router.replace(
        workspacePath(
          workspaceId,
          `/virtual-backgrounds/editor?id=${encodeURIComponent(item.id)}`,
        ),
        undefined,
        { shallow: true },
      );
    }
    if (image.unsplashPhotoId) void trackUnsplashDownload(image.unsplashPhotoId);
    return item;
  }

  function onSave() {
    setSaving(true);
    try {
      const item = persist();
      if (item) toast.success("Saved to your backgrounds");
    } finally {
      setSaving(false);
    }
  }

  async function onDownload() {
    if (!image?.imageUrl || !shareUrl) {
      toast.error("Select a background and a business card first");
      return;
    }
    setDownloading(true);
    try {
      let qrImageDataUrl: string | undefined;
      if (showQr) {
        try {
          qrImageDataUrl = await styledQrToDataUrl(shareUrl, qrDesign);
        } catch {
          qrImageDataUrl = undefined;
        }
      }
      const blob = await renderVirtualBackgroundPng({
        cardUrl: shareUrl,
        primary: "#1c1917",
        secondary: "#44403c",
        backgroundImageDataUrl: image.imageUrl,
        qrPosition,
        qrCaption,
        showQr,
        qrScale,
        qrImageDataUrl,
      });
      const slug = (title.trim() || "virtual-background")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      downloadBlob(blob, `${slug || "virtual-background"}.png`);
      if (image.unsplashPhotoId) void trackUnsplashDownload(image.unsplashPhotoId);
      toast.success("Downloaded virtual background");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not download the background",
      );
    } finally {
      setDownloading(false);
    }
  }

  const selectedPhotoId =
    image?.source === "unsplash" ? image.unsplashPhotoId || image.imageUrl : "";

  return (
    <div className="flex h-full min-h-0 flex-col bg-white">
      <header className="flex h-14 shrink-0 items-center justify-between gap-3 border-b border-gray-200 px-4">
        <div className="flex min-w-0 flex-1 items-center gap-2">
          <Button
            type="button"
            variant="ghost"
            size="icon"
            className="h-8 w-8 shrink-0"
            onClick={() =>
              router.push(workspacePath(workspaceId, "/virtual-backgrounds"))
            }
          >
            <ArrowLeft className="h-4 w-4" />
          </Button>
          <Input
            value={title}
            onChange={(event) => setTitle(event.target.value)}
            placeholder="Virtual background"
            aria-label="Title"
            className="h-9 max-w-sm border-transparent bg-transparent px-2 text-sm font-semibold shadow-none focus-visible:border-gray-200 focus-visible:bg-white focus-visible:ring-0"
          />
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={downloading}
            onClick={() => void onDownload()}
          >
            {downloading ? (
              <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
            ) : (
              <Download className="mr-1.5 h-4 w-4" />
            )}
            Download
          </Button>
          <Button type="button" size="sm" disabled={saving} onClick={onSave}>
            {saving ? <Loader2 className="mr-1.5 h-4 w-4 animate-spin" /> : null}
            Save
          </Button>
        </div>
      </header>

      <div className="flex min-h-0 flex-1 flex-col overflow-y-auto lg:flex-row lg:overflow-hidden">
        <aside className="flex w-full shrink-0 flex-col gap-6 border-gray-200 px-5 py-6 lg:h-full lg:w-[380px] lg:min-w-[380px] lg:overflow-y-auto lg:border-r">
          <div className="flex gap-1 rounded-lg border border-gray-200 bg-gray-50 p-0.5">
            {(
              [
                ["general", "General"],
                ["qr", "QR code"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                onClick={() => setTab(id)}
                className={cn(
                  "flex-1 rounded-md py-2 text-sm font-medium",
                  tab === id ? "bg-white text-gray-900 shadow-sm" : "text-gray-500",
                )}
              >
                {label}
              </button>
            ))}
          </div>

          {tab === "qr" ? (
            <VirtualBackgroundQrPanel
              shareUrl={shareUrl}
              showQr={showQr}
              onShowQr={setShowQr}
              position={qrPosition}
              onPosition={setQrPosition}
              scale={qrScale}
              onScale={setQrScale}
              caption={qrCaption}
              onCaption={setQrCaption}
              design={qrDesign}
              onDesign={setQrDesign}
            />
          ) : null}

          {tab === "general" ? (
          <div className="space-y-6">
          <div className="space-y-2">
            <p className="text-sm font-medium text-gray-900">Business card</p>
            <p className="text-xs text-gray-500">
              The selected card’s share link is placed in the QR on the right.
            </p>
            {isLoading ? (
              <div className="flex items-center gap-2 py-4 text-sm text-gray-500">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading cards
              </div>
            ) : cards.length === 0 ? (
              <div className="rounded-lg border border-dashed border-gray-200 px-3 py-4 text-sm text-gray-500">
                Create a business card first so the QR can open your contact page.
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  className="mt-3"
                  onClick={() =>
                    router.push(workspacePath(workspaceId, "/business-card"))
                  }
                >
                  Open business card
                </Button>
              </div>
            ) : (
              <div className="max-h-48 space-y-2 overflow-y-auto pr-1">
                {cards.map((card) => {
                  const selected = String(card.id) === String(cardId);
                  return (
                    <button
                      key={String(card.id)}
                      type="button"
                      onClick={() => card.id && setCardId(String(card.id))}
                      className={cn(
                        "flex w-full flex-col rounded-lg border px-3 py-2 text-left",
                        selected
                          ? "border-gray-900 bg-gray-50"
                          : "border-gray-200 hover:bg-gray-50",
                      )}
                    >
                      <span className="text-sm font-medium text-gray-900">
                        {card.card_title?.trim() ||
                          card.full_name?.trim() ||
                          "Untitled card"}
                      </span>
                      <span className="truncate text-xs text-gray-500">
                        {[card.full_name, card.designation, card.company_name]
                          .filter(Boolean)
                          .join(" · ")}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>

          <div className="space-y-3">
            <div className="flex items-center justify-between gap-2">
              <p className="text-sm font-medium text-gray-900">Backgrounds</p>
              {usingApi ? (
                <span className="text-[11px] text-gray-400">Unsplash</span>
              ) : null}
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-gray-400" />
              <Input
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search backgrounds"
                className="pl-9"
              />
            </div>
            <Button
              type="button"
              variant="outline"
              className="w-full"
              disabled={uploading}
              onClick={() => fileRef.current?.click()}
            >
              {uploading ? (
                <Loader2 className="mr-1.5 h-4 w-4 animate-spin" />
              ) : (
                <ImagePlus className="mr-1.5 h-4 w-4" />
              )}
              Upload image
            </Button>
            <input
              ref={fileRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(event) => {
                void onUpload(event.target.files?.[0]);
                event.target.value = "";
              }}
            />

            {image?.source === "upload" ? (
              <button
                type="button"
                onClick={() =>
                  setImage((current) =>
                    current ? { ...current, source: "upload" } : current,
                  )
                }
                className="relative aspect-video w-full overflow-hidden rounded-lg ring-2 ring-gray-900 ring-offset-2"
              >
                <img
                  src={image.thumbUrl}
                  alt="Uploaded background"
                  className="h-full w-full object-cover"
                />
              </button>
            ) : null}

            {photosLoading ? (
              <div className="grid grid-cols-2 gap-2">
                {Array.from({ length: 6 }).map((_, index) => (
                  <div
                    key={index}
                    className="aspect-video animate-pulse rounded-lg bg-gray-100"
                  />
                ))}
              </div>
            ) : photos.length === 0 ? (
              <p className="py-6 text-center text-sm text-gray-500">
                No backgrounds match that search.
              </p>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                {photos.map((photo) => {
                  const active =
                    image?.source === "unsplash" &&
                    (selectedPhotoId === photo.id ||
                      image.imageUrl === photo.imageUrl);
                  return (
                    <button
                      key={photo.id}
                      type="button"
                      title={photo.alt}
                      onClick={() => selectPhoto(photo)}
                      className={cn(
                        "relative aspect-video overflow-hidden rounded-lg",
                        active
                          ? "ring-2 ring-gray-900 ring-offset-2"
                          : "ring-1 ring-gray-200 hover:ring-gray-400",
                      )}
                    >
                      <img
                        src={photo.thumbUrl}
                        alt={photo.alt}
                        className="h-full w-full object-cover"
                      />
                    </button>
                  );
                })}
              </div>
            )}
          </div>
          </div>
          ) : null}
        </aside>

        <section className="order-first min-w-0 shrink-0 bg-[#f4f6fb] lg:order-last lg:flex-1 lg:overflow-auto">
          <div className="mx-auto flex w-full max-w-4xl flex-col px-8 py-10">
            <p className="mb-4 text-xs font-medium uppercase tracking-wide text-gray-500">
              Preview
            </p>
            <div className="overflow-hidden rounded-xl border border-gray-200 bg-white shadow-sm">
              <VirtualBackgroundStage
                imageUrl={image?.imageUrl}
                cardUrl={shareUrl}
                showQr={showQr}
                qrPosition={qrPosition}
                qrScale={qrScale}
                qrCaption={qrCaption}
                qrDesign={qrDesign}
              />
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
