"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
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
import {
  Building2,
  Calendar,
  ChevronRight,
  GripVertical,
  Linkedin,
  Hash,
  Mail,
  MapPin,
  MoreVertical,
  Pencil,
  Phone,
  Plus,
  Columns3Cog,
  ShieldCheck,
  Flame,
  Search,
  StickyNote,
  Tag,
  Trash2,
  User,
  type LucideIcon,
} from "lucide-react";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";

export type LeadsColumnSettingsColumn = {
  id: string;
  label: string;
  alwaysVisible?: boolean;
  columnGroup?: string;
};

type LeadsColumnSettingsPopoverProps = {
  columns: LeadsColumnSettingsColumn[];
  visibility: Record<string, boolean>;
  displayOrder: string[];
  labels?: Record<string, string>;
  onVisibilityChange: (columnId: string, checked: boolean) => void;
  onOrderChange: (nextOrder: string[]) => void;
  onLabelChange: (columnId: string, label: string) => void;
  onSelectAll: () => void;
  onDeselectAll: () => void;
  onReset: () => void;
  resetLabel: string;
};

const COLUMN_ICONS: Record<string, LucideIcon> = {
  name: User,
  company: Building2,
  email: Mail,
  phone: Phone,
  linkedin_url: Linkedin,
  job_title: Tag,
  status: Tag,
  event_interest_level: Flame,
  next_follow_up_date: Calendar,
  source: Hash,
  event: Calendar,
  industry: Building2,
  city: MapPin,
  country: MapPin,
  captured_at: Calendar,
  assigned_to: User,
  notes: StickyNote,
  tags: Tag,
  event_name: Calendar,
  consent_given: ShieldCheck,
};

function columnIcon(id: string): LucideIcon {
  if (COLUMN_ICONS[id]) return COLUMN_ICONS[id];
  if (id.startsWith("custom:")) return Hash;
  if (id.includes("location") || id.includes("city") || id.includes("country")) {
    return MapPin;
  }
  return Tag;
}

function ColumnRenamedTooltip({
  originalLabel,
  children,
}: {
  originalLabel: string;
  children: ReactNode;
}) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent
        side="top"
        className="border-gray-900 bg-gray-900 px-2.5 py-1.5 text-white"
      >
        <div className="flex items-start gap-1.5">
          <Tag className="mt-0.5 h-3 w-3 shrink-0 text-gray-300" />
          <div className="min-w-0">
            <p className="text-[10px] leading-tight text-gray-300">
              Column renamed
            </p>
            <p className="text-xs font-semibold leading-tight text-white">
              {originalLabel}
            </p>
          </div>
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

function SortableVisibleColumnRow({
  column,
  displayLabel,
  onRemove,
  onRename,
}: {
  column: LeadsColumnSettingsColumn;
  displayLabel: string;
  onRemove: () => void;
  onRename: (nextLabel: string) => void;
}) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [renaming, setRenaming] = useState(false);
  const [draftLabel, setDraftLabel] = useState(displayLabel);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: column.id });
  const Icon = columnIcon(column.id);
  const isRenamed =
    displayLabel.trim() !== String(column.label || "").trim();

  useEffect(() => {
    if (!renaming) setDraftLabel(displayLabel);
  }, [displayLabel, renaming]);

  useEffect(() => {
    if (!renaming) return;
    inputRef.current?.focus();
    inputRef.current?.select();
  }, [renaming]);

  const commitRename = () => {
    const next = draftLabel.trim();
    onRename(next || column.label);
    setRenaming(false);
  };

  const labelNode = renaming ? (
    <Input
      ref={inputRef}
      value={draftLabel}
      onChange={(e) => setDraftLabel(e.target.value)}
      onBlur={commitRename}
      onKeyDown={(e) => {
        if (e.key === "Enter") {
          e.preventDefault();
          commitRename();
        }
        if (e.key === "Escape") {
          e.preventDefault();
          setDraftLabel(displayLabel);
          setRenaming(false);
        }
      }}
      className="h-7 min-w-0 flex-1 border-gray-200 px-2 text-sm shadow-none"
      aria-label={`Rename ${column.label}`}
    />
  ) : isRenamed ? (
    <ColumnRenamedTooltip originalLabel={column.label}>
      <span className="min-w-0 flex-1 cursor-default truncate text-gray-900">
        {displayLabel}
      </span>
    </ColumnRenamedTooltip>
  ) : (
    <span className="min-w-0 flex-1 truncate text-gray-900">{displayLabel}</span>
  );

  return (
    <div
      ref={setNodeRef}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={cn(
        "relative flex items-center gap-1.5 rounded-md px-1 py-1.5 text-sm hover:bg-gray-50",
        isDragging && "z-10 bg-white opacity-95 shadow-md ring-1 ring-gray-200",
      )}
    >
      <button
        type="button"
        className="cursor-grab touch-none rounded p-0.5 text-gray-400 hover:text-gray-700 active:cursor-grabbing"
        aria-label={`Reorder ${displayLabel}`}
        disabled={renaming}
        {...attributes}
        {...listeners}
      >
        <GripVertical className="h-3.5 w-3.5" />
      </button>
      <Icon className="h-3.5 w-3.5 shrink-0 text-gray-500" />
      {labelNode}
      <Popover open={menuOpen} onOpenChange={setMenuOpen}>
        <PopoverTrigger asChild>
          <button
            type="button"
            className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-md text-gray-400 hover:bg-gray-100 hover:text-gray-700 data-[state=open]:bg-gray-100 data-[state=open]:text-gray-700"
            aria-label={`${displayLabel} options`}
          >
            <MoreVertical className="h-3.5 w-3.5" />
          </button>
        </PopoverTrigger>
        <PopoverContent
          side="right"
          align="start"
          sideOffset={6}
          collisionPadding={8}
          className="w-40 p-1"
          onOpenAutoFocus={(e) => e.preventDefault()}
          // Keep focus on the rename input instead of jumping back to the ⋯ button.
          onCloseAutoFocus={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-gray-800 hover:bg-gray-50"
            onClick={() => {
              setMenuOpen(false);
              setDraftLabel(displayLabel);
              setRenaming(true);
            }}
          >
            <Pencil className="h-3.5 w-3.5 shrink-0" />
            Rename
          </button>
          {isRenamed ? (
            <button
              type="button"
              className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-gray-800 hover:bg-gray-50"
              onClick={() => {
                onRename(column.label);
                setMenuOpen(false);
              }}
            >
              <Tag className="h-3.5 w-3.5 shrink-0" />
              Reset label
            </button>
          ) : null}
          <button
            type="button"
            className="flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-sm text-red-600 hover:bg-red-50"
            onClick={() => {
              setMenuOpen(false);
              onRemove();
            }}
          >
            <Trash2 className="h-3.5 w-3.5 shrink-0" />
            Remove
          </button>
        </PopoverContent>
      </Popover>
    </div>
  );
}

