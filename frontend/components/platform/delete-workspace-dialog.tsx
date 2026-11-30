import { useEffect, useState } from "react";
import toast from "react-hot-toast";
import { AlertTriangle, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import apiClient from "@/lib/apiClient";

const DEFAULT_CONFIRM_PHRASE = "DELETE_WORKSPACE";

type DeletePreview = {
  workspace_id: string;
  workspace_name: string;
  confirm_phrase?: string;
  member_count?: number;
  pending_invite_count?: number;
  event_count?: number;
  lead_count?: number;
  subscription_status?: string;
  already_scheduled?: boolean;
  scheduled_for?: string | null;
};

type DeleteWorkspaceDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string;
  workspaceName: string;
  onDeleted?: (result: { workspace_id?: string; workspace_name?: string }) => void;
};

function formatDate(value?: string | null) {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString(undefined, {
    year: "numeric",
    month: "long",
    day: "numeric",
  });
}

export function DeleteWorkspaceDialog({
  open,
  onOpenChange,
  workspaceId,
  workspaceName,
  onDeleted,
}: DeleteWorkspaceDialogProps) {
  const [step, setStep] = useState(1);
  const [loading, setLoading] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [preview, setPreview] = useState<DeletePreview | null>(null);
  const [nameConfirm, setNameConfirm] = useState("");
  const [phraseConfirm, setPhraseConfirm] = useState("");

  const confirmPhrase = preview?.confirm_phrase || DEFAULT_CONFIRM_PHRASE;
  const displayName = preview?.workspace_name || workspaceName;

  useEffect(() => {
    if (!open) {
      setStep(1);
      setPreview(null);
      setNameConfirm("");
      setPhraseConfirm("");
      setLoading(false);
      setDeleting(false);
      return;
    }

    let cancelled = false;
    setLoading(true);
    apiClient
      .getPlatformWorkspaceDeletePreview(workspaceId)
      .then((data: DeletePreview) => {
        if (!cancelled) setPreview(data);
      })
      .catch((err: Error) => {
        if (!cancelled) {
          toast.error(err?.message || "Failed to load delete preview");
          onOpenChange(false);
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [open, workspaceId, onOpenChange]);

  const canDelete =
    nameConfirm.trim() === displayName.trim() &&
    phraseConfirm.trim() === confirmPhrase;

  const handleDelete = async () => {
    if (!canDelete) {
      toast.error("Both confirmations must match exactly");
      return;
    }
    setDeleting(true);
    try {
      const result = await apiClient.deletePlatformWorkspace(workspaceId, {
        confirmation_name: nameConfirm.trim(),
        confirm: phraseConfirm.trim(),
      });
      toast.success(
        result?.workspace_name
          ? `Deleted “${result.workspace_name}”`
          : "Workspace deleted",
      );
      onOpenChange(false);
      onDeleted?.(result);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "Failed to delete workspace");
    } finally {
      setDeleting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2 text-red-600">
            <AlertTriangle className="h-5 w-5" />
            {step === 1 ? "Delete workspace?" : "Confirm permanent deletion"}
          </DialogTitle>
          <DialogDescription>
            {step === 1
              ? "This permanently deletes the workspace and all of its data. This cannot be undone."
              : "Type the workspace name and confirmation phrase to proceed."}
          </DialogDescription>
        </DialogHeader>

        {loading ? (
          <div className="flex justify-center py-10">
            <Loader2 className="h-6 w-6 animate-spin text-gray-400" />
          </div>
        ) : (
          <>
            {step === 1 ? (
              <div className="space-y-3 text-sm">
                <p>
                  You are about to permanently delete{" "}
                  <strong className="text-gray-900">{displayName}</strong>.
                </p>
                <ul className="list-disc space-y-1 pl-5 text-gray-600">
                  <li>All events, leads, forms, and landing pages</li>
                  <li>All members lose access immediately</li>
                  <li>Any Stripe subscription is cancelled</li>
                </ul>
                {preview ? (
                  <div className="rounded-md border border-gray-200 bg-gray-50 px-3 py-2 text-gray-700">
                    {(preview.member_count ?? 0).toLocaleString()} members ·{" "}
                    {(preview.event_count ?? 0).toLocaleString()} events ·{" "}
                    {(preview.lead_count ?? 0).toLocaleString()} leads
                    {preview.subscription_status
                      ? ` · plan: ${preview.subscription_status}`
                      : ""}
                  </div>
                ) : null}
                {preview?.already_scheduled ? (
                  <p className="rounded-md border border-amber-200 bg-amber-50 px-3 py-2 text-amber-900">
                    This workspace is already scheduled for deletion
                    {preview.scheduled_for
                      ? ` on ${formatDate(preview.scheduled_for)}`
                      : ""}
                    . Continuing will delete it immediately.
                  </p>
                ) : null}
                <p className="font-medium text-red-600">
                  This is permanent — there is no 30-day grace period for
                  platform admin deletes.
                </p>
              </div>
            ) : (
              <div className="space-y-4">
                <div>
                  <Label htmlFor="delete-workspace-name">
                    Type the workspace name:{" "}
                    <span className="font-semibold text-gray-900">{displayName}</span>
                  </Label>
                  <Input
                    id="delete-workspace-name"
                    className="mt-1"
                    value={nameConfirm}
                    onChange={(e) => setNameConfirm(e.target.value)}
                    placeholder={displayName}
                    autoComplete="off"
                    autoFocus
                  />
                </div>
                <div>
                  <Label htmlFor="delete-workspace-phrase">
                    Type{" "}
                    <span className="font-semibold text-gray-900">{confirmPhrase}</span>{" "}
                    to confirm
                  </Label>
                  <Input
                    id="delete-workspace-phrase"
                    className="mt-1"
                    value={phraseConfirm}
                    onChange={(e) => setPhraseConfirm(e.target.value)}
                    placeholder={confirmPhrase}
                    autoComplete="off"
                  />
                </div>
              </div>
            )}
          </>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={deleting}
          >
            Cancel
          </Button>
          {step === 1 ? (
            <Button
              type="button"
              variant="destructive"
              onClick={() => setStep(2)}
              disabled={loading || !preview}
            >
              I understand, continue
            </Button>
          ) : (
            <Button
              type="button"
              variant="destructive"
              onClick={handleDelete}
              disabled={deleting || !canDelete}
            >
              {deleting ? (
                <>
                  <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                  Deleting…
                </>
              ) : (
                "Permanently delete"
              )}
            </Button>
          )}
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
