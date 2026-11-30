import { useEffect, useState, type ReactElement } from "react";
import { useRouter } from "next/router";
import { Download, Loader2, Plus, QrCode, Share2, Trash2 } from "lucide-react";
import toast from "react-hot-toast";
import BrandKitLayout from "@/components/brand-kit-layout";
import {
  IndividualEmptyState,
  IndividualPageLoading,
  IndividualWorkspacePage,
} from "@/components/individual/IndividualWorkspacePage";
import { IndividualQrPreview } from "@/components/individual-qr/IndividualQrPreview";
import { IndividualQrShareDialog } from "@/components/individual-qr/IndividualQrShareDialog";
import { Button } from "@/components/ui/button";
import { useHeader } from "@/lib/HeaderContext";
import { renderIndividualQrPng } from "@/lib/individualQrDownload";
import {
  buildQrPayload,
  deleteIndividualQr,
  hostedQrUrl,
  loadIndividualQrs,
  normalizeStoredQr,
  qrTypeLabel,
  typeNeedsHost,
  type StoredIndividualQr,
} from "@/lib/individualQr";
import apiClient from "@/lib/apiClient";
import { downloadBlob } from "@/lib/virtualBackgroundDownload";
import { usePublicSiteOrigin } from "@/lib/usePublicSiteOrigin";
import { workspacePath } from "@/lib/workspacePath";

type ScanStats = { total: number; today: number; last7: number };

function ScanSummary({
  tracked,
  stats,
}: {
  tracked: boolean;
  stats?: ScanStats;
}) {
  if (!tracked) {
    return <span className="text-xs text-gray-400">Not tracked</span>;
  }
  if (!stats) {
    return <span className="text-xs text-gray-400">…</span>;
  }
  return (
    <div className="leading-tight">
      <p className="text-sm font-semibold text-gray-900">{stats.total}</p>
      <p className="text-[11px] text-gray-500">
        {stats.today} today · {stats.last7} this week
      </p>
    </div>
  );
}

function formatCreated(item: StoredIndividualQr) {
  const date = new Date(item.createdAt || item.updatedAt);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  });
}

