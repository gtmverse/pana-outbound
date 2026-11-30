// @ts-nocheck
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import toast from "react-hot-toast";

import { Button } from "@/components/ui/button";
import {
  EventMetricGrid,
  EventTabEmptyState,
} from "@/components/events/event-tab-ui";
import QRCodeCard from "@/components/qr/QRCodeCard";
import CreateQRModal from "@/components/qr/CreateQRModal";
import EditQRModal from "@/components/qr/EditQRModal";
import QrFilterTabs from "@/components/qr/QrFilterTabs";
import { QrMetricTile, QrSparkline } from "@/components/qr/QrMetricTile";
import ScanAnalyticsPanel from "@/components/qr/ScanAnalyticsPanel";
import ScanRecordLog from "@/components/qr/ScanRecordLog";
import ShareQrDialog from "@/components/qr/ShareQrDialog";
import StaffScannerDialog from "@/components/qr/StaffScannerDialog";
import { buildQrFilterTabs, matchesQrFilter } from "@/lib/qr-config";
import { downloadStyledQr, normalizeQrDesign } from "@/lib/qr-design-config";
import {
  downloadBulkQrExport,
  downloadQrExport,
  fetchEventQrAnalytics,
  listEventQrCodes,
  updateQrCode,
  mergeQrCodeRecord,
  type EventQRAnalytics,
  type QRCodeRecord,
} from "@/lib/qrCodesService";
import { getTrackableQrShareUrl } from "@/lib/trackableQrUrl";
import { recordDetailCardClass } from "@/lib/record-detail-ui";
import { cn } from "@/lib/utils";

import type { ScopedPermissions } from "@/lib/permissions";

type EventTrackableQrSectionProps = {
  workspaceId: string;
  eventId: string;
  eventName?: string;
  eventPublicUrl: string;
  landingShareUrl?: string;
  landingEnabled?: boolean;
  workspaceSlug?: string | null;
  subdomainEnabled?: boolean;
  permissions?: ScopedPermissions;
  leadsPermissions?: ScopedPermissions;
};

