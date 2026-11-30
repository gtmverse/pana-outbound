import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Button } from "@/components/ui/button";

type UnsavedChangesDialogProps = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onStay: () => void;
  onDiscard: () => void;
  onSave?: () => void;
  saving?: boolean;
  title?: string;
  description?: string;
  showSave?: boolean;
  saveLabel?: string;
};

export function UnsavedChangesDialog({
  open,
  onOpenChange,
  onStay,
  onDiscard,
  onSave,
  saving = false,
  title = "Discard unsaved changes?",
  description = "You have unsaved changes.\nSave your work, discard them, or stay on this page.",
  showSave = true,
  saveLabel = "Save",
}: UnsavedChangesDialogProps) {
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{title}</AlertDialogTitle>
          <AlertDialogDescription className="whitespace-pre-line">
            {description}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <AlertDialogFooter className="gap-2 sm:gap-2">
          <AlertDialogCancel type="button" onClick={onStay} disabled={saving}>
            Stay
          </AlertDialogCancel>
          <Button
            type="button"
            variant="outline"
            onClick={onDiscard}
            disabled={saving}
          >
            Discard
          </Button>
          {showSave && onSave ? (
            <Button type="button" onClick={onSave} disabled={saving}>
              {saving ? "Saving…" : saveLabel}
            </Button>
          ) : null}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
