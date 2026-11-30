// @ts-nocheck
import { useCallback, useEffect, useMemo, useState } from "react";
import Link from "next/link";
import toast from "react-hot-toast";

import { EventTabSection } from "@/components/events/event-tab-ui";
import { Button } from "@/components/ui/button";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  DEFAULT_PAGE_SIZE,
  TableListPagination,
} from "@/components/ui/table-list-pagination";
import { buildQrFilterTabs, getQrTypeVisual } from "@/lib/qr-config";
import {
  fetchEventScanLog,
  type QRCodeRecord,
  type QRScanLogEntry,
} from "@/lib/qrCodesService";
import { cn } from "@/lib/utils";


const STATUS_FILTERS = [
  { value: "all", label: "All" },
  { value: "lead_saved", label: "Lead saved" },
  { value: "repeat", label: "Repeat" },
  { value: "vip", label: "VIP" },
] as const;

const STATUS_CONFIG: Record<string, { label: string; className: string }> = {
  lead_saved: {
    label: "Lead saved",
    className: "bg-emerald-50 text-emerald-800",
  },
  contact_saved: {
    label: "Contact saved",
    className: "bg-emerald-50 text-emerald-800",
  },
  vip_alert: {
    label: "VIP alert",
    className: "bg-amber-50 text-amber-900",
  },
  repeat: {
    label: "Repeat scan",
    className: "bg-amber-50 text-amber-800",
  },
  unidentified: {
    label: "Unidentified",
    className: "bg-gray-100 text-gray-600",
  },
};

function formatScanTime(iso: string): string {
  if (!iso) return "—";
  return new Date(iso).toLocaleString([], {
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
  });
}

function formatDevice(
  os: string | null | undefined,
  deviceType: string | null | undefined,
): string {
  const o = (os || "").toLowerCase();
  if (o.includes("ios") || o.includes("iphone") || o.includes("ipad")) {
    return "iOS";
  }
  if (o.includes("android")) {
    return "Android";
  }
  if (deviceType === "desktop") {
    return "Desktop";
  }
  if (deviceType === "tablet") {
    return "Tablet";
  }
  if (deviceType === "mobile") {
    return "Mobile";
  }
  return os || deviceType || "—";
}

