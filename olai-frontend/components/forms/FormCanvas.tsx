// @ts-nocheck
import React, { useState, useRef } from "react";
import {
  GripVertical, Trash2, Copy, ChevronUp, ChevronDown, Star,
  Columns, Square, MonitorPlay,
} from "lucide-react";
import { cn } from "@/lib/utils";
import { FormField, FieldType, FormSettings, formBoxWidthClass, labelFontSizePx } from "./field-types";
import { FieldHelpText } from "./FieldHelpText";
import { defaultField, safeEmbedSrc, parseEmbedHeight } from "./field-utils";
import { surfaceBackgroundStyles } from "./backgroundStyle";
interface FormCanvasProps {
  fields: FormField[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (fields: FormField[]) => void;
  onAddField: (type: FieldType) => void;
  formName: string;
  formDescription: string;
  formSettings?: FormSettings;
}

const HEIGHT_PX: Record<string, number> = { sm: 32, md: 40, lg: 48 };
const RADIUS_PX: Record<string, number>  = { none: 0, sm: 4, md: 6, lg: 12, full: 9999 };

interface PreviewStyles {
  height?: number;
  radius?: number;
  borderColor?: string;
}

function FieldPreview({ field, styles }: { field: FormField; styles?: PreviewStyles }) {
  const h  = styles?.height  ?? 40;
  const r  = styles?.radius  ?? 6;
  const bc = styles?.borderColor;

  const inputStyle: React.CSSProperties = {
    height: `${h}px`,
    borderRadius: `${r}px`,
    display: "flex",
    alignItems: "center",
    ...(bc ? { borderColor: bc } : {}),
  };
  const base = "w-full px-3 border border-gray-200 bg-gray-50 text-sm text-gray-400 cursor-default";

  switch (field.type) {
    // Mirrors the public form, which prefixes every phone field with a country
    // code selector. Without this the editor showed a bare box, so the field
    // looked like it collected a country-less number.
    case "whatsapp":
    case "phone":
      return (
        <div>
        <div className="flex w-full">
          <div
            className="w-[100px] shrink-0 flex items-center justify-between px-3 border border-r-0 border-gray-200 bg-gray-100 text-sm text-gray-400"
            style={{
              height: `${h}px`,
              borderTopLeftRadius: `${r}px`,
              borderBottomLeftRadius: `${r}px`,
              ...(bc ? { borderColor: bc } : {}),
            }}
          >
            <span>+91</span>
            <ChevronDown className="w-3.5 h-3.5" />
          </div>
          <div
            className={cn(base, "flex items-center")}
            style={{ ...inputStyle, borderTopLeftRadius: 0, borderBottomLeftRadius: 0 }}
          >
            {field.placeholder || "Your answer…"}
          </div>
        </div>
        </div>
      );
    case "textarea":
      return (
        <div
          className={cn(base, "py-2")}
          style={{ borderRadius: `${r}px`, minHeight: "64px", ...(bc ? { borderColor: bc } : {}) }}
        >
          {field.placeholder || "Your answer…"}
        </div>
      );
    case "dropdown":
      return (
        <div className={cn(base, "flex items-center justify-between")} style={inputStyle}>
          <span>{field.placeholder || "Select an option"}</span>
          <ChevronDown className="w-3.5 h-3.5" />
        </div>
      );
    case "multiselect":
      return (
        <div className="space-y-1">
          {(field.options?.slice(0, 3) ?? ["Option 1", "Option 2"]).map((opt, i) => (
            <div key={i} className="flex items-center gap-2 text-sm text-gray-500">
              <div className="w-3.5 h-3.5 rounded-sm border border-gray-300 flex-shrink-0 bg-white" />
              {opt}
            </div>
          ))}
        </div>
      );
    case "radio":
      return (
        <div className="space-y-1">
          {(field.options?.slice(0, 3) ?? ["Option 1", "Option 2"]).map((opt, i) => (
            <div key={i} className="flex items-center gap-2 text-sm text-gray-500">
              <div className="w-3.5 h-3.5 rounded-full border border-gray-300 flex-shrink-0 bg-white" />
              {opt}
            </div>
          ))}
        </div>
      );
    case "checkbox":
      return (
        <div className="flex items-center gap-2 text-sm text-gray-500">
          <div className="w-3.5 h-3.5 rounded-[3px] border border-gray-300 flex-shrink-0 bg-white" aria-hidden />
          <span>{field.label}</span>
        </div>
      );
    case "date":
      return <div className={base} style={inputStyle}>MM / DD / YYYY</div>;
    case "rating":
      return (
        <div className="flex gap-1">
          {Array.from({ length: field.max ?? 5 }).map((_, i) => (
            <Star key={i} className="w-5 h-5 text-gray-300" />
          ))}
        </div>
      );
    case "divider":
      return <hr className="border-gray-200 mt-1" />;
    case "heading":
      return null;
    case "embed": {
      const rawSrc = safeEmbedSrc(field.embed_url || field.embed_html);
      const ih = Math.min(parseEmbedHeight(field), 520);
      if (rawSrc) {
        return (
          <iframe
            title=""
            src={rawSrc}
            className="w-full max-w-full rounded-lg border border-gray-200 bg-white pointer-events-none block shrink-0"
            style={{ height: `${ih}px`, width: "100%" }}
            loading="lazy"
          />
        );
      }
      return (
        <div
          className="flex flex-col items-center justify-center gap-2 rounded-lg border border-dashed border-gray-200 bg-gray-50 text-gray-400 px-3 py-6"
          style={{ minHeight: 120, maxHeight: ih }}
        >
          <MonitorPlay className="w-8 h-8 opacity-60" />
          <span className="text-xs font-medium">Add embed URL</span>
        </div>
      );
    }
    default:
      return <div className={base} style={inputStyle}>{field.placeholder || "Your answer…"}</div>;
  }
}

function FieldCard({
  field,
  idx,
  total,
  isSelected,
  isDragOver,
  onSelect,
  onDelete,
  onDuplicate,
  onMoveUp,
  onMoveDown,
  onToggleWidth,
  dragHandleProps,
  dropProps,
  previewStyles,
  fieldLabelStyle,
  headingStyle,
  isPreviewCentered,
}: any) {
  const isLayout = ["heading", "divider"].includes(field.type);
  const isHalf = field.width === "half";

  return (
    <div
      {...dropProps}
      onClick={(e) => { e.stopPropagation(); onSelect(field.id); }}
      className={cn(
        "group relative rounded-lg border p-3 cursor-pointer transition-all",
        isSelected
          ? "border-primary bg-primary/5 ring-1 ring-primary/20"
          : "border-transparent hover:border-gray-200 hover:bg-gray-50",
        isDragOver && "border-primary border-dashed bg-primary/5",
        isHalf ? "min-h-[70px]" : ""
      )}
    >
      {/* Drag handle */}
      <div
        {...dragHandleProps}
        className="absolute left-1.5 top-1/2 -translate-y-1/2 opacity-0 group-hover:opacity-100 transition-opacity cursor-grab active:cursor-grabbing"
      >
        <GripVertical className="w-4 h-4 text-gray-400" />
      </div>

      {/* Actions */}
      <div className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 flex gap-0.5 transition-opacity">
        {/* Width toggle — not for layout elements */}
        {!isLayout && (
          <button
            onClick={(e) => { e.stopPropagation(); onToggleWidth(field.id); }}
            title={isHalf ? "Make full width" : "Make half width"}
            className="p-1 rounded hover:bg-gray-100"
          >
            {isHalf ? (
              <Square className="w-3.5 h-3.5 text-primary" />
            ) : (
              <Columns className="w-3.5 h-3.5 text-gray-400" />
            )}
          </button>
        )}
        <button
          onClick={(e) => { e.stopPropagation(); onMoveUp(); }}
          className="p-1 rounded hover:bg-gray-100"
          disabled={idx === 0}
        >
          <ChevronUp className="w-3.5 h-3.5 text-gray-400" />
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onMoveDown(); }}
          className="p-1 rounded hover:bg-gray-100"
          disabled={idx === total - 1}
        >
          <ChevronDown className="w-3.5 h-3.5 text-gray-400" />
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onDuplicate(field.id); }}
          className="p-1 rounded hover:bg-gray-100"
        >
          <Copy className="w-3.5 h-3.5 text-gray-400" />
        </button>
        <button
          onClick={(e) => { e.stopPropagation(); onDelete(field.id); }}
          className="p-1 rounded hover:bg-red-50 hover:text-red-500"
        >
          <Trash2 className="w-3.5 h-3.5" />
        </button>
      </div>

      <div className="pl-4">
        {field.type === "heading" ? (
          <h3 style={headingStyle}>
            {field.label || "Section Heading"}
          </h3>
        ) : (
          <>
            {field.type !== "checkbox" && field.type !== "divider" && (
              <div className="flex items-center gap-1.5 mb-2">
                <label className="font-medium" style={fieldLabelStyle}>
                  {field.label || "Untitled field"}
                </label>
                {field.required && (
                  <span className="text-red-500" style={{ fontSize: fieldLabelStyle?.fontSize ?? "14px" }}>
                    *
                  </span>
                )}
              </div>
            )}
            <FieldPreview field={field} styles={previewStyles} />
            {/* Help text — below the preview */}
            {field.help_text && (
              <FieldHelpText centered={isPreviewCentered}>{field.help_text}</FieldHelpText>
            )}
          </>
        )}
      </div>
    </div>
  );
}