export function LeadsColumnSettingsPopover({
  columns,
  visibility,
  displayOrder,
  labels = {},
  onVisibilityChange,
  onOrderChange,
  onLabelChange,
  onSelectAll,
  onDeselectAll,
  onReset,
  resetLabel,
}: LeadsColumnSettingsPopoverProps) {
  const [open, setOpen] = useState(false);
  const [addOpen, setAddOpen] = useState(false);
  const [hiddenColumnSearch, setHiddenColumnSearch] = useState("");

  const columnById = useMemo(() => {
    const map = new Map<string, LeadsColumnSettingsColumn>();
    columns.forEach((c) => map.set(c.id, c));
    return map;
  }, [columns]);

  const visibleOrdered = useMemo(() => {
    const fromOrder = displayOrder
      .map((id) => columnById.get(id))
      .filter((c): c is LeadsColumnSettingsColumn => {
        if (!c) return false;
        return !!visibility[c.id] || !!c.alwaysVisible;
      });
    const seen = new Set(fromOrder.map((c) => c.id));
    columns.forEach((c) => {
      if (seen.has(c.id)) return;
      if (c.alwaysVisible || visibility[c.id]) {
        fromOrder.push(c);
        seen.add(c.id);
      }
    });
    return fromOrder;
  }, [columns, columnById, displayOrder, visibility]);

  const hiddenColumns = useMemo(
    () => columns.filter((c) => !c.alwaysVisible && !visibility[c.id]),
    [columns, visibility],
  );

  const filteredHiddenColumns = useMemo(() => {
    const query = hiddenColumnSearch.trim().toLowerCase();
    if (!query) return hiddenColumns;
    return hiddenColumns.filter((column) => {
      const custom = labels[column.id];
      const displayLabel =
        typeof custom === "string" && custom.trim()
          ? custom.trim()
          : column.label;
      return (
        column.label.toLowerCase().includes(query) ||
        displayLabel.toLowerCase().includes(query) ||
        column.id.toLowerCase().replace(/[_:]/g, " ").includes(query)
      );
    });
  }, [hiddenColumns, hiddenColumnSearch, labels]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
    }),
  );

  const handleDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const ids = visibleOrdered.map((c) => c.id);
    const oldIndex = ids.indexOf(String(active.id));
    const newIndex = ids.indexOf(String(over.id));
    if (oldIndex < 0 || newIndex < 0) return;
    onOrderChange(arrayMove(ids, oldIndex, newIndex));
  };

  const displayLabelFor = (column: LeadsColumnSettingsColumn) => {
    const custom = labels[column.id];
    if (typeof custom === "string" && custom.trim()) return custom.trim();
    return column.label;
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className="inline-flex h-9 w-9 items-center justify-center rounded-md border border-[#e5e7eb] bg-white text-gray-700 shadow-none transition-colors hover:bg-gray-50"
          aria-label="View settings"
          title="View settings"
        >
          <Columns3Cog className="h-4 w-4" />
        </button>
      </PopoverTrigger>
      <PopoverContent
        align="start"
        className="w-72 p-0"
        onOpenAutoFocus={(e) => e.preventDefault()}
      >
        <TooltipProvider delayDuration={200}>
        <div className="border-b border-gray-100 px-3 py-2.5">
          <p className="text-xs font-bold uppercase tracking-wider text-gray-400">
            View settings
          </p>
          <div className="mt-1.5 flex items-center gap-3">
            <button
              type="button"
              className="text-xs font-medium text-gray-700 hover:text-gray-900"
              onClick={onSelectAll}
            >
              Select all
            </button>
            <button
              type="button"
              className="text-xs font-medium text-gray-700 hover:text-gray-900"
              onClick={onDeselectAll}
            >
              Deselect all
            </button>
          </div>
        </div>

        <div className="max-h-72 overflow-y-auto px-1.5 py-1.5">
          {visibleOrdered.length === 0 ? (
            <p className="px-2 py-6 text-center text-sm text-gray-500">
              No columns in this view. Add a column below.
            </p>
          ) : (
          <DndContext
            sensors={sensors}
            collisionDetection={closestCenter}
            onDragEnd={handleDragEnd}
          >
            <SortableContext
              items={visibleOrdered.map((c) => c.id)}
              strategy={verticalListSortingStrategy}
            >
              {visibleOrdered.map((column) => (
                <SortableVisibleColumnRow
                  key={column.id}
                  column={column}
                  displayLabel={displayLabelFor(column)}
                  onRename={(nextLabel) => onLabelChange(column.id, nextLabel)}
                  onRemove={() => onVisibilityChange(column.id, false)}
                />
              ))}
            </SortableContext>
          </DndContext>
          )}
        </div>

        <div className="border-t border-gray-100 p-1.5">
          <Popover
            open={addOpen}
            onOpenChange={(nextOpen) => {
              setAddOpen(nextOpen);
              if (!nextOpen) setHiddenColumnSearch("");
            }}
          >
            <PopoverTrigger asChild>
              <button
                type="button"
                disabled={hiddenColumns.length === 0}
                className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm font-medium text-gray-800 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50"
              >
                <Plus className="h-3.5 w-3.5 shrink-0 text-gray-500" />
                <span className="min-w-0 flex-1 truncate">
                  Add column to view
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-gray-400" />
              </button>
            </PopoverTrigger>
            <PopoverContent
              side="right"
              align="start"
              sideOffset={8}
              className="flex w-64 flex-col p-0"
            >
              <p className="px-3 pb-2 pt-3 text-xs font-bold uppercase tracking-wider text-gray-400">
                Hidden columns
              </p>
              <div className="shrink-0 px-3 pb-3">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-gray-400" />
                  <Input
                    value={hiddenColumnSearch}
                    onChange={(e) => setHiddenColumnSearch(e.target.value)}
                    placeholder="Search columns…"
                    autoComplete="off"
                    aria-label="Search hidden columns"
                    className="h-8 border-gray-200 pl-8 pr-2.5 text-sm shadow-none"
                    onKeyDown={(e) => {
                      if (e.key === "Escape") {
                        e.stopPropagation();
                        if (hiddenColumnSearch) {
                          setHiddenColumnSearch("");
                          return;
                        }
                        setAddOpen(false);
                      }
                    }}
                  />
                </div>
              </div>
              <div className="max-h-64 overflow-y-auto border-t border-gray-100 px-1.5 py-1.5">
                {filteredHiddenColumns.length === 0 ? (
                  <p className="px-2 py-4 text-center text-sm text-gray-500">
                    No columns found
                  </p>
                ) : (
                  filteredHiddenColumns.map((column) => {
                    const Icon = columnIcon(column.id);
                    return (
                      <button
                        key={column.id}
                        type="button"
                        className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-sm text-gray-800 hover:bg-gray-50"
                        onClick={() => {
                          onVisibilityChange(column.id, true);
                          setAddOpen(false);
                        }}
                      >
                        <Icon className="h-3.5 w-3.5 shrink-0 text-gray-500" />
                        <span className="truncate">{column.label}</span>
                      </button>
                    );
                  })
                )}
              </div>
            </PopoverContent>
          </Popover>

          <button
            type="button"
            className="mt-0.5 flex w-full items-center rounded-md px-2 py-2 text-left text-xs font-semibold text-gray-700 hover:bg-gray-50"
            onClick={onReset}
          >
            Reset to {resetLabel}
          </button>
        </div>
        </TooltipProvider>
      </PopoverContent>
    </Popover>
  );
}

