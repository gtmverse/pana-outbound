import { useEffect, useState, type ReactElement } from "react";
import { useRouter } from "next/router";
import { Download, Loader2, Plus, Trash2, Wallpaper } from "lucide-react";
import toast from "react-hot-toast";
import BrandKitLayout from "@/components/brand-kit-layout";
import {
  IndividualEmptyState,
  IndividualPageLoading,
  IndividualWorkspacePage,
} from "@/components/individual/IndividualWorkspacePage";
import { useOwnBusinessCard } from "@/components/individual/useOwnBusinessCard";
import { VirtualBackgroundStage } from "@/components/virtual-backgrounds/VirtualBackgroundStage";
import { Button } from "@/components/ui/button";
import { getEffectiveShareUrl } from "@/lib/businessCardShareUrl";
import { useHeader } from "@/lib/HeaderContext";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";
import {
  normalizeQrDesign,
  styledQrToDataUrl,
  type QrDesignConfig,
} from "@/lib/qr-design-config";
import { trackUnsplashDownload } from "@/lib/unsplashClient";
import {
  downloadBlob,
  renderVirtualBackgroundPng,
  VIRTUAL_BG_QR_CAPTION,
} from "@/lib/virtualBackgroundDownload";
import {
  deleteVirtualBackground,
  loadVirtualBackgrounds,
  type StoredVirtualBackground,
} from "@/lib/virtualBackgroundStorage";
import { workspacePath } from "@/lib/workspacePath";

