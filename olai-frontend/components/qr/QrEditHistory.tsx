// @ts-nocheck
import { useCallback, useEffect, useState } from "react";
import { HiOutlineArrowPath } from "react-icons/hi2";
import { formatDistanceToNow } from "date-fns";
import toast from "react-hot-toast";

import { Button } from "@/components/ui/button";
import { UserAvatar } from "@/components/ui/user-avatar";
import {
  fetchQrCodeActivity,
  revertQrCode,
  type QRCodeActivityEntry,
  type QRCodeRecord,
} from "@/lib/qrCodesService";
import { cn } from "@/lib/utils";

const FIELD_LABELS: Record<string, string> = {
  label: "Label",
  destination: "Destination URL",
  design_config: "QR design",
  is_enabled: "Status",
};

function formatValue(
  field: string,
  value: unknown,
  summary?: string,
): string {
  if (summary) return summary;
  if (value === null || value === undefined || value === "") {
    return "—";
  }
  if (field === "is_enabled") {
    return value ? "Active" : "Disabled";
  }
  if (field === "destination" && typeof value === "string") {
    return value.length > 48 ? `${value.slice(0, 48)}…` : value;
  }
  if (typeof value === "object") {
    return "Custom design";
  }
  return String(value);
}

function ChangeRow({
  field,
  entry,
}: {
  field: string;
  entry: { old?: unknown; new?: unknown; old_summary?: string; new_summary?: string };
}) {
  const label = FIELD_LABELS[field] || field.replace(/_/g, " ");
  const oldDisplay = formatValue(field, entry.old, entry.old_summary);
  const newDisplay = formatValue(field, entry.new, entry.new_summary);

  return (
    <div className="rounded-lg bg-gray-50 px-3 py-2 text-xs">
      <p className="font-medium text-gray-700">{label}</p>
      <p className="mt-1 text-gray-600">
        <span className="text-gray-500">{oldDisplay}</span>
        <span className="mx-1.5 text-gray-400">→</span>
        <span className="font-medium text-gray-900">{newDisplay}</span>
      </p>
    </div>
  );
}

type QrEditHistoryProps = {
  workspaceId: string;
  qrCode: QRCodeRecord;
  onReverted: (qr: QRCodeRecord) => void;
  /** When true, omit outer border (used inside Edit modal History tab). */
  embedded?: boolean;
};

export default function QrEditHistory({
  workspaceId,
  qrCode,
  onReverted,
  embedded = false,
}: QrEditHistoryProps) {
  const [items, setItems] = useState<QRCodeActivityEntry[]>([]);
  const [loading, setLoading] = useState(true);
  const [revertingId, setRevertingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const data = await fetchQrCodeActivity(workspaceId, qrCode.id);
      setItems(data);
    } catch {
      setItems([]);
    } finally {
      setLoading(false);
    }
  }, [workspaceId, qrCode.id]);

  useEffect(() => {
    void load();
  }, [load]);

  const onRevert = async (activityId: string) => {
    setRevertingId(activityId);
    try {
      const updated = await revertQrCode(workspaceId, qrCode.id, activityId);
      onReverted(updated);
      toast.success("Reverted to previous version");
      void load();
    } catch (e: any) {
      toast.error(e?.message || "Revert failed");
    } finally {
      setRevertingId(null);
    }
  };

  const editableEntries = items.filter(
    (item) =>
      (item.action === "qr_updated" || item.action === "qr_reverted") &&
      item.changes &&
      Object.keys(item.changes).some((k) => !k.startsWith("_")),
  );

  return (
    <div
      className={cn(
        embedded ? "" : "rounded-xl border border-gray-200 bg-white",
      )}
    >
      <div className={cn(embedded ? "pb-3" : "border-b border-gray-100 px-4 py-3")}>
        <h4 className="text-sm font-semibold text-gray-900">Edit history</h4>
        <p className="mt-0.5 text-xs text-gray-500">
          See what changed and revert to a previous version if needed.
        </p>
      </div>

      <div className={cn(embedded ? "" : "max-h-[280px] overflow-y-auto p-3")}>
        {loading ? (
          <p className="py-6 text-center text-sm text-gray-500">Loading history…</p>
        ) : editableEntries.length === 0 ? (
          <p className="py-6 text-center text-sm text-gray-500">No edits yet</p>
        ) : (
          <ul className="space-y-3">
            {editableEntries.map((item) => {
              const changeFields = Object.entries(item.changes || {}).filter(
                ([key]) => !key.startsWith("_"),
              );
              const canRevert = item.action === "qr_updated" || item.action === "qr_reverted";

              return (
                <li
                  key={item.id}
                  className="rounded-lg border border-gray-100 p-3"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-start gap-2">
                      <UserAvatar
                        name={item.created_by}
                        email={item.created_by_email}
                        src={item.created_by_avatar_url}
                        toneSeed={item.created_by_email || item.created_by}
                        size="sm"
                        className="h-7 w-7 shrink-0 text-[10px]"
                      />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-gray-900">
                          {item.created_by || "Someone"}
                          <span className="font-normal text-gray-500">
                            {" · "}
                            {item.created_at
                              ? formatDistanceToNow(new Date(item.created_at), {
                                  addSuffix: true,
                                })
                              : ""}
                          </span>
                        </p>
                        {item.details ? (
                          <p className="mt-0.5 text-xs text-gray-600">{item.details}</p>
                        ) : null}
                      </div>
                    </div>
                    {canRevert ? (
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="h-7 shrink-0 gap-1 px-2 text-xs"
                        disabled={revertingId === item.id}
                        onClick={() => void onRevert(item.id)}
                      >
                        <HiOutlineArrowPath className="h-3.5 w-3.5" />
                        {revertingId === item.id ? "Reverting…" : "Revert"}
                      </Button>
                    ) : null}
                  </div>
                  <div className={cn("mt-2 space-y-1.5", changeFields.length ? "" : "hidden")}>
                    {changeFields.map(([field, entry]) => (
                      <ChangeRow key={field} field={field} entry={entry} />
                    ))}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </div>
  );
}
