import { useEffect, useState } from "react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { buttonVariants } from "@/components/ui/button";
import { cn } from "@/lib/utils";
import type {
  EnrichConflictResolution,
  EnrichFieldConflict,
  LeadEnrichMergeFieldKey,
} from "@/lib/mergeEnrichFields";

type LeadEnrichConflictsDialogProps = {
  open: boolean;
  conflicts: EnrichFieldConflict[];
  onCancel: () => void;
  onApply: (
    resolutions: Partial<Record<LeadEnrichMergeFieldKey, EnrichConflictResolution>>,
  ) => void;
};

function defaultResolutions(
  conflicts: EnrichFieldConflict[],
): Partial<Record<LeadEnrichMergeFieldKey, EnrichConflictResolution>> {
  return Object.fromEntries(
    conflicts.map((c) => [c.key, "form" as EnrichConflictResolution]),
  );
}

export function LeadEnrichConflictsDialog({
  open,
  conflicts,
  onCancel,
  onApply,
}: LeadEnrichConflictsDialogProps) {
  const [resolutions, setResolutions] = useState<
    Partial<Record<LeadEnrichMergeFieldKey, EnrichConflictResolution>>
  >(() => defaultResolutions(conflicts));

  useEffect(() => {
    if (open) {
      setResolutions(defaultResolutions(conflicts));
    }
  }, [open, conflicts]);

  const setAll = (value: EnrichConflictResolution) => {
    setResolutions(
      Object.fromEntries(conflicts.map((c) => [c.key, value])),
    );
  };

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onCancel();
      }}
    >
      <DialogContent className="max-h-[85vh] max-w-lg overflow-y-auto">
        <DialogHeader>
          <DialogTitle>Resolve enrich conflicts</DialogTitle>
          <DialogDescription>
            Some fields already have values that differ from the enrich result.
            Choose which value to keep for each field.
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => setAll("form")}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Keep all form values
          </button>
          <button
            type="button"
            onClick={() => setAll("enrich")}
            className={buttonVariants({ variant: "outline", size: "sm" })}
          >
            Use all enrich values
          </button>
        </div>

        <div className="space-y-4">
          {conflicts.map((conflict) => {
            const selected = resolutions[conflict.key] ?? "form";
            return (
              <div
                key={conflict.key}
                className="rounded-lg border border-gray-200 p-3"
              >
                <p className="text-sm font-medium text-gray-900">
                  {conflict.label}
                </p>
                <div className="mt-2 space-y-2">
                  <label
                    className={cn(
                      "flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm",
                      selected === "form"
                        ? "border-primary/30 bg-primary/5"
                        : "border-gray-100",
                    )}
                  >
                    <input
                      type="radio"
                      name={`enrich-conflict-${conflict.key}`}
                      checked={selected === "form"}
                      onChange={() =>
                        setResolutions((prev) => ({
                          ...prev,
                          [conflict.key]: "form",
                        }))
                      }
                      className="mt-0.5"
                    />
                    <span>
                      <span className="block text-xs text-gray-500">
                        Current form
                      </span>
                      <span className="text-gray-900">{conflict.formValue}</span>
                    </span>
                  </label>
                  <label
                    className={cn(
                      "flex cursor-pointer items-start gap-2 rounded-md border p-2 text-sm",
                      selected === "enrich"
                        ? "border-primary/30 bg-primary/5"
                        : "border-gray-100",
                    )}
                  >
                    <input
                      type="radio"
                      name={`enrich-conflict-${conflict.key}`}
                      checked={selected === "enrich"}
                      onChange={() =>
                        setResolutions((prev) => ({
                          ...prev,
                          [conflict.key]: "enrich",
                        }))
                      }
                      className="mt-0.5"
                    />
                    <span>
                      <span className="block text-xs text-gray-500">
                        From enrich
                      </span>
                      <span className="text-gray-900">
                        {conflict.enrichValue}
                      </span>
                    </span>
                  </label>
                </div>
              </div>
            );
          })}
        </div>

        <DialogFooter>
          <button
            type="button"
            onClick={onCancel}
            className={buttonVariants({ variant: "outline" })}
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => onApply(resolutions)}
            className={buttonVariants()}
          >
            Apply enrich
          </button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