function QrCodeListPage() {
  const router = useRouter();
  const workspaceId = Array.isArray(router.query.workspaceId)
    ? router.query.workspaceId[0]
    : router.query.workspaceId;
  const publicOrigin = usePublicSiteOrigin();
  const { setActions, clearHeader } = useHeader();
  const [items, setItems] = useState<StoredIndividualQr[] | null>(null);
  const [scans, setScans] = useState<Record<string, ScanStats>>({});
  const [scansReady, setScansReady] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);
  const [sharing, setSharing] = useState<StoredIndividualQr | null>(null);

  useEffect(() => {
    if (!workspaceId) return;
    setItems(loadIndividualQrs(workspaceId).map(normalizeStoredQr));
    let cancelled = false;
    apiClient
      .get(`/v1/users/workspaces/${workspaceId}/individual-qr/summary/`)
      .then((result: { items?: { slug: string; total: number; today: number; last7: number }[] }) => {
        if (cancelled) return;
        const next: Record<string, ScanStats> = {};
        for (const row of result?.items || []) {
          next[row.slug] = { total: row.total, today: row.today, last7: row.last7 };
        }
        setScans(next);
        setScansReady(true);
      })
      .catch(() => {
        if (!cancelled) {
          setScans({});
          setScansReady(true);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [workspaceId]);

  useEffect(() => {
    setActions(
      <Button
        size="sm"
        className="gap-1.5"
        onClick={() => {
          if (!workspaceId) return;
          router.push(workspacePath(workspaceId, "/qr-code/editor"));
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
    router.push(workspacePath(workspaceId, `/qr-code/editor?id=${encodeURIComponent(id)}`));
  }

  async function onDownload(item: StoredIndividualQr) {
    const value = buildQrPayload(item.type, item.fields, publicOrigin);
    if (!value) {
      toast.error("Open this code and fill in its details before downloading");
      return;
    }
    setDownloadingId(item.id);
    try {
      const blob = await renderIndividualQrPng(value, item.design);
      const name = (item.title || "qr-code").replace(/[^\w.-]+/g, "-").replace(/^-|-$/g, "");
      downloadBlob(blob, `${name || "qr-code"}.png`);
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not download");
    } finally {
      setDownloadingId(null);
    }
  }

  async function onDelete(item: StoredIndividualQr) {
    if (!workspaceId) return;
    if (item.fields.hostedSlug) {
      await apiClient
        .delete(`/v1/users/workspaces/${workspaceId}/individual-qr/${item.fields.hostedSlug}/`)
        .catch(() => undefined);
    }
    setItems(deleteIndividualQr(workspaceId, item.id).map(normalizeStoredQr));
  }

  if (!workspaceId || !router.isReady || items === null) {
    return (
      <IndividualWorkspacePage>
        <IndividualPageLoading />
      </IndividualWorkspacePage>
    );
  }

  return (
    <IndividualWorkspacePage>
      {items.length === 0 ? (
        <IndividualEmptyState
          icon={QrCode}
          title="No QR codes yet"
          description="Create a code for a link, contact, WiFi network, file, or anything else you want people to scan."
          action={
            <Button
              size="sm"
              className="gap-1.5"
              onClick={() => router.push(workspacePath(workspaceId, "/qr-code/editor"))}
            >
              <Plus className="h-4 w-4" />
              Create
            </Button>
          }
        />
      ) : (
        <div className="space-y-4">
          <div className="flex items-center justify-between pb-1">
            <div>
              <h2 className="text-base font-semibold text-gray-900">
                QR codes
              </h2>
              <p className="text-xs text-gray-500">
                Generate and track branded QR codes for events, marketing, and products
              </p>
            </div>
            <Button
              size="sm"
              className="gap-1.5"
              onClick={() =>
                router.push(workspacePath(workspaceId, "/qr-code/editor"))
              }
            >
              <Plus className="h-4 w-4" />
              Create
            </Button>
          </div>
          <div className="overflow-hidden rounded-lg border border-gray-200 bg-white">
          <div className="overflow-x-auto">
            <table className="w-full min-w-[860px] text-sm">
              <thead>
                <tr className="border-b border-gray-100 bg-gray-50/80">
                  <th className="h-11 px-4 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Preview
                  </th>
                  <th className="h-11 px-4 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Title
                  </th>
                  <th className="h-11 px-4 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Type
                  </th>
                  <th className="h-11 px-4 text-left text-xs font-semibold uppercase tracking-wide text-gray-500">
                    Scans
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
                  const value = buildQrPayload(item.type, item.fields, publicOrigin);
                  return (
                    <tr key={item.id} className="border-b border-gray-100 last:border-0">
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="flex h-16 w-16 items-center justify-center overflow-hidden rounded-md border border-gray-200 bg-white"
                          onClick={() => openEditor(item.id)}
                        >
                          <IndividualQrPreview value={value} design={item.design} size={48} framed={false} />
                        </button>
                      </td>
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="text-left text-sm font-medium text-gray-900 hover:underline"
                          onClick={() => openEditor(item.id)}
                        >
                          {item.title || "QR code"}
                        </button>
                      </td>
                      <td className="px-4 py-3 text-gray-500">{qrTypeLabel(item.type)}</td>
                      <td className="px-4 py-3">
                        <ScanSummary
                          tracked={typeNeedsHost(item.type) && Boolean(item.fields.hostedSlug)}
                          stats={
                            item.fields.hostedSlug
                              ? scans[item.fields.hostedSlug] ||
                                (scansReady ? { total: 0, today: 0, last7: 0 } : undefined)
                              : undefined
                          }
                        />
                      </td>
                      <td className="px-4 py-3 text-gray-500">{formatCreated(item)}</td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          className="h-8 w-8 text-gray-500 hover:text-gray-900"
                          aria-label={`Share ${item.title}`}
                          disabled={!value}
                          onClick={() => setSharing(item)}
                        >
                          <Share2 className="h-4 w-4" />
                        </Button>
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
                          onClick={() => void onDelete(item)}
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
      <IndividualQrShareDialog
        open={Boolean(sharing)}
        onOpenChange={(open) => {
          if (!open) setSharing(null);
        }}
        title={sharing?.title || "QR code"}
        value={sharing ? buildQrPayload(sharing.type, sharing.fields, publicOrigin) : ""}
        design={sharing?.design}
        workspaceId={workspaceId || ""}
        qrUrl={
          sharing?.fields.hostedSlug
            ? hostedQrUrl(publicOrigin, sharing.fields.hostedSlug)
            : ""
        }
      />
    </IndividualWorkspacePage>
  );
}

QrCodeListPage.getLayout = function getLayout(page: ReactElement) {
  return <BrandKitLayout activeSection="/qr-code">{page}</BrandKitLayout>;
};

export default QrCodeListPage;
