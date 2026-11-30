import { useEffect, useMemo, useState } from "react";
import { mutate as globalMutate } from "swr";
import toast from "react-hot-toast";
import { Crown, Loader2 } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { UserAvatar } from "@/components/ui/user-avatar";
import apiClient from "@/lib/apiClient";

type WorkspaceMember = {
  id: string;
  user?: string | { id?: string };
  user_name?: string;
  user_email?: string;
  user_avatar_url?: string;
  role?: string;
};

function memberUserId(member: WorkspaceMember | null | undefined): string {
  if (!member) return "";
  const u = member.user;
  if (u && typeof u === "object" && u.id != null) return String(u.id);
  if (u != null && u !== "") return String(u);
  return "";
}

type TransferOwnershipDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  workspaceId: string | null | undefined;
  workspaceName?: string;
  currentUserId: string | null | undefined;
  members: WorkspaceMember[];
  onTransferred?: () => void;
};

export function TransferOwnershipDialog({
  open,
  onOpenChange,
  workspaceId,
  workspaceName,
  currentUserId,
  members,
  onTransferred,
}: TransferOwnershipDialogProps) {
  const [selectedUserId, setSelectedUserId] = useState("");
  const [submitting, setSubmitting] = useState(false);

  const adminCandidates = useMemo(() => {
    return members.filter((m) => {
      const uid = memberUserId(m);
      return m.role === "admin" && uid && uid !== String(currentUserId ?? "");
    });
  }, [members, currentUserId]);

  useEffect(() => {
    if (!open) {
      setSelectedUserId("");
      return;
    }
    if (adminCandidates.length === 1) {
      setSelectedUserId(memberUserId(adminCandidates[0]));
    }
  }, [open, adminCandidates]);

  const selectedMember = adminCandidates.find(
    (m) => memberUserId(m) === selectedUserId,
  );

  const handleTransfer = async () => {
    if (!workspaceId || !selectedUserId) {
      toast.error("Select a new owner");
      return;
    }

    setSubmitting(true);
    try {
      await apiClient.transferWorkspaceOwnership(workspaceId, selectedUserId);
      toast.success("Ownership transferred successfully");
      globalMutate("user-profile");
      globalMutate(`workspace-members-${workspaceId}`);
      onOpenChange(false);
      onTransferred?.();
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Failed to transfer ownership",
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md rounded-2xl border-gray-200">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Crown className="h-5 w-5 text-amber-600" />
            Transfer workspace ownership
          </DialogTitle>
          <DialogDescription>
            {workspaceName ? (
              <>
                Transfer ownership of <strong>{workspaceName}</strong> to
                another workspace administrator. You will remain an admin but
                will no longer be the billing owner.
              </>
            ) : (
              <>
                Transfer ownership to another workspace administrator. You will
                remain an admin but will no longer be the billing owner.
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {adminCandidates.length === 0 ? (
          <div className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-sm text-amber-900">
            There are no other workspace administrators. Promote a member to
            admin first, then return here to transfer ownership.
          </div>
        ) : (
          <div className="space-y-3">
            <Label htmlFor="new-owner">New owner</Label>
            <Select value={selectedUserId} onValueChange={setSelectedUserId}>
              <SelectTrigger
                id="new-owner"
                className="h-11 rounded-xl border-gray-200"
              >
                <SelectValue placeholder="Select an administrator" />
              </SelectTrigger>
              <SelectContent className="z-[200]">
                {adminCandidates.map((member) => {
                  const uid = memberUserId(member);
                  return (
                    <SelectItem key={uid} value={uid}>
                      <span className="flex items-center gap-2">
                        <UserAvatar
                          name={member.user_name || member.user_email}
                          src={member.user_avatar_url}
                          size="sm"
                          toneSeed={`${member.user_name || ""}|${member.user_email || ""}`}
                        />
                        <span>
                          {member.user_name || member.user_email}
                          {member.user_email && member.user_name ? (
                            <span className="ml-1 text-xs text-muted-foreground">
                              ({member.user_email})
                            </span>
                          ) : null}
                        </span>
                      </span>
                    </SelectItem>
                  );
                })}
              </SelectContent>
            </Select>

            {selectedMember && (
              <p className="text-xs text-muted-foreground">
                {selectedMember.user_name || selectedMember.user_email} will
                become responsible for workspace billing and ownership settings.
              </p>
            )}
          </div>
        )}

        <DialogFooter className="gap-2 sm:gap-0">
          <Button
            type="button"
            variant="outline"
            onClick={() => onOpenChange(false)}
            disabled={submitting}
          >
            Cancel
          </Button>
          <Button
            type="button"
            variant="destructive"
            onClick={handleTransfer}
            disabled={
              submitting || adminCandidates.length === 0 || !selectedUserId
            }
          >
            {submitting ? (
              <>
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Transferring…
              </>
            ) : (
              "Transfer ownership"
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

type TransferOwnershipSectionProps = {
  workspaceId: string | null | undefined;
  workspaceName?: string;
  currentUserId: string | null | undefined;
  workspaceOwnerId: string | null | undefined;
  members: WorkspaceMember[];
  autoOpen?: boolean;
};

/** Banner + button shown only to the current workspace owner. */
export function TransferOwnershipSection({
  workspaceId,
  workspaceName,
  currentUserId,
  workspaceOwnerId,
  members,
  autoOpen = false,
}: TransferOwnershipSectionProps) {
  const [dialogOpen, setDialogOpen] = useState(false);

  const isOwner =
    currentUserId != null &&
    workspaceOwnerId != null &&
    String(currentUserId) === String(workspaceOwnerId);

  useEffect(() => {
    if (autoOpen && isOwner) {
      setDialogOpen(true);
    }
  }, [autoOpen, isOwner]);

  if (!isOwner) return null;

  return (
    <>
      <div className="rounded-xl border border-amber-200 bg-amber-50/80 p-4 sm:p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="space-y-1">
            <p className="text-sm font-semibold text-amber-950">
              You are the workspace owner
            </p>
            <p className="text-sm text-amber-900/80">
              To delete your personal account, transfer ownership to another
              administrator first. Billing responsibility moves with ownership.
            </p>
          </div>
          <Button
            type="button"
            variant="outline"
            className="shrink-0 border-amber-300 bg-white text-amber-950 hover:bg-amber-100"
            onClick={() => setDialogOpen(true)}
          >
            <Crown className="mr-2 h-4 w-4" />
            Transfer ownership
          </Button>
        </div>
      </div>

      <TransferOwnershipDialog
        open={dialogOpen}
        onOpenChange={setDialogOpen}
        workspaceId={workspaceId}
        workspaceName={workspaceName}
        currentUserId={currentUserId}
        members={members}
      />
    </>
  );
}
