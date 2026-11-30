import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";

interface LeadsUnsavedViewSaveDialogProps {
  open: boolean;
  targetViewTitle?: string | null;
  onOpenChange: (open: boolean) => void;
  onCreateNew: () => void;
  onUpdateCurrent: () => void;
}

export function LeadsUnsavedViewSaveDialog({
  open,
  targetViewTitle,
  onOpenChange,
  onCreateNew,
  onUpdateCurrent,
}: LeadsUnsavedViewSaveDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>Save changes to this view?</DialogTitle>
          <DialogDescription>
            You changed the current view
            {targetViewTitle ? ` "${targetViewTitle}".` : "."} Update this
            existing view or create a new one.
          </DialogDescription>
        </DialogHeader>
        <DialogFooter className="gap-2 sm:justify-end">
          <Button type="button" variant="outline" onClick={onCreateNew}>
            Create new view
          </Button>
          <Button type="button" onClick={onUpdateCurrent}>
            Update current view
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
