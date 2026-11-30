// @ts-nocheck
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { CreateEventModal } from "@/components/events/create-event-modal";
import { cn } from "@/lib/utils";

export function CreateEventTrigger({
  workspaceId,
  extraParams = {},
  className,
  variant = "default",
  size = "default",
  children,
  showIcon = true,
}) {
  const [open, setOpen] = useState(false);

  if (!workspaceId) return null;

  return (
    <>
      <Button
        type="button"
        variant={variant}
        size={size}
        className={cn(className)}
        onClick={() => setOpen(true)}
      >
        {showIcon && <Plus className="h-4 w-4" />}
        {children ?? "Create Event"}
      </Button>
      <CreateEventModal
        open={open}
        onOpenChange={setOpen}
        workspaceId={workspaceId}
        extraParams={extraParams}
      />
    </>
  );
}
