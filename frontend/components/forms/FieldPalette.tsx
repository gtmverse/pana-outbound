// @ts-nocheck
import {
  Type, Mail, Phone, Hash, ChevronDown, CheckSquare,
  Square, Circle, AlignLeft, Calendar, Star, Minus, Heading, Code, MessageCircle } from "lucide-react";
import { cn } from "@/lib/utils";
import { FieldType, FIELD_TYPE_META } from "./field-types";

const ICON_MAP: Record<string, any> = {
  MessageCircle,
  Type, Mail, Phone, Hash, ChevronDown, CheckSquare,
  Square, Circle, AlignLeft, Calendar, Star, Minus, Heading, Code,
};

const FIELD_GROUPS = [
  {
    label: "Input Fields",
    types: ["text", "email", "phone", "whatsapp", "number", "textarea", "date"] as FieldType[],
  },
  {
    label: "Choice Fields",
    types: ["dropdown", "multiselect", "radio", "checkbox", "rating"] as FieldType[],
  },
  {
    label: "Layout",
    types: ["heading", "divider", "embed"] as FieldType[],
  },
];

interface FieldPaletteProps {
  onAdd: (type: FieldType) => void;
  /** When true, omit outer border and duplicate "Fields" heading (used inside tabbed sidebar). */
  embedded?: boolean;
}

export default function FieldPalette({ onAdd, embedded = false }: FieldPaletteProps) {
  const handleDragStart = (e: React.DragEvent, type: FieldType) => {
    // Signal that this is a new field being added (not a reorder)
    e.dataTransfer.setData("fieldType", type);
    e.dataTransfer.effectAllowed = "copy";
  };

  return (
    <div
      className={cn(
        "h-full overflow-y-auto p-3 bg-white",
        !embedded && "border-r border-gray-200",
      )}
    >
      {!embedded ? (
        <p className="text-[10px] font-bold text-gray-400 uppercase tracking-wider px-1 mb-3">
          Fields
        </p>
      ) : null}

      {FIELD_GROUPS.map((group) => (
        <div key={group.label} className="mb-4">
          <p className="text-[10px] font-semibold text-gray-400 uppercase tracking-wider px-1 mb-1.5">
            {group.label}
          </p>
          <div className="space-y-1">
            {group.types.map((type) => {
              const meta = FIELD_TYPE_META[type];
              const Icon = ICON_MAP[meta.icon] ?? Type;
              return (
                <button
                  key={type}
                  draggable
                  onDragStart={(e) => handleDragStart(e, type)}
                  onClick={() => onAdd(type)}
                  className={cn(
                    "w-full flex items-center gap-2.5 px-2.5 py-2 rounded-lg",
                    "text-left text-sm text-gray-700 hover:bg-white hover:shadow-sm",
                    "border border-transparent hover:border-gray-200 transition-all",
                    "cursor-grab active:cursor-grabbing active:scale-95"
                  )}
                >
                  <div className="w-7 h-7 rounded-md bg-white border border-gray-200 flex items-center justify-center flex-shrink-0 shadow-sm">
                    <Icon className="w-3.5 h-3.5 text-gray-500" />
                  </div>
                  <div className="min-w-0">
                    <p className="font-medium text-xs leading-none mb-0.5">{meta.label}</p>
                    <p className="text-[10px] text-gray-400 truncate">{meta.description}</p>
                  </div>
                </button>
              );
            })}
          </div>
        </div>
      ))}
    </div>
  );
}
