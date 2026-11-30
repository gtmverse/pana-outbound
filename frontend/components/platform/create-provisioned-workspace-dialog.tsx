// @ts-nocheck
import { useEffect, useState } from "react";
import { Building2, Loader2 } from "lucide-react";
import { mutate as globalMutate } from "swr";
import toast from "react-hot-toast";
import { Dialog, DialogContent } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import apiClient from "@/lib/apiClient";
import { setLastWorkspaceId } from "@/lib/lastWorkspace";
import { workspacePath } from "@/lib/workspacePath";
import {
  createResourceDialogContentClass,
  CreateResourceCancelButton,
  CreateResourceDialogBody,
  CreateResourceDialogFooter,
  CreateResourceDialogHeader,
  CreateResourceSubmitButton,
} from "@/components/settings/create-resource-dialog";

type CreateProvisionedWorkspaceDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
};

export function CreateProvisionedWorkspaceDialog({
  open,
  onOpenChange,
}: CreateProvisionedWorkspaceDialogProps) {
  const [workspaceName, setWorkspaceName] = useState("");
  const [ownerEmail, setOwnerEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!open) {
      setWorkspaceName("");
      setOwnerEmail("");
      setSubmitting(false);
    }
  }, [open]);

  const trimmedEmail = ownerEmail.trim().toLowerCase();
  const willInvite = Boolean(trimmedEmail);

  const handleSubmit = async () => {
    const name = workspaceName.trim();
    if (!name) {
      toast.error("Workspace name is required");
      return;
    }

    setSubmitting(true);
    try {
      const payload = { workspace_name: name };
      if (trimmedEmail) {
        payload.owner_email = trimmedEmail;
      }

      const result = await apiClient.provisionPlatformWorkspace(payload);
      if (result?.invite_sent && trimmedEmail) {
        toast.success(`Workspace created. Invite sent to ${trimmedEmail}.`);
      } else {
        toast.success(
          "Workspace created. Invite the customer later from Team settings when ready.",
        );
      }
      globalMutate("user-profile");
      onOpenChange(false);

      if (result?.workspace_id) {
        setLastWorkspaceId(String(result.workspace_id));
        window.location.assign(workspacePath(String(result.workspace_id), "/"));
      }
    } catch (err) {
      toast.error(
        err?.message || err?.error || "Failed to create workspace",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className={createResourceDialogContentClass}>
        <CreateResourceDialogHeader title="Create workspace for customer" />
        <CreateResourceDialogBody>
          <p className="mb-5 text-sm leading-relaxed text-muted-foreground">
            Create a workspace for the customer. You will be added as an admin to
            help with setup and can invite them as owner when you are ready to
            hand off.
          </p>
          <div className="space-y-4">
            <div className="space-y-2">
              <Label htmlFor="provision-workspace-name">Workspace name</Label>
              <Input
                id="provision-workspace-name"
                value={workspaceName}
                onChange={(e) => setWorkspaceName(e.target.value)}
                placeholder="Acme Corp"
                className="h-10 rounded-lg border-gray-200"
                autoFocus
              />
            </div>
            <div className="space-y-2">
              <Label htmlFor="provision-owner-email">
                Customer email{" "}
                <span className="font-normal text-muted-foreground">
                  (optional)
                </span>
              </Label>
              <Input
                id="provision-owner-email"
                type="email"
                value={ownerEmail}
                onChange={(e) => setOwnerEmail(e.target.value)}
                placeholder="customer@company.com"
                className="h-10 rounded-lg border-gray-200"
              />
              <p className="text-xs text-muted-foreground">
                {willInvite
                  ? "They will receive an invite and become workspace owner when they accept."
                  : "Leave blank to set up first. Invite them later from Settings → Team."}
              </p>
            </div>
          </div>
        </CreateResourceDialogBody>
        <CreateResourceDialogFooter>
          <CreateResourceCancelButton
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          />
          <CreateResourceSubmitButton
            onClick={handleSubmit}
            disabled={submitting}
          >
            {submitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Creating…
              </>
            ) : (
              <>
                <Building2 className="mr-2 h-4 w-4" />
                {willInvite ? "Create & invite" : "Create workspace"}
              </>
            )}
          </CreateResourceSubmitButton>
        </CreateResourceDialogFooter>
      </DialogContent>
    </Dialog>
  );
}