export default function EventTrackableQrSection({
  workspaceId,
  eventId,
  eventName,
  eventPublicUrl,
  landingShareUrl = "",
  landingEnabled = false,
  workspaceSlug,
  subdomainEnabled,
  permissions,
  leadsPermissions,
}: EventTrackableQrSectionProps) {
  const router = useRouter();
  const landingQrRef = useRef<HTMLDivElement>(null);
  const [shareDialogOpen, setShareDialogOpen] = useState(false);
  const [copiedLanding, setCopiedLanding] = useState(false);
  const [items, setItems] = useState<QRCodeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [filter, setFilter] = useState("ALL");
  const [createOpen, setCreateOpen] = useState(false);
  const [editQr, setEditQr] = useState<QRCodeRecord | null>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const editQrRef = useRef<QRCodeRecord | null>(null);
  editQrRef.current = editQr;
  const [analyticsId, setAnalyticsId] = useState<string | null>(null);
  const [analyticsLabel, setAnalyticsLabel] = useState("");
  const [analyticsOpen, setAnalyticsOpen] = useState(false);
  const [sparklines, setSparklines] = useState<EventQRAnalytics | null>(null);

  const canCreateQr = !permissions || permissions.canCreate;
  const canEditQr = !permissions || permissions.canEdit;
  const canDeleteQr = !permissions || permissions.canDelete;
  const canUseStaffScanner = !leadsPermissions || leadsPermissions.canEdit;

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [data, analytics] = await Promise.all([
        listEventQrCodes(workspaceId, eventId),
        fetchEventQrAnalytics(workspaceId, eventId, { days: 7 }).catch(() => null),
      ]);
      setItems(data);
      setSparklines(analytics);
    } catch {
      toast.error("Failed to load QR codes");
    }
    setLoading(false);
  }, [workspaceId, eventId]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    if (router.query.scanner !== "1") return;
    setScannerOpen(true);
    const q = { ...router.query };
    delete q.scanner;
    void router.replace({ pathname: router.pathname, query: q }, undefined, {
      shallow: true,
    });
  }, [router.query.scanner, router.pathname, router]);

  // Refresh counts after a scan (user returns from phone / share tab).
  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible" && !editQrRef.current) {
        void load();
      }
    };
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);

  const filtered = useMemo(() => {
    return items.filter((q) => matchesQrFilter(q, filter));
  }, [items, filter]);

  const filterTabs = useMemo(() => buildQrFilterTabs(items), [items]);

  useEffect(() => {
    if (!filterTabs.some((t) => t.value === filter)) {
      setFilter("ALL");
    }
  }, [filterTabs, filter]);

  const stats = useMemo(() => {
    const active = items.filter((q) => q.is_enabled).length;
    const totalScans = items.reduce((s, q) => s + (q.scan_count || 0), 0);
    const uniqueScans = items.reduce((s, q) => s + (q.unique_scan_count || 0), 0);
    return { active, totalScans, uniqueScans };
  }, [items]);

  const onToggle = async (qr: QRCodeRecord, enabled: boolean) => {
    try {
      const updated = await updateQrCode(workspaceId, qr.id, {
        is_enabled: enabled,
      });
      setItems((prev) =>
        prev.map((x) => (x.id === qr.id ? mergeQrCodeRecord(x, updated) : x)),
      );
    } catch {
      toast.error("Failed to update QR code");
    }
  };

  const onBulkExport = async () => {
    try {
      await downloadBulkQrExport(workspaceId, eventId);
      toast.success("Download started");
    } catch {
      toast.error("Bulk export failed");
    }
  };

  const landingPageShareUrl = landingShareUrl || eventPublicUrl;

  const copyShareUrl = async () => {
    if (!landingPageShareUrl) return;
    await navigator.clipboard.writeText(landingPageShareUrl);
    setCopiedLanding(true);
    setTimeout(() => setCopiedLanding(false), 2000);
    toast.success("Link copied");
  };

  const downloadShareQr = () => {
    const canvas = landingQrRef.current?.querySelector("canvas");
    if (!canvas) {
      toast.error("QR is not ready yet.");
      return;
    }
    const dataUrl = canvas.toDataURL("image/png");
    const a = document.createElement("a");
    a.href = dataUrl;
    a.download = `event-${eventId}-landing-qr.png`;
    a.click();
    toast.success("QR downloaded");
  };

  return (
    <div className="space-y-6">
      <section className="space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h3 className="text-sm font-semibold text-gray-900">
            Trackable QR codes
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              disabled={!landingEnabled || !landingPageShareUrl}
              onClick={() => setShareDialogOpen(true)}
            >
              Landing page link
            </Button>
            {canUseStaffScanner ? (
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => setScannerOpen(true)}
            >
              Staff scanner
            </Button>
            ) : null}
            {canEditQr ? (
            <Button
              variant="outline"
              size="sm"
              className="h-8 text-xs"
              onClick={() => void onBulkExport()}
            >
              Export all
            </Button>
            ) : null}
            {canCreateQr ? (
            <Button size="sm" className="h-8 text-xs" onClick={() => setCreateOpen(true)}>
              Create QR code
            </Button>
            ) : null}
          </div>
        </div>

        <EventMetricGrid columns={3}>
          <QrMetricTile
            label="Active codes"
            value={stats.active}
            sparkline={
              <QrSparkline
                data={sparklines?.sparkline_active ?? []}
                stroke="#6366f1"
                fillId="qrActiveSpark"
              />
            }
          />
          <QrMetricTile
            label="Total scans"
            value={stats.totalScans.toLocaleString()}
            sparkline={
              <QrSparkline
                data={sparklines?.sparkline_total ?? []}
                stroke="#0ea5e9"
                fillId="qrTotalSpark"
              />
            }
          />
          <QrMetricTile
            label="Unique scans"
            value={stats.uniqueScans.toLocaleString()}
            sparkline={
              <QrSparkline
                data={sparklines?.sparkline_unique ?? []}
                stroke="#22c55e"
                fillId="qrUniqueSpark"
              />
            }
          />
        </EventMetricGrid>

        <QrFilterTabs tabs={filterTabs} value={filter} onChange={setFilter} />

      {loading ? (
        <p className="text-sm text-gray-500">Loading QR codes…</p>
      ) : filtered.length === 0 ? (
        <EventTabEmptyState
          title="No QR codes yet"
          className={cn(
            recordDetailCardClass,
            "border-solid",
          )}
          action={
            canCreateQr ? (
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              Create QR code
            </Button>
            ) : null
          }
        />
      ) : (
        <div className="space-y-3">
          {filtered.map((qr) => {
            const publicUrl = getTrackableQrShareUrl({
              slug: qr.slug,
              workspaceSlug,
              subdomainEnabled,
            });
            return (
              <QRCodeCard
                key={qr.id}
                qrCode={qr}
                publicUrl={publicUrl}
                onToggle={(enabled) => void onToggle(qr, enabled)}
                onEdit={() => {
                  const latest = items.find((x) => x.id === qr.id) ?? qr;
                  setEditQr({ ...latest });
                }}
                onDownloadPng={() => {
                  const url = getTrackableQrShareUrl({
                    slug: qr.slug,
                    workspaceSlug,
                    subdomainEnabled,
                  });
                  if (qr.design_config) {
                    void downloadStyledQr(
                      url,
                      normalizeQrDesign(qr.design_config),
                      "png",
                      `${qr.slug}.png`,
                    );
                  } else {
                    void downloadQrExport(workspaceId, qr.id, "png", `${qr.slug}.png`);
                  }
                }}
                onDownloadSvg={() => {
                  const url = getTrackableQrShareUrl({
                    slug: qr.slug,
                    workspaceSlug,
                    subdomainEnabled,
                  });
                  if (qr.design_config) {
                    void downloadStyledQr(
                      url,
                      normalizeQrDesign(qr.design_config),
                      "svg",
                      `${qr.slug}.svg`,
                    );
                  } else {
                    void downloadQrExport(workspaceId, qr.id, "svg", `${qr.slug}.svg`);
                  }
                }}
                onViewAnalytics={() => {
                  setAnalyticsId(qr.id);
                  setAnalyticsLabel(qr.label);
                  setAnalyticsOpen(true);
                }}
              />
            );
          })}
        </div>
      )}
      </section>

      <ShareQrDialog
        open={shareDialogOpen}
        kind="landing"
        url={landingPageShareUrl}
        copied={copiedLanding}
        onOpenChange={setShareDialogOpen}
        onCopy={() => void copyShareUrl()}
        qrRef={landingQrRef}
        onDownload={downloadShareQr}
      />

      <ScanRecordLog workspaceId={workspaceId} eventId={eventId} qrCodes={items} />

      <CreateQRModal
        open={createOpen}
        onOpenChange={setCreateOpen}
        workspaceId={workspaceId}
        eventId={eventId}
        eventPublicUrl={eventPublicUrl}
        workspaceSlug={workspaceSlug}
        subdomainEnabled={subdomainEnabled}
        onCreated={(qr) => {
          setItems((prev) => [qr, ...prev]);
        }}
      />

      <EditQRModal
        open={editQr !== null}
        onOpenChange={(open) => {
          if (!open) setEditQr(null);
        }}
        workspaceId={workspaceId}
        qrCode={editQr}
        publicUrl={
          editQr
            ? getTrackableQrShareUrl({
                slug: editQr.slug,
                workspaceSlug,
                subdomainEnabled,
              })
            : ""
        }
        onUpdated={(updated) => {
          setItems((prev) =>
            prev.map((x) => {
              if (x.id !== updated.id) return x;
              return mergeQrCodeRecord(x, updated);
            }),
          );
          setEditQr((prev) =>
            prev?.id === updated.id ? mergeQrCodeRecord(prev, updated) : prev,
          );
        }}
      />

      <ScanAnalyticsPanel
        open={analyticsOpen}
        onOpenChange={setAnalyticsOpen}
        workspaceId={workspaceId}
        qrCodeId={analyticsId}
        qrLabel={analyticsLabel}
      />

      <StaffScannerDialog
        open={scannerOpen}
        onOpenChange={setScannerOpen}
        workspaceId={workspaceId}
        eventId={eventId}
      />
    </div>
  );
}