function formatCreated(item: StoredVirtualBackground) {
  const raw = item.createdAt || item.updatedAt;
  if (!raw) return "—";
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function VirtualBackgroundsPage() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;
  const publicOrigin = usePublicSiteOrigin();
  const { cards, isLoading } = useOwnBusinessCard(workspaceId);
  const { setActions, clearHeader } = useHeader();
  const [items, setItems] = useState<StoredVirtualBackground[] | null>(null);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  useEffect(() => {
    if (!workspaceId) return;
    setItems(loadVirtualBackgrounds(workspaceId));
  }, [workspaceId]);

  useEffect(() => {
    setActions(
      <Button
        size="sm"
        className="gap-1.5"
        onClick={() => {
          if (!workspaceId) return;
          router.push(workspacePath(workspaceId, "/virtual-backgrounds/editor"));
        }}
      >
        <Plus className="h-4 w-4" />
        Create
      </Button>,
    );
    return () => clearHeader();
  }, [setActions, clearHeader, workspaceId, router]);

  function openEditor(id: string) {
    if (!workspaceId) return;
    router.push(
      workspacePath(
        workspaceId,
        `/virtual-backgrounds/editor?id=${encodeURIComponent(id)}`,
      ),
    );
  }

  async function onDownload(item: StoredVirtualBackground) {
    if (!workspaceId) return;
    const card = cards.find((row) => String(row.id) === String(item.cardId));
    const shareUrl = card
      ? getEffectiveShareUrl({
          cardId: card.id,
          publicSlug: card.public_slug,
          workspaceId,
          publicOrigin,
          shareUrlOverride: card.public_url,
        })
      : "";
    if (!item.imageUrl || !shareUrl) {
      toast.error("This background needs an assigned card before it can download");
      return;
    }
    setDownloadingId(item.id);
    try {
      const design = normalizeQrDesign(item.qrDesign as Partial<QrDesignConfig>);
      const showQr = item.showQr !== false;
      let qrImageDataUrl: string | undefined;
      if (showQr) {
        try {
          qrImageDataUrl = await styledQrToDataUrl(shareUrl, design);
        } catch {
          qrImageDataUrl = undefined;
        }
      }
      const blob = await renderVirtualBackgroundPng({
        cardUrl: shareUrl,
        primary: "#1c1917",
        secondary: "#44403c",
        backgroundImageDataUrl: item.imageUrl,
        qrPosition: item.qrPosition || "top-right",
        qrCaption: item.qrCaption ?? VIRTUAL_BG_QR_CAPTION,
        showQr,
        qrScale: item.qrScale || 0.18,
        qrImageDataUrl,
      });
      const slug = (item.title || "virtual-background")
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "");
      downloadBlob(blob, `${slug || "virtual-background"}.png`);
      if (item.unsplashPhotoId) void trackUnsplashDownload(item.unsplashPhotoId);
      toast.success("Downloaded virtual background");
    } catch (error) {
      toast.error(
        error instanceof Error ? error.message : "Could not download the background",
      );
    } finally {
      setDownloadingId(null);
    }
  }

  return (
    <IndividualWorkspacePage>
      {!workspaceId || isLoading || items === null ? (
        <IndividualPageLoading />
      ) : items.length === 0 ? (
        <IndividualEmptyState
          icon={Wallpaper}
          title="No virtual backgrounds yet"
          description="Create a Zoom or Teams background and place your card QR on the photo."
          action={
            <Button
              type="button"
              size="sm"
              onClick={() =>
                router.push(
                  workspacePath(workspaceId, "/virtual-backgrounds/editor"),
                )
              }
            >
              Create
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-1">
            <div>
              <h2 className="text-base font-semibold text-gray-900">
                Virtual backgrounds
              </h2>
              <p className="text-xs text-gray-500">
                Custom video call backgrounds with your business card QR code
              </p>
            </div>
            <Button
              size="sm"
              className="gap-1.5"
              onClick={() => {
                if (!workspaceId) return;
                router.push(
                  workspacePath(workspaceId, "/virtual-backgrounds/editor"),
                );
              }}
            >
              <Plus className="h-4 w-4" />
              Create
            </Button>
          </div>
          <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[760px] text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50/80">
                  <th className="h-11 px-4 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Preview
                  </th>
                  <th className="h-11 px-4 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Title
                  </th>
                  <th className="h-11 px-4 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Assign
                  </th>
                  <th className="h-11 px-4 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Date created
                  </th>
                  <th className="h-11 px-4 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Download
                  </th>
                  <th className="h-11 px-4 text-right text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Delete
                  </th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => {
                  const card = cards.find(
                    (row) => String(row.id) === String(item.cardId),
                  );
                  const shareUrl = card
                    ? getEffectiveShareUrl({
                        cardId: card.id,
                        publicSlug: card.public_slug,
                        workspaceId,
                        publicOrigin,
                        shareUrlOverride: card.public_url,
                      })
                    : "";
                  const assign =
                    card?.full_name?.trim() ||
                    card?.card_title?.trim() ||
                    "—";
                  return (
                    <tr key={item.id} className="border-b border-gray-100 last:border-0">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="block w-36 overflow-hidden rounded-md border border-gray-200"
                          onClick={() => openEditor(item.id)}
                        >
                          <VirtualBackgroundStage
                            imageUrl={item.thumbUrl || item.imageUrl}
                            cardUrl={shareUrl}
                            compact
                            showQr={item.showQr !== false}
                            qrPosition={item.qrPosition || "top-right"}
                            qrScale={item.qrScale || 0.18}
                            qrCaption={item.qrCaption ?? VIRTUAL_BG_QR_CAPTION}
                            qrDesign={item.qrDesign as Partial<QrDesignConfig>}
                          />
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="text-left text-sm font-medium text-gray-900 hover:underline"
                          onClick={() => openEditor(item.id)}
                        >
                          {item.title || "Virtual background"}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-gray-700">{assign}</td>
                      <td className="px-4 py-3 text-gray-500">{formatCreated(item)}</td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-gray-500 hover:text-gray-900"
                          aria-label={`Download ${item.title}`}
                          disabled={downloadingId === item.id}
                          onClick={() => void onDownload(item)}
                        >
                          {downloadingId === item.id ? (
                            <Loader2 className="h-4 w-4 animate-spin" />
                          ) : (
                            <Download className="h-4 w-4" />
                          )}
                        </Button>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-gray-400 hover:text-gray-900"
                          aria-label={`Delete ${item.title}`}
                          onClick={() =>
                            setItems(deleteVirtualBackground(workspaceId, item.id))
                          }
                        >
                          <Trash2 className="h-4 w-4" />
                        </Button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      </div>
      )}
    </IndividualWorkspacePage>
  );
}

VirtualBackgroundsPage.getLayout = function getLayout(page: ReactElement) {
  return <BrandKitLayout activeSection="/virtual-backgrounds">{page}</BrandKitLayout>;
};

export default VirtualBackgroundsPage;