function exportScansCsv(scans: QRScanLogEntry[], filename: string) {
  const headers = [
    "#",
    "Time",
    "QR Code",
    "QR Label",
    "Attendee",
    "Company",
    "Device",
    "City",
    "Status",
  ];
  const rows = scans.map((s) => {
    const device = formatDevice(s.os, s.device_type);
    const status = STATUS_CONFIG[s.status]?.label || s.status;
    const qrLabel =
      s.qr_type_label ||
      getQrTypeVisual(s.qr_type, s.qr_custom_type).label;
    return [
      s.row_number,
      formatScanTime(s.scanned_at),
      qrLabel,
      s.qr_label,
      s.attendee_name || "Unknown",
      s.company || "",
      device,
      s.city || "",
      status,
    ];
  });
  const escape = (v: string | number) => {
    const str = String(v ?? "");
    if (/[",\n]/.test(str)) return `"${str.replace(/"/g, '""')}"`;
    return str;
  };
  const csv = [headers, ...rows].map((row) => row.map(escape).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

type ScanRecordLogProps = {
  workspaceId: string;
  eventId: string;
  qrCodes?: QRCodeRecord[];
};

export default function ScanRecordLog({
  workspaceId,
  eventId,
  qrCodes = [],
}: ScanRecordLogProps) {
  const [statusFilter, setStatusFilter] = useState("all");
  const [typeFilter, setTypeFilter] = useState("ALL");
  const [qrCodeFilter, setQrCodeFilter] = useState("all");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(DEFAULT_PAGE_SIZE);
  const [scans, setScans] = useState<QRScanLogEntry[]>([]);
  const [totalScans, setTotalScans] = useState(0);
  const [loading, setLoading] = useState(true);

  const typeTabs = useMemo(() => buildQrFilterTabs(qrCodes), [qrCodes]);

  const load = useCallback(async () => {
    try {
      const offset = (page - 1) * pageSize;
      const data = await fetchEventScanLog(workspaceId, eventId, {
        status: statusFilter === "all" ? undefined : statusFilter,
        qr_type: typeFilter === "ALL" ? undefined : typeFilter,
        qr_code_id: qrCodeFilter === "all" ? undefined : qrCodeFilter,
        limit: pageSize,
        offset,
      });
      setScans(data.scans || []);
      setTotalScans(data.totalScans || 0);
    } catch {
      setScans([]);
      setTotalScans(0);
    } finally {
      setLoading(false);
    }
  }, [workspaceId, eventId, statusFilter, typeFilter, qrCodeFilter, page, pageSize]);

  useEffect(() => {
    setLoading(true);
    void load();
  }, [load]);

  useEffect(() => {
    setPage(1);
  }, [statusFilter, typeFilter, qrCodeFilter]);

  useEffect(() => {
    const refresh = () => {
      if (document.visibilityState === "visible") {
        void load();
      }
    };
    const interval = window.setInterval(refresh, 20000);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      window.clearInterval(interval);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [load]);

  const rangeStart = totalScans === 0 ? 0 : (page - 1) * pageSize + 1;
  const rangeEnd = Math.min(page * pageSize, totalScans);

  const onExport = () => {
    if (!scans.length) {
      toast.error("No scans to export");
      return;
    }
    exportScansCsv(scans, `scan-log-${eventId.slice(0, 8)}.csv`);
    toast.success("CSV downloaded");
  };

  return (
    <EventTabSection
      title="Scan record log"
      action={
        <Button
          variant="outline"
          size="sm"
          type="button"
          className="h-8 text-xs"
          onClick={onExport}
        >
          Export CSV
        </Button>
      }
    >
      <div className="mb-3 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <Select value={qrCodeFilter} onValueChange={setQrCodeFilter}>
            <SelectTrigger className="h-8 w-[180px] text-xs">
              <SelectValue placeholder="All QR codes" />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="all">All QR codes</SelectItem>
              {qrCodes.map((qr) => (
                <SelectItem key={qr.id} value={qr.id}>
                  {qr.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select value={typeFilter} onValueChange={setTypeFilter}>
            <SelectTrigger className="h-8 w-[160px] text-xs">
              <SelectValue placeholder="All types" />
            </SelectTrigger>
            <SelectContent>
              {typeTabs.map((tab) => (
                <SelectItem key={tab.value} value={tab.value}>
                  {tab.label}
                  {tab.count > 0 ? ` (${tab.count})` : ""}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div
            className="flex flex-wrap items-center gap-0.5"
            role="tablist"
            aria-label="Scan status"
          >
            {STATUS_FILTERS.map((f) => {
              const isActive = statusFilter === f.value;
              return (
                <button
                  key={f.value}
                  type="button"
                  role="tab"
                  aria-selected={isActive}
                  onClick={() => setStatusFilter(f.value)}
                  className={cn(
                    "rounded-md px-3 py-2 text-sm font-medium transition-colors",
                    isActive
                      ? "bg-gray-100 text-gray-900"
                      : "text-gray-500 hover:bg-gray-50 hover:text-gray-800",
                  )}
                >
                  {f.label}
                </button>
              );
            })}
          </div>
          <span className="text-xs text-gray-500">
            {totalScans.toLocaleString()} total · Live updating
          </span>
        </div>
      </div>

      <div className="-mx-4 overflow-x-auto border-t border-gray-100">
        <table className="w-full min-w-[880px] border-collapse text-sm">
          <thead>
            <tr className="border-b border-gray-100 bg-gray-50/80 text-left text-[11px] font-semibold uppercase tracking-wide text-gray-500">
              <th className="px-4 py-2.5">#</th>
              <th className="px-4 py-2.5">Time</th>
              <th className="px-4 py-2.5">QR code</th>
              <th className="px-4 py-2.5">Attendee</th>
              <th className="px-4 py-2.5">Company</th>
              <th className="px-4 py-2.5">Device</th>
              <th className="px-4 py-2.5">City</th>
              <th className="px-4 py-2.5">Status</th>
              <th className="px-4 py-2.5" />
            </tr>
          </thead>
          <tbody>
            {loading ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-sm text-gray-500">
                  Loading…
                </td>
              </tr>
            ) : scans.length === 0 ? (
              <tr>
                <td colSpan={9} className="px-4 py-8 text-center text-sm text-gray-500">
                  No scans yet
                </td>
              </tr>
            ) : (
              scans.map((scan) => {
                const qrCfg = getQrTypeVisual(scan.qr_type, scan.qr_custom_type);
                const TypeIcon = qrCfg.icon;
                const statusCfg =
                  STATUS_CONFIG[scan.status] || STATUS_CONFIG.unidentified;
                const device = formatDevice(scan.os, scan.device_type);
                const hasLead = Boolean(scan.lead_id);

                return (
                  <tr
                    key={scan.id}
                    className={cn(
                      "border-b border-gray-100 transition-colors hover:bg-gray-50/80",
                      scan.status === "vip_alert" && "bg-amber-50/30",
                    )}
                  >
                    <td className="px-4 py-2.5 text-xs text-gray-400">
                      {scan.row_number}
                    </td>
                    <td className="px-4 py-2.5 text-sm text-gray-900">
                      {formatScanTime(scan.scanned_at)}
                    </td>
                    <td className="px-4 py-2.5">
                      <div>
                        <span
                          className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
                          style={{ background: qrCfg.bg, color: qrCfg.color }}
                        >
                          <TypeIcon className="h-3 w-3 shrink-0" aria-hidden />
                          {scan.qr_type_label || qrCfg.label}
                        </span>
                        <p className="mt-0.5 text-xs text-gray-500">{scan.qr_label}</p>
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-sm text-gray-900">
                      {scan.attendee_name || (
                        <span className="text-gray-400">Unknown</span>
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-sm text-gray-600">
                      {scan.company || "—"}
                    </td>
                    <td className="px-4 py-2.5 text-sm text-gray-600">
                      {device}
                    </td>
                    <td className="px-4 py-2.5 text-sm text-gray-600">
                      {scan.city || "—"}
                    </td>
                    <td className="px-4 py-2.5">
                      <span
                        className={cn(
                          "inline-flex rounded-full px-2 py-0.5 text-[11px] font-medium",
                          statusCfg.className,
                        )}
                      >
                        {statusCfg.label}
                      </span>
                    </td>
                    <td className="px-4 py-2.5">
                      {hasLead ? (
                        <Link
                          href={`/events/${workspaceId}/leads/edit/${scan.lead_id}`}
                          className="text-xs font-medium text-[#8061FF] hover:underline"
                        >
                          View
                        </Link>
                      ) : (
                        <span className="text-gray-300">—</span>
                      )}
                    </td>
                  </tr>
                );
              })
            )}
          </tbody>
        </table>
      </div>

      <TableListPagination
        className="mt-4 px-1"
        rangeStart={rangeStart}
        rangeEnd={rangeEnd}
        totalCount={totalScans}
        itemLabel="scans"
        loading={loading}
        prevDisabled={page <= 1}
        nextDisabled={page * pageSize >= totalScans}
        onPrevPage={() => setPage((p) => Math.max(1, p - 1))}
        onNextPage={() => setPage((p) => p + 1)}
        pageSize={pageSize}
        onPageSizeChange={(size) => {
          setPageSize(size);
          setPage(1);
        }}
      />
    </EventTabSection>
  );
}
