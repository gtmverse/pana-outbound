import { useCallback, useState } from "react";
import useSWR from "swr";
import apiClient from "@/lib/apiClient";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import { Button } from "@/components/ui/button";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";

/** Individual plans cannot hold more than this many contacts in total. */
export const INDIVIDUAL_CONTACTS_CAP = 1000;

function formatCount(value: number) {
  return value.toLocaleString("en-US");
}

export function isContactsQuotaError(error: unknown) {
  const err = error as {
    code?: string;
    message?: string;
    details?: Record<string, unknown>;
    response?: { data?: Record<string, unknown> };
    data?: Record<string, unknown>;
  } | null;
  const body = err?.details || err?.response?.data || err?.data || {};
  if (body.limit_key === "contacts") return true;
  const code = body.code || err?.code;
  const message = String(
    body.error || body.message || err?.message || "",
  ).toLowerCase();
  return code === "quota_exceeded" && message.includes("contact");
}

export function useIndividualContactsLimit(workspaceId?: string | null) {
  const { data: userData } = useSWR("user-profile", () => apiClient.getMe());
  const { data: billing } = useSWR(
    workspaceId ? ["workspace-billing", workspaceId] : null,
    () => apiClient.getWorkspaceBilling(workspaceId),
  );
  const segment =
    billing?.usage?.segment ||
    billing?.entitlements?.segment ||
    billing?.plan_segment ||
    getPlanSegmentFromMe(userData);
  const isIndividual = segment === "individual";
  const rawLimit = billing?.usage?.contacts?.limit;
  const limit =
    rawLimit == null
      ? isIndividual
        ? INDIVIDUAL_CONTACTS_CAP
        : null
      : Math.min(Number(rawLimit), isIndividual ? INDIVIDUAL_CONTACTS_CAP : Number(rawLimit));
  const used = Number(billing?.usage?.contacts?.used ?? 0);
  const blocked = Boolean(
    isIndividual && billing && limit != null && used >= limit,
  );
  const [open, setOpen] = useState(false);

  const showLimit = useCallback(() => setOpen(true), []);

  const guard = useCallback(
    (action?: () => void) => {
      if (blocked) {
        setOpen(true);
        return true;
      }
      action?.();
      return false;
    },
    [blocked],
  );

  return {
    blocked,
    used,
    limit: limit ?? INDIVIDUAL_CONTACTS_CAP,
    open,
    setOpen,
    showLimit,
    guard,
    isIndividual,
  };
}

export function IndividualContactsLimitDialog({
  open,
  onOpenChange,
  limit = INDIVIDUAL_CONTACTS_CAP,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  limit?: number;
}) {
  const label = formatCount(limit);
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{label} contacts only</AlertDialogTitle>
          <AlertDialogDescription>
            Your individual plan includes {label} contacts in total. Import,
            create, and every other way of adding a contact count toward that
            limit.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter>
          <Button type="button" onClick={() => onOpenChange(false)}>
            OK
          </Button>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
