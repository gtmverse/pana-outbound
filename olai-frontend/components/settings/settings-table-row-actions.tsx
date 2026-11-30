import { Pen, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

type SettingsTableRowActionsProps = {
  onEdit?: () => void;
  onDelete?: () => void;
  editDisabled?: boolean;
  deleteDisabled?: boolean;
  editLabel?: string;
  deleteLabel?: string;
  className?: string;
};

export function SettingsTableRowActions({
  onEdit,
  onDelete,
  editDisabled = false,
  deleteDisabled = false,
  editLabel = "Edit",
  deleteLabel = "Delete",
  className,
}: SettingsTableRowActionsProps) {
  if (!onEdit && !onDelete) return null;

  return (
    <div
      className={cn(
        "inline-flex items-center justify-end gap-0.5 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100",
        className,
      )}
    >
      {onEdit ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-gray-500 hover:bg-gray-100 hover:text-gray-900 disabled:opacity-40"
                onClick={onEdit}
                disabled={editDisabled}
                aria-label={editLabel}
              >
                <Pen className="h-4 w-4" />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top">{editLabel}</TooltipContent>
        </Tooltip>
      ) : null}
      {onDelete ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex">
              <Button
                type="button"
                variant="ghost"
                size="icon"
                className="h-8 w-8 text-gray-500 hover:bg-red-50 hover:text-red-600 disabled:opacity-40"
                onClick={onDelete}
                disabled={deleteDisabled}
                aria-label={deleteLabel}
              >
                <Trash2 className="h-4 w-4" />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top">{deleteLabel}</TooltipContent>
        </Tooltip>
      ) : null}
    </div>
  );
}
