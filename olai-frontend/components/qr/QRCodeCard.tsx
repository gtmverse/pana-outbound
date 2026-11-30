// @ts-nocheck
import type { ComponentType } from "react";
import { BarChart3, ChevronDown, Download, Pencil } from "lucide-react";

import { Button } from "@/components/ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Switch } from "@/components/ui/switch";
import StyledQrCode from "@/components/qr/StyledQrCode";
import { getQrTypeVisual } from "@/lib/qr-config";
import type { QRCodeRecord } from "@/lib/qrCodesService";
import { cn } from "@/lib/utils";

const CARD_QR_SIZE = 120;

type QRCodeCardProps = {
  qrCode: QRCodeRecord;
  publicUrl: string;
  onToggle: (enabled: boolean) => void;
  onEdit: () => void;
  onDownloadPng: () => void;
  onDownloadSvg: () => void;
  onViewAnalytics: () => void;
};

export default function QRCodeCard({
  qrCode,
  publicUrl,
  onToggle,
  onEdit,
  onDownloadPng,
  onDownloadSvg,
  onViewAnalytics,
}: QRCodeCardProps) {
  const cfg = getQrTypeVisual(qrCode.type, qrCode.custom_type);
  const TypeIcon = cfg.icon as ComponentType<{ className?: string; style?: React.CSSProperties }>;

  const totalScans = qrCode.scan_count ?? 0;
  const uniqueScans = qrCode.unique_scan_count ?? 0;

  return (
    <div
      className={cn(
        "rounded-xl border border-gray-200/90 bg-white px-4 py-3",
        !qrCode.is_enabled && "opacity-60",
      )}
    >
      <div className="flex flex-col gap-4 md:flex-row md:items-center md:gap-5">
        <div className="flex min-w-0 flex-1 items-center gap-4">
          <div
            className="flex shrink-0 items-center justify-center rounded-lg border border-gray-100 bg-white p-1"
            style={{ width: CARD_QR_SIZE + 8, height: CARD_QR_SIZE + 8 }}
          >
            <StyledQrCode
              value={publicUrl}
              design={qrCode.design_config}
              size={CARD_QR_SIZE}
              margin={2}
            />
          </div>
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <div
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg"
                style={{ background: cfg.bg, color: cfg.color }}
              >
                <TypeIcon className="h-4 w-4" aria-hidden />
              </div>
              <p className="truncate text-sm font-semibold text-gray-900">{qrCode.label}</p>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              <span
                className="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium"
                style={{ background: cfg.bg, color: cfg.color }}
              >
                <TypeIcon className="h-3 w-3" aria-hidden />
                {cfg.label}
              </span>
              {qrCode.gated ? (
                <span className="inline-flex rounded-md bg-purple-50 px-2 py-0.5 text-[11px] font-medium text-purple-700">
                  Gated
                </span>
              ) : null}
              {qrCode.activation_name ? (
                <span className="inline-flex rounded-md bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">
                  {qrCode.activation_name}
                </span>
              ) : null}
              {qrCode.max_scans ? (
                <span className="inline-flex rounded-md bg-gray-100 px-2 py-0.5 text-[11px] font-medium text-gray-600">
                  Max {qrCode.max_scans}
                </span>
              ) : null}
            </div>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-4 md:shrink-0 md:justify-end md:gap-5 lg:gap-6">
          <div className="flex gap-6 text-center">
            <div>
              <p className="text-xl font-bold tabular-nums leading-none text-gray-900">
                {totalScans.toLocaleString()}
              </p>
              <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-gray-500">
                Total
              </p>
            </div>
            <div>
              <p className="text-xl font-bold tabular-nums leading-none text-gray-900">
                {uniqueScans.toLocaleString()}
              </p>
              <p className="mt-1 text-[10px] font-medium uppercase tracking-wide text-gray-500">
                Unique
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <DropdownMenu modal={false}>
              <DropdownMenuTrigger asChild>
                <Button type="button" size="sm" className="h-8 gap-1 text-xs">
                  <Download className="h-3.5 w-3.5" />
                  Download
                  <ChevronDown className="h-3.5 w-3.5 opacity-70" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end">
                <DropdownMenuItem className="cursor-pointer text-sm" onClick={onDownloadPng}>
                  Download PNG
                </DropdownMenuItem>
                <DropdownMenuItem className="cursor-pointer text-sm" onClick={onDownloadSvg}>
                  Download SVG
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1 text-xs"
              onClick={onEdit}
            >
              <Pencil className="h-3.5 w-3.5" />
              Edit
            </Button>
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-8 gap-1 text-xs"
              onClick={onViewAnalytics}
            >
              <BarChart3 className="h-3.5 w-3.5" />
              Report
            </Button>
            <Switch
              checked={qrCode.is_enabled}
              onCheckedChange={onToggle}
              aria-label="Enable QR code"
            />
          </div>
        </div>
      </div>
    </div>
  );
}
