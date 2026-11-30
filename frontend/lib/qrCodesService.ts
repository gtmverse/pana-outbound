import apiClient from "@/lib/apiClient";
import type { QrDesignConfig } from "@/lib/qr-design-config";

export type QRCodeRecord = {
  id: string;
  event_id: string;
  type: string;
  custom_type?: string | null;
  type_label?: string;
  label: string;
  slug: string;
  destination: string;
  is_enabled: boolean;
  gated: boolean;
  max_scans: number | null;
  expires_at: string | null;
  activation?: string | null;
  activation_name?: string | null;
  design_config?: QrDesignConfig | null;
  created_at: string;
  updated_at: string;
  scan_count: number;
  unique_scan_count: number;
};

export type QRScanAnalytics = {
  totalScans: number;
  uniqueScans: number;
  repeatScans?: number;
  byHour: { hour: string; count: number }[];
  byDay: { date: string; count: number }[];
  byDayUnique?: { date: string; count: number }[];
  byDevice: { device_type: string | null; count: number }[];
  byCountry: { country: string | null; count: number }[];
  recentScans: Record<string, unknown>[];
};

export type QRSparklinePoint = { date: string; count: number };

export type EventQRAnalytics = {
  sparkline_total: QRSparklinePoint[];
  sparkline_unique: QRSparklinePoint[];
  sparkline_active: QRSparklinePoint[];
};

export type QRScanLogEntry = {
  id: string;
  row_number: number;
  scanned_at: string;
  qr_code_id: string;
  qr_type: string;
  qr_custom_type?: string | null;
  qr_type_label?: string;
  qr_label: string;
  attendee_name: string | null;
  company: string | null;
  device_type: string | null;
  os: string | null;
  city: string | null;
  country: string | null;
  status: "lead_saved" | "contact_saved" | "vip_alert" | "repeat" | "unidentified";
  lead_id: string | null;
  is_unique: boolean;
  is_vip: boolean;
};

export type QRScanLogResponse = {
  totalScans: number;
  scans: QRScanLogEntry[];
  limit?: number;
  offset?: number;
};

export async function listEventQrCodes(
  workspaceId: string,
  eventId: string,
): Promise<QRCodeRecord[]> {
  const data = await apiClient.get(
    `/v1/${workspaceId}/events/${eventId}/qrcodes/`,
  );
  return Array.isArray(data) ? data : data?.results ?? [];
}

export async function createEventQrCode(
  workspaceId: string,
  eventId: string,
  payload: Record<string, unknown>,
): Promise<QRCodeRecord> {
  return apiClient.post(
    `/v1/${workspaceId}/events/${eventId}/qrcodes/`,
    payload,
  );
}

export type QRCodeActivityEntry = {
  id: string;
  action: string;
  created_at: string;
  created_by?: string | null;
  created_by_email?: string | null;
  created_by_avatar_url?: string | null;
  details?: string;
  changes?: Record<
    string,
    {
      old?: unknown;
      new?: unknown;
      old_summary?: string;
      new_summary?: string;
    }
  >;
};

export async function fetchQrCodeActivity(
  workspaceId: string,
  qrCodeId: string,
): Promise<QRCodeActivityEntry[]> {
  const data = await apiClient.get(
    `/v1/${workspaceId}/qrcodes/${qrCodeId}/activity/`,
  );
  return Array.isArray(data) ? data : [];
}

export async function revertQrCode(
  workspaceId: string,
  qrCodeId: string,
  activityId: string,
): Promise<QRCodeRecord> {
  return apiClient.post(
    `/v1/${workspaceId}/qrcodes/${qrCodeId}/revert/`,
    { activity_id: activityId },
  );
}

export async function getQrCode(
  workspaceId: string,
  id: string,
): Promise<QRCodeRecord> {
  return apiClient.get(`/v1/${workspaceId}/qrcodes/${id}/`);
}