function buildRows(fieldsList: FormField[]) {
  type Row = { type: "full" | "pair" | "half_single"; fields: FormField[] };
  const rows: Row[] = [];
  let i = 0;
  while (i < fieldsList.length) {
    const f = fieldsList[i];
    const isLayout = (fld: FormField) => ["heading", "divider"].includes(fld.type);
    if (!isLayout(f) && f.width === "half") {
      const next = fieldsList[i + 1];
      const nextIsHalf =
        next && !isLayout(next) && next.width === "half";
      if (nextIsHalf) {
        rows.push({ type: "pair", fields: [f, next] });
        i += 2;
        continue;
      }
      rows.push({ type: "half_single", fields: [f] });
      i++;
      continue;
    }
    rows.push({ type: "full", fields: [f] });
    i++;
  }
  return rows;
}

export default function FormCanvas({
  fields,
  selectedId,
  onSelect,
  onChange,
  onAddField,
  formName,
  formDescription,
  formSettings,
}: FormCanvasProps) {
  const s           = formSettings ?? {};
  const displayTitle = s.form_title || formName || "Untitled Form";
  const displayDesc  = s.form_description ?? formDescription ?? "";
  const bgColor      = s.background_color;
  const cardBg       = s.form_bg_color;
  const btnColor     = s.button_color;
  const btnTextColor = s.button_text_color;
  const isCentered   = s.alignment === "center";
  const labelPxCanvas = labelFontSizePx(s.label_font_size);
  const headingPxCanvas = Math.round(labelPxCanvas * 1.125);
  const defaultLabelColor = "#374151";
  const fieldLabelStyle: React.CSSProperties = {
    ...(s.label_color ? { color: s.label_color } : { color: defaultLabelColor }),
    fontSize: `${labelPxCanvas}px`,
    fontWeight: 500,
  };
  const headingStyle: React.CSSProperties = {
    ...(s.label_color ? { color: s.label_color } : { color: defaultLabelColor }),
    fontSize: `${headingPxCanvas}px`,
    fontWeight: 600,
  };
  const isBtnHalf    = s.button_width === "half";
  const btnAlign = s.button_align ?? "left";
  const btnJustify =
    btnAlign === "center" ? "justify-center" : btnAlign === "right" ? "justify-end" : "justify-start";
  // Preview styles for field inputs
  const previewStyles: PreviewStyles = {
    height: { sm: 32, md: 40, lg: 48 }[s.input_height ?? "md"] ?? 40,
    radius: { none: 0, sm: 4, md: 6, lg: 12, full: 9999 }[s.input_border_radius ?? "md"] ?? 6,
    borderColor: s.input_border_color || undefined,
  };
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dragOverId, setDragOverId] = useState<string | null>(null);
  const [dropZoneActive, setDropZoneActive] = useState(false);
  const canvasRef = useRef<HTMLDivElement>(null);

  // ── Reorder existing fields ───────────────────────────────────────────────
  const handleFieldDragStart = (e: any, id: string) => {
    setDraggingId(id);
    e.dataTransfer.setData("fieldId", id);
    e.dataTransfer.effectAllowed = "move";
  };

  const handleFieldDragOver = (e: any, id: string) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverId(id);
    setDropZoneActive(false);
  };

  const handleFieldDrop = (e: any, targetId: string) => {
    e.preventDefault();
    e.stopPropagation();
    const fromId = e.dataTransfer.getData("fieldId");
    const fieldType = e.dataTransfer.getData("fieldType") as FieldType;

    if (fieldType && !fromId) {
      // Dropped a new field type from the palette — insert before target
      const targetIdx = fields.findIndex((f) => f.id === targetId);
      onAddFieldAt(fieldType, targetIdx);
    } else if (fromId && fromId !== targetId) {
      // Reorder
      const fromIdx = fields.findIndex((f) => f.id === fromId);
      const toIdx = fields.findIndex((f) => f.id === targetId);
      const next = [...fields];
      const [moved] = next.splice(fromIdx, 1);
      next.splice(toIdx, 0, moved);
      onChange(next);
    }
    setDraggingId(null);
    setDragOverId(null);
  };

  // ── Drop onto empty canvas / drop zone at end ─────────────────────────────
  const handleCanvasDragOver = (e: any) => {
    e.preventDefault();
    if (!dragOverId) setDropZoneActive(true);
  };

  const handleCanvasDrop = (e: any) => {
    e.preventDefault();
    const fieldType = e.dataTransfer.getData("fieldType") as FieldType;
    if (fieldType) {
      onAddField(fieldType);
    }
    setDropZoneActive(false);
    setDragOverId(null);
  };

  const handleCanvasDragLeave = () => {
    setDropZoneActive(false);
  };

  // ── Helper: insert at index ───────────────────────────────────────────────
  function onAddFieldAt(type: FieldType, idx: number) {
    const newField = defaultField(type);
    const next = [...fields];
    next.splice(idx, 0, newField);
    onChange(next);
  }

  // ── Field operations ─────────────────────────────────────────────────────
  const moveField = (fromIdx: number, toIdx: number) => {
    const next = [...fields];
    const [moved] = next.splice(fromIdx, 1);
    next.splice(toIdx, 0, moved);
    onChange(next);
  };

  const deleteField = (id: string) => {
    onChange(fields.filter((f) => f.id !== id));
    if (selectedId === id) onSelect(null);
  };

  const duplicateField = (id: string) => {
    const idx = fields.findIndex((f) => f.id === id);
    if (idx === -1) return;
    const copy = { ...fields[idx], id: `f_${Date.now()}` };
    const next = [...fields];
    next.splice(idx + 1, 0, copy);
    onChange(next);
  };

  const toggleWidth = (id: string) => {
    onChange(
      fields.map((f) =>
        f.id === id
          ? { ...f, width: f.width === "half" ? "full" : "half" }
          : f
      )
    );
  };

  const rows = buildRows(fields);

  return (
    <div
      ref={canvasRef}
      className="flex-1 min-h-0 h-full overflow-y-auto p-6 flex justify-center bg-gray-100"
      style={bgColor ? surfaceBackgroundStyles(bgColor) : undefined}
      onDragOver={handleCanvasDragOver}
      onDrop={handleCanvasDrop}
      onDragLeave={handleCanvasDragLeave}
      onClick={() => onSelect(null)}
    >
      <div className={cn("w-full", formBoxWidthClass(s.form_box_width))}>
        {/* ONE card — header + fields + submit all together */}
        <div
          className={cn(
            "rounded-2xl border border-gray-200 shadow-sm overflow-visible",
            !cardBg && "bg-white"
          )}
          style={cardBg ? surfaceBackgroundStyles(cardBg) : undefined}
        >
          {/* Header */}
          <div className={`px-6 pt-5 pb-4 border-b border-gray-100 ${isCentered ? "text-center" : ""}`}>
            <h2 className="text-lg font-bold text-gray-900">{displayTitle}</h2>
            {displayDesc && (
              <p className="text-sm text-gray-500 mt-0.5">{displayDesc}</p>
            )}
          </div>

          {/* Fields area */}
          <div className="px-6 py-4">
            {fields.length === 0 ? (
              <div
                className={cn(
                  "rounded-xl border-2 border-dashed py-12 text-center transition-colors",
                  dropZoneActive ? "border-primary bg-primary/5" : "border-gray-200"
                )}
              >
                <p className="text-sm text-gray-400">
                  {dropZoneActive ? "Drop to add field" : "Drag fields from the left panel or click to add"}
                </p>
              </div>
            ) : (
              <div className="space-y-1">
                {rows.map((row) => {
                  if (row.type === "pair") {
                    return (
                      <div key={row.fields.map((f) => f.id).join("-")} className="grid grid-cols-2 gap-2 w-full min-w-0">
                        {row.fields.map((field) => {
                          const idx = fields.findIndex((f) => f.id === field.id);
                          return (
                            <FieldCard
                              key={field.id}
                              field={field}
                              idx={idx}
                              total={fields.length}
                              isSelected={selectedId === field.id}
                              isDragOver={dragOverId === field.id}
                              onSelect={onSelect}
                              onDelete={deleteField}
                              onDuplicate={duplicateField}
                              onMoveUp={() => moveField(idx, Math.max(0, idx - 1))}
                              onMoveDown={() => moveField(idx, Math.min(fields.length - 1, idx + 1))}
                              onToggleWidth={toggleWidth}
                              previewStyles={previewStyles}
                              fieldLabelStyle={fieldLabelStyle}
                              headingStyle={headingStyle}
                              isPreviewCentered={isCentered}
                              dragHandleProps={{
                                draggable: true,
                                onDragStart: (e: any) => handleFieldDragStart(e, field.id),
                              }}
                              dropProps={{
                                onDragOver: (e: any) => handleFieldDragOver(e, field.id),
                                onDrop: (e: any) => handleFieldDrop(e, field.id),
                                onDragLeave: () => setDragOverId(null),
                              }}
                            />
                          );
                        })}
                      </div>
                    );
                  }

                  if (row.type === "half_single") {
                    const field = row.fields[0];
                    const idx = fields.findIndex((f) => f.id === field.id);
                    return (
                      <div key={field.id} className="grid grid-cols-2 gap-2 w-full min-w-0">
                        <FieldCard
                          field={field}
                          idx={idx}
                          total={fields.length}
                          isSelected={selectedId === field.id}
                          isDragOver={dragOverId === field.id}
                          onSelect={onSelect}
                          onDelete={deleteField}
                          onDuplicate={duplicateField}
                          onMoveUp={() => moveField(idx, Math.max(0, idx - 1))}
                          onMoveDown={() => moveField(idx, Math.min(fields.length - 1, idx + 1))}
                          onToggleWidth={toggleWidth}
                          previewStyles={previewStyles}
                          fieldLabelStyle={fieldLabelStyle}
                          headingStyle={headingStyle}
                          isPreviewCentered={isCentered}
                          dragHandleProps={{
                            draggable: true,
                            onDragStart: (e: any) => handleFieldDragStart(e, field.id),
                          }}
                          dropProps={{
                            onDragOver: (e: any) => handleFieldDragOver(e, field.id),
                            onDrop: (e: any) => handleFieldDrop(e, field.id),
                            onDragLeave: () => setDragOverId(null),
                          }}
                        />
                        <div className="min-w-0" aria-hidden />
                      </div>
                    );
                  }

                  const field = row.fields[0];
                  const idx = fields.findIndex((f) => f.id === field.id);
                  return (
                    <FieldCard
                      key={field.id}
                      field={field}
                      idx={idx}
                      total={fields.length}
                      isSelected={selectedId === field.id}
                      isDragOver={dragOverId === field.id}
                      onSelect={onSelect}
                      onDelete={deleteField}
                      onDuplicate={duplicateField}
                      onMoveUp={() => moveField(idx, Math.max(0, idx - 1))}
                      onMoveDown={() => moveField(idx, Math.min(fields.length - 1, idx + 1))}
                      onToggleWidth={toggleWidth}
                      previewStyles={previewStyles}
                      fieldLabelStyle={fieldLabelStyle}
                      headingStyle={headingStyle}
                      isPreviewCentered={isCentered}
                      dragHandleProps={{
                        draggable: true,
                        onDragStart: (e: any) => handleFieldDragStart(e, field.id),
                      }}
                      dropProps={{
                        onDragOver: (e: any) => handleFieldDragOver(e, field.id),
                        onDrop: (e: any) => handleFieldDrop(e, field.id),
                        onDragLeave: () => setDragOverId(null),
                      }}
                    />
                  );
                })}

                {/* Drop zone at end */}
                <div
                  className={cn(
                    "h-8 rounded-lg border-2 border-dashed flex items-center justify-center text-xs transition-colors",
                    dropZoneActive
                      ? "border-primary bg-primary/5 text-primary"
                      : "border-transparent text-transparent"
                  )}
                >
                  Drop here to add at end
                </div>
              </div>
            )}
          </div>

          {/* Submit button preview — inside the card */}
          <div className={cn("px-6 pb-5 pt-1 flex w-full min-w-0", btnJustify)}>
            <button
              tabIndex={-1}
              className="py-2.5 text-sm font-medium pointer-events-none opacity-80 shrink-0"
              style={{
                backgroundColor: btnColor || "#f97316",
                color: btnTextColor || "#ffffff",
                borderRadius: `${previewStyles.radius ?? 6}px`,
                width: isBtnHalf ? "50%" : "100%",
                maxWidth: isBtnHalf ? "50%" : undefined,
                minWidth: isBtnHalf ? "140px" : undefined,
              }}
            >
              {s.submit_text || "Submit"}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
