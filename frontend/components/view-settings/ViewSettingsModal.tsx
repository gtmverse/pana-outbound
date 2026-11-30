import { useEffect, useMemo, useRef, useState } from "react";
import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  type DragEndEvent,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  arrayMove,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical } from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { Label } from "@/components/ui/label";
import { Checkbox } from "@/components/ui/checkbox";
import { cn } from "@/lib/utils";

export interface ViewColumnDef {
  key: string;
  label: string;
}

/** Saved view payload; extend later with filters, sort, sharing, etc. */
export interface ViewConfig {
  title: string;
  description?: string;
  columns: string[];
  order: string[];
}

export interface ViewSettingsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  availableColumns: ViewColumnDef[];
  defaultSelectedColumns?: string[];
  defaultTitle?: string;
  defaultDescription?: string;
  entityName?: string;
  collectColumns?: boolean;
  onSave: (config: ViewConfig) => void;
}

type Step = 1 | 2 | 3;

function SortableColumnRow({ id, label }: { id: string; label: string }) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id });

  const style = {
    transform: CSS.Transform.toString(transform),
    transition,
  };

  return (
    <div
      ref={setNodeRef}
      style={style}
      className={cn(
        "flex items-center gap-2 rounded-lg border border-gray-200 bg-white px-2 py-2 text-sm shadow-sm",
        isDragging && "z-10 opacity-90 shadow-md ring-2 ring-primary/20",
      )}
    >
      <button
        type="button"
        className="cursor-grab touch-none rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-700 active:cursor-grabbing"
        aria-label={`Reorder ${label}`}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-4 w-4" />
      </button>
      <span className="min-w-0 flex-1 truncate font-medium text-gray-900">
        {label}
      </span>
    </div>
  );
}

