// @ts-nocheck
import { useEffect, useState } from "react";
import { Plus, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";
import { apiClient } from "@/lib/apiClient";
import { objectivesFromApi } from "@/lib/eventGoals";
import toast from "react-hot-toast";

const COLORS = [
  "#3B82F6",
  "#8B5CF6",
  "#10B981",
  "#F59E0B",
  "#EC4899",
  "#EF4444",
  "#06B6D4",
  "#6366F1",
];

const EMPTY_FORM = {
  name: "",
  description: "",
  color: COLORS[0],
};

async function createKeyResultsForObjective(
  workspaceId,
  objectiveId,
  keyResultNames,
) {
  const names = keyResultNames.map((name) => name.trim()).filter(Boolean);
  for (const name of names) {
    await apiClient.fetch(
      `/v1/${workspaceId}/event-objectives/${objectiveId}/key-results/`,
      {
        method: "POST",
        body: JSON.stringify({ name }),
      },
    );
  }
}

async function fetchObjectiveDetail(workspaceId, objectiveId) {
  return apiClient.fetch(
    `/v1/${workspaceId}/event-objectives/${objectiveId}/`,
  );
}

export default function ObjectiveForm({
  workspaceId,
  onSuccess,
  trigger,
  open: controlledOpen,
  onOpenChange: controlledOnOpenChange,
  includeKeyResults = false,
}) {
  const [internalOpen, setInternalOpen] = useState(false);
  const isControlled = controlledOnOpenChange != null;
  const isSheetOpen = isControlled ? controlledOpen ?? false : internalOpen;
  const setSheetOpen = isControlled ? controlledOnOpenChange : setInternalOpen;
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [formData, setFormData] = useState({ ...EMPTY_FORM });
  const [keyResults, setKeyResults] = useState([""]);

  const resetForm = () => {
    setFormData({ ...EMPTY_FORM });
    setKeyResults([""]);
  };

  useEffect(() => {
    if (!isSheetOpen) {
      resetForm();
    }
  }, [isSheetOpen]);

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (!workspaceId) {
      toast.error("Workspace is required");
      return;
    }
    if (!formData.name.trim()) {
      toast.error("Objective name is required");
      return;
    }
    if (includeKeyResults) {
      const validKeyResults = keyResults.map((name) => name.trim()).filter(Boolean);
      if (validKeyResults.length === 0) {
        toast.error("Add at least one key result");
        return;
      }
    }

    setIsSubmitting(true);
    try {
      const savedObjective = await apiClient.fetch(
        `/v1/${workspaceId}/event-objectives/`,
        {
          method: "POST",
          body: JSON.stringify(formData),
        },
      );

      if (includeKeyResults && savedObjective?.id) {
        await createKeyResultsForObjective(
          workspaceId,
          savedObjective.id,
          keyResults,
        );
      }

      const refreshed = savedObjective?.id
        ? await fetchObjectiveDetail(workspaceId, savedObjective.id)
        : savedObjective;

      toast.success(
        includeKeyResults
          ? "Objective and key results created"
          : "Objective created",
      );
      resetForm();
      setSheetOpen(false);
      onSuccess?.(refreshed);
    } catch (err) {
      const message = err.message || "Failed to create objective";
      toast.error(message);
      if (
        workspaceId &&
        /already exists/i.test(message) &&
        formData.name.trim()
      ) {
        try {
          const list = await apiClient.fetch(
            `/v1/${workspaceId}/event-objectives/`,
          );
          const existing = objectivesFromApi(list).find(
            (row) =>
              row.name?.trim().toLowerCase() ===
              formData.name.trim().toLowerCase(),
          );
          if (existing) {
            onSuccess?.(existing);
          }
        } catch {
          // Ignore lookup failures after validation error.
        }
      }
    } finally {
      setIsSubmitting(false);
    }
  };

  const formBody = (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="objective-name">Name</Label>
        <Input
          id="objective-name"
          value={formData.name}
          onChange={(e) => setFormData((p) => ({ ...p, name: e.target.value }))}
          placeholder="e.g. Community-led growth"
        />
      </div>
      <div className="space-y-2">
        <Label htmlFor="objective-description">Description</Label>
        <Textarea
          id="objective-description"
          value={formData.description}
          onChange={(e) =>
            setFormData((p) => ({ ...p, description: e.target.value }))
          }
          rows={3}
        />
      </div>
      <div className="space-y-2">
        <Label>Color</Label>
        <div className="flex flex-wrap gap-2">
          {COLORS.map((color) => (
            <button
              key={color}
              type="button"
              className={`h-7 w-7 rounded-full ring-2 ring-offset-2 ${
                formData.color === color ? "ring-gray-900" : "ring-transparent"
              }`}
              style={{ backgroundColor: color }}
              onClick={() => setFormData((p) => ({ ...p, color }))}
            />
          ))}
        </div>
      </div>

      {includeKeyResults ? (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <Label>Key results</Label>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              className="h-7 px-2 text-xs text-gray-600"
              onClick={() => setKeyResults((prev) => [...prev, ""])}
            >
              <Plus className="mr-1 h-3.5 w-3.5" />
              Add key result
            </Button>
          </div>
          <div className="space-y-2">
            {keyResults.map((name, index) => (
              <div key={index} className="flex items-center gap-2">
                <Input
                  value={name}
                  onChange={(e) =>
                    setKeyResults((prev) =>
                      prev.map((row, rowIndex) =>
                        rowIndex === index ? e.target.value : row,
                      ),
                    )
                  }
                  placeholder="e.g. Generate qualified leads"
                />
                {keyResults.length > 1 ? (
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon"
                    className="h-9 w-9 shrink-0 text-gray-500"
                    onClick={() =>
                      setKeyResults((prev) =>
                        prev.filter((_, rowIndex) => rowIndex !== index),
                      )
                    }
                    aria-label="Remove key result"
                  >
                    <X className="h-4 w-4" />
                  </Button>
                ) : null}
              </div>
            ))}
          </div>
          <p className="text-xs text-gray-500">
            Key results define what success looks like for this objective on the
            event.
          </p>
        </div>
      ) : null}

      <SheetFooter>
        <Button type="submit" disabled={isSubmitting}>
          {isSubmitting
            ? "Creating…"
            : includeKeyResults
              ? "Create objective & key results"
              : "Create objective"}
        </Button>
      </SheetFooter>
    </form>
  );

  if (trigger) {
    return (
      <Sheet open={isSheetOpen} onOpenChange={setSheetOpen}>
        <SheetTrigger asChild>{trigger}</SheetTrigger>
        <SheetContent className="overflow-y-auto">
          <SheetHeader>
            <SheetTitle>New objective</SheetTitle>
            <SheetDescription>
              {includeKeyResults
                ? "Create a custom objective and the key results you want to track for this event."
                : "Custom objectives are linked to categories for mobile app compatibility."}
            </SheetDescription>
          </SheetHeader>
          <div className="mt-6">{formBody}</div>
        </SheetContent>
      </Sheet>
    );
  }

  return (
    <Sheet open={isSheetOpen} onOpenChange={setSheetOpen}>
      <SheetTrigger asChild>
        <Button type="button" variant="outline" size="sm">
          <Plus className="mr-1 h-4 w-4" />
          Add objective
        </Button>
      </SheetTrigger>
      <SheetContent className="overflow-y-auto">
        <SheetHeader>
          <SheetTitle>New objective</SheetTitle>
        </SheetHeader>
        <div className="mt-6">{formBody}</div>
      </SheetContent>
    </Sheet>
  );
}
