// @ts-nocheck
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface CreateFolderModalProps {
  isOpen: boolean;
  onClose: (open: boolean) => void;
  folderForm: { name: string; description: string };
  setFolderForm: (form: { name: string; description: string }) => void;
  handleCreateFolder: () => void;
  isCreatingFolder: boolean;
}

export function CreateFolderModal({
  isOpen,
  onClose,
  folderForm,
  setFolderForm,
  handleCreateFolder,
  isCreatingFolder,
}: CreateFolderModalProps) {
  return (
    <Dialog open={isOpen} onOpenChange={onClose}>
      <DialogContent className="sm:max-w-[425px]">
        <DialogHeader>
          <DialogTitle>Create New Folder</DialogTitle>
        </DialogHeader>
        <div className="grid gap-4 py-4">
          <div className="grid gap-2">
            <Label htmlFor="name">Folder Name</Label>
            <Input
              id="name"
              placeholder="e.g., Presentations, Contracts"
              value={folderForm.name}
              onChange={(e) =>
                setFolderForm({ ...folderForm, name: e.target.value })
              }
            />
          </div>
          <div className="grid gap-2">
            <Label htmlFor="description">Description (Optional)</Label>
            <Textarea
              id="description"
              placeholder="Briefly describe what's in this folder..."
              value={folderForm.description}
              onChange={(e) =>
                setFolderForm({ ...folderForm, description: e.target.value })
              }
            />
          </div>
        </div>
        <DialogFooter>
          <Button variant="outline" onClick={() => onClose(false)}>
            Cancel
          </Button>
          <Button
            onClick={handleCreateFolder}
            className="bg-primary hover:bg-primary/90 text-primary-foreground"
            disabled={isCreatingFolder}
          >
            {isCreatingFolder ? "Creating..." : "Create Folder"}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