export function ViewSettingsModal({
  open,
  onOpenChange,
  availableColumns,
  defaultSelectedColumns,
  defaultTitle,
  defaultDescription,
  entityName,
  collectColumns = true,
  onSave,
}: ViewSettingsModalProps) {
  const wasOpenRef = useRef(false);
  const [step, setStep] = useState<Step>(1);
  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [columnSearch, setColumnSearch] = useState("");
  const [orderedSelectedKeys, setOrderedSelectedKeys] = useState<string[]>([]);
  const [titleError, setTitleError] = useState<string | null>(null);
  const [columnError, setColumnError] = useState<string | null>(null);

  const sensors = useSensors(
    useSensor(PointerSensor, {
      activationConstraint: { distance: 6 },
    }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const columnLabelByKey = useMemo(() => {
    const m = new Map<string, string>();
    for (const c of availableColumns) {
      m.set(c.key, c.label);
    }
    return m;
  }, [availableColumns]);

  const searchLower = columnSearch.trim().toLowerCase();
  const filteredColumns = useMemo(
    () =>
      availableColumns.filter((c) => {
        if (!searchLower) return true;
        return (
          c.label.toLowerCase().includes(searchLower) ||
          c.key.toLowerCase().includes(searchLower)
        );
      }),
    [availableColumns, searchLower],
  );

  const selectedSet = useMemo(
    () => new Set(orderedSelectedKeys),
    [orderedSelectedKeys],
  );

  useEffect(() => {
    if (!open) {
      if (wasOpenRef.current) {
        setStep(1);
        setTitle("");
        setDescription("");
        setColumnSearch("");
        setTitleError(null);
        setColumnError(null);
        setOrderedSelectedKeys([]);
      }
      wasOpenRef.current = false;
      return;
    }

    if (!wasOpenRef.current) {
      const keys = availableColumns.map((c) => c.key);
      const defaultKeys =
        defaultSelectedColumns !== undefined
          ? defaultSelectedColumns.filter((k) => keys.includes(k))
          : [...keys];
      const keySet = new Set(defaultKeys);
      setOrderedSelectedKeys(keys.filter((k) => keySet.has(k)));
      setTitle(defaultTitle?.trim() ?? "");
      setDescription(defaultDescription ?? "");
      setStep(1);
      setColumnSearch("");
      setTitleError(null);
      setColumnError(null);
      wasOpenRef.current = true;
    }
  }, [
    open,
    availableColumns,
    defaultSelectedColumns,
    defaultTitle,
    defaultDescription,
  ]);

  const handleOpenChange = (next: boolean) => {
    if (!next) {
      setStep(1);
      setTitle("");
      setDescription("");
      setColumnSearch("");
      setTitleError(null);
      setColumnError(null);
      setOrderedSelectedKeys([]);
      wasOpenRef.current = false;
    }
    onOpenChange(next);
  };

  const toggleColumnKey = (key: string) => {
    setColumnError(null);
    setOrderedSelectedKeys((prev) => {
      if (prev.includes(key)) {
        return prev.filter((k) => k !== key);
      }
      return [...prev, key];
    });
  };

  const selectAllFiltered = () => {
    setColumnError(null);
    const filteredKeys = filteredColumns.map((c) => c.key);
    if (filteredKeys.length === 0) return;
    setOrderedSelectedKeys((prev) => {
      const union = new Set(prev);
      filteredKeys.forEach((k) => union.add(k));
      const order = availableColumns.map((c) => c.key);
      return order.filter((k) => union.has(k));
    });
  };

  const deselectAllFiltered = () => {
    setColumnError(null);
    const filteredKeys = new Set(filteredColumns.map((c) => c.key));
    setOrderedSelectedKeys((prev) => prev.filter((k) => !filteredKeys.has(k)));
  };

  const goNextFromStep1 = () => {
    const t = title.trim();
    if (!t) {
      setTitleError("Enter a view title to continue.");
      return;
    }
    setTitleError(null);
    setStep(2);
  };

  const goNextFromStep2 = () => {
    if (orderedSelectedKeys.length === 0) {
      setColumnError("Select at least one column.");
      return;
    }
    setColumnError(null);
    setStep(3);
  };

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    setOrderedSelectedKeys((items) => {
      const oldIndex = items.indexOf(String(active.id));
      const newIndex = items.indexOf(String(over.id));
      if (oldIndex === -1 || newIndex === -1) return items;
      return arrayMove(items, oldIndex, newIndex);
    });
  };

  const handleSave = () => {
    const t = title.trim();
    if (!t) {
      setTitleError("Enter a view title.");
      setStep(1);
      return;
    }
    if (orderedSelectedKeys.length === 0) {
      setColumnError("Select at least one column.");
      setStep(2);
      return;
    }
    const desc = description.trim();
    onSave({
      title: t,
      description: desc ? desc : undefined,
      columns: [...orderedSelectedKeys],
      order: [...orderedSelectedKeys],
    });
    handleOpenChange(false);
  };

  const filteredActionsDisabled = filteredColumns.length === 0;

  const isEditing = Boolean(defaultTitle?.trim());

  const dialogTitle = !collectColumns
    ? entityName
      ? isEditing
        ? `Edit ${entityName} view`
        : `Save ${entityName} view`
      : isEditing
        ? "Edit view"
        : "Save view"
    : step === 1
      ? "View details"
      : step === 2
        ? "Choose columns"
        : "Review";

  const isFinalStep = collectColumns ? step === 3 : step === 1;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="flex max-h-[min(90dvh,720px)] w-[calc(100vw-2rem)] max-w-lg flex-col gap-0 overflow-hidden p-0 sm:rounded-xl">
        <div className="flex min-h-0 flex-1 flex-col">
          <div className="shrink-0 border-b border-gray-100 px-6 pb-5 pt-6">
            <DialogTitle className="text-left text-lg font-semibold text-gray-900">
              {dialogTitle}
            </DialogTitle>
            {collectColumns && (
              <DialogDescription className="mt-1 text-left text-sm text-gray-500">
                Step {step} of 3
              </DialogDescription>
            )}
          </div>

          <div
            key={step}
            className="min-h-0 flex-1 overflow-y-auto px-6 py-5 transition-opacity duration-200 animate-in fade-in-0"
          >
            {step === 1 && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <Label htmlFor="view-settings-title">Name</Label>
                  <Input
                    id="view-settings-title"
                    value={title}
                    onChange={(e) => {
                      setTitle(e.target.value);
                      if (titleError) setTitleError(null);
                    }}
                    placeholder="e.g. Pipeline highlights"
                    className={cn(titleError && "border-red-500 focus-visible:ring-red-500/30")}
                    autoComplete="off"
                  />
                  {titleError && (
                    <p className="text-sm text-red-600" role="alert">
                      {titleError}
                    </p>
                  )}
                </div>
                <div className="space-y-2">
                  <Label htmlFor="view-settings-description">Description</Label>
                  <Textarea
                    id="view-settings-description"
                    value={description}
                    onChange={(e) => setDescription(e.target.value)}
                    placeholder="Optional"
                    rows={2}
                    className="resize-none"
                  />
                </div>
              </div>
            )}

            {collectColumns && step === 2 && (
              <div className="space-y-4">
                <div className="sticky top-0 z-[1] space-y-3 bg-white pb-2 pt-0">
                  <Input
                    id="view-settings-search"
                    value={columnSearch}
                    onChange={(e) => setColumnSearch(e.target.value)}
                    placeholder="Search columns…"
                    autoComplete="off"
                    aria-label="Search columns"
                  />
                  <div className="flex flex-wrap gap-2">
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 rounded-lg text-xs font-medium"
                      disabled={filteredActionsDisabled}
                      onClick={selectAllFiltered}
                    >
                      Select all
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-8 rounded-lg text-xs font-medium"
                      disabled={filteredActionsDisabled}
                      onClick={deselectAllFiltered}
                    >
                      Clear
                    </Button>
                  </div>
                  {columnError && (
                    <p className="text-sm text-red-600" role="alert">
                      {columnError}
                    </p>
                  )}
                </div>

                <div className="max-h-[min(28vh,280px)] space-y-2 overflow-y-auto rounded-lg border border-gray-100 bg-gray-50/50 p-2 sm:max-h-[min(32vh,320px)]">
                  {filteredColumns.length === 0 ? (
                    <p className="py-6 text-center text-sm text-gray-500">
                      No columns match your search.
                    </p>
                  ) : (
                    filteredColumns.map((col) => (
                      <label
                        key={col.key}
                        className="flex cursor-pointer items-center gap-3 rounded-md px-2 py-2 transition-colors hover:bg-white"
                      >
                        <Checkbox
                          checked={selectedSet.has(col.key)}
                          onCheckedChange={() => toggleColumnKey(col.key)}
                          id={`col-${col.key}`}
                        />
                        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
                          <span className="truncate text-sm font-medium text-gray-900">
                            {col.label}
                          </span>
                        </span>
                      </label>
                    ))
                  )}
                </div>

                {orderedSelectedKeys.length > 0 && (
                  <div className="space-y-2">
                    <Label className="text-gray-700">Column order</Label>
                    <DndContext
                      sensors={sensors}
                      collisionDetection={closestCenter}
                      onDragEnd={handleDragEnd}
                    >
                      <SortableContext
                        items={orderedSelectedKeys}
                        strategy={verticalListSortingStrategy}
                      >
                        <div className="flex flex-col gap-2">
                          {orderedSelectedKeys.map((key) => (
                            <SortableColumnRow
                              key={key}
                              id={key}
                              label={columnLabelByKey.get(key) ?? key}
                            />
                          ))}
                        </div>
                      </SortableContext>
                    </DndContext>
                  </div>
                )}
              </div>
            )}

            {collectColumns && step === 3 && (
              <div className="space-y-4">
                <div className="rounded-lg border border-gray-100 bg-gray-50/80 px-4 py-3">
                  <p className="text-sm font-medium text-gray-900">
                    {title.trim() || "—"}
                  </p>
                  {description.trim() && (
                    <p className="mt-2 text-sm text-gray-600">
                      {description.trim()}
                    </p>
                  )}
                </div>
                <div>
                  <p className="mb-2 text-sm font-medium text-gray-700">
                    Columns ({orderedSelectedKeys.length})
                  </p>
                  <ol className="list-decimal space-y-1 pl-5 text-sm text-gray-800">
                    {orderedSelectedKeys.map((key) => (
                      <li key={key}>
                        {columnLabelByKey.get(key) ?? key}
                      </li>
                    ))}
                  </ol>
                </div>
              </div>
            )}
          </div>

          <div className="flex shrink-0 flex-col-reverse gap-2 border-t border-gray-100 bg-white px-6 py-4 sm:flex-row sm:items-center sm:justify-end">
            <div className="flex gap-2">
              {collectColumns && step > 1 && (
                <Button
                  type="button"
                  variant="outline"
                  className="rounded-lg"
                  onClick={() => {
                    setColumnError(null);
                    setStep((s) => (s > 1 ? ((s - 1) as Step) : s));
                  }}
                >
                  Back
                </Button>
              )}
              {collectColumns && step < 3 && (
                <Button
                  type="button"
                  onClick={() => {
                    if (step === 1) goNextFromStep1();
                    else if (step === 2) goNextFromStep2();
                  }}
                >
                  Continue
                </Button>
              )}
              {isFinalStep && (
                <Button type="button" onClick={handleSave}>
                  Save
                </Button>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