export async function updateQrCode(
  workspaceId: string,
  id: string,
  payload: Partial<QRCodeRecord>,
): Promise<QRCodeRecord> {
  return apiClient.patch(`/v1/${workspaceId}/qrcodes/${id}/`, payload);
}

/** Merge a partial API update into an existing QR record (safety net). */
export function mergeQrCodeRecord(
  existing: QRCodeRecord,
  updated: Partial<QRCodeRecord>,
): QRCodeRecord {
  return {
    ...existing,
    ...updated,
    label: updated.label ?? existing.label,
    destination: updated.destination ?? existing.destination,
    design_config:
      updated.design_config !== undefined
        ? updated.design_config
        : existing.design_config,
    scan_count: updated.scan_count ?? existing.scan_count ?? 0,
    unique_scan_count:
      updated.unique_scan_count ?? existing.unique_scan_count ?? 0,
  };
}

export async function deleteQrCode(
  workspaceId: string,
  id: string,
): Promise<void> {
  await apiClient.delete(`/v1/${workspaceId}/qrcodes/${id}/`);
}

export async function fetchQrScans(
  workspaceId: string,
  id: string,
  opts?: { days?: number },
): Promise<QRScanAnalytics> {
  return apiClient.get(`/v1/${workspaceId}/qrcodes/${id}/scans/`, {
    params: opts,
  });
}

export async function fetchEventQrAnalytics(
  workspaceId: string,
  eventId: string,
  opts?: { days?: number },
): Promise<EventQRAnalytics> {
  return apiClient.get(
    `/v1/${workspaceId}/events/${eventId}/qrcodes/analytics/`,
    { params: opts },
  );
}

export async function fetchEventScanLog(
  workspaceId: string,
  eventId: string,
  opts?: {
    status?: string;
    qr_type?: string;
    qr_code_id?: string;
    limit?: number;
    offset?: number;
  },
): Promise<QRScanLogResponse> {
  return apiClient.get(
    `/v1/${workspaceId}/events/${eventId}/qrcodes/scans/`,
    { params: opts },
  );
}

export async function downloadQrExport(
  workspaceId: string,
  id: string,
  format: "png" | "svg",
  filename: string,
): Promise<void> {
  const blob = await apiClient.getBlob(
    `/v1/${workspaceId}/qrcodes/${id}/export/`,
    { params: { export_format: format } },
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export async function downloadBulkQrExport(
  workspaceId: string,
  eventId: string,
): Promise<void> {
  const blob = await apiClient.getBlob(
    `/v1/${workspaceId}/events/${eventId}/qrcodes/export-zip/`,
  );
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "qr-codes.zip";
  a.click();
  URL.revokeObjectURL(url);
}

export async function lookupBadgeLead(
  workspaceId: string,
  payload: { event_id: string; slug: string },
): Promise<{
  lead_id: string;
  name?: string;
  email?: string;
  company?: string;
  tier?: string;
  source?: string;
  event_id?: string;
  checked_in?: boolean;
  slug?: string;
  [key: string]: unknown;
}> {
  return apiClient.post(`/v1/${workspaceId}/qrcodes/scans/lookup/`, payload);
}

export async function qrCheckin(
  workspaceId: string,
  payload: {
    lead_id: string;
    qr_code_id?: string;
    action: "checkin" | "add_lead";
  },
): Promise<{
  status: string;
  lead_id?: string;
  checked_in?: boolean;
  already_checked_in?: boolean;
  name?: string;
  event_id?: string | null;
}> {
  return apiClient.post(`/v1/${workspaceId}/qrcodes/checkin/`, payload);
}

export async function getEventCheckinStats(
  workspaceId: string,
  eventId: string,
): Promise<{
  registered_count: number;
  checked_in_count: number;
  registered_checked_in_count: number;
  not_checked_in_count: number;
  checked_in_pct: number;
}> {
  return apiClient.get(`/v1/${workspaceId}/events/${eventId}/checkin-stats/`);
}
