import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Canvas,
  FabricImage,
  FabricObject,
  Gradient,
  Group,
  Rect,
  Textbox,
} from "fabric";
import {
  ArrowDown,
  ArrowUp,
  ImagePlus,
  Minus,
  Plus,
  Redo2,
  Square,
  Trash2,
  Type,
  Undo2,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { assetUrl, type CardDoc, type Layer } from "../templates/JsonCardTemplate";

/**
 * Fabric.js editor for the layered card JSON. Fabric is only the editing
 * surface: every change is written back to the same layers, and live cards keep
 * drawing that JSON as normal page elements (JsonCard).
 */

/** `box` is the layer's intended size at `base` scale; Fabric's own size can differ (images keep their aspect, groups grow). */
type Tagged = FabricObject & {
  layerId?: string;
  box?: { width: number; height: number; scaleX: number; scaleY: number };
  /** Text shrunk on load to fit its box, as the live card does; the authored size is saved unless the user resizes it. */
  autoFit?: { from: number; to: number };
  /** Text drawn this far below its layer's top, where CSS centers the first line in its line height. */
  textShift?: number;
};

/** Fabric starts a line at the box top; CSS puts the half-leading above it. */
function textShiftOf(s: Layer["styling"]) {
  const size = s.font_size || 16;
  return Math.max(0, ((s.line_height || 1.2) - 1.13) * size) / 2;
}

/** Layer names the card fills from the member's details (see resolveFills). */
const BINDINGS = [
  "Text",
  "Full Name",
  "First Name",
  "Last Name",
  "Designation",
  "Company",
  "Location",
  "Designation and Company",
  "Company and Location",
  "Eyebrow",
  "Bio",
  "Bio Line 1",
  "Bio Line 2",
  "Contact mail",
  "Contact phone",
  "Contact globe",
  "Contact address",
  "QR Caption",
  "Save my contact",
  "Profile Picture",
  "Brand Mark",
  "Cover",
  "Contact QR Code",
];

const FONTS: Record<string, string> = {
  Geist: "Geist, Arial, sans-serif",
  "Geist Mono": "'Geist Mono', 'Courier New', monospace",
  Newsreader: "Newsreader, Georgia, serif",
};
const MAX_UPLOAD = 400_000;

const uid = () => `el_${Math.random().toString(36).slice(2, 10)}`;

/** CSS gradients can't be drawn by Fabric; show their colors top to bottom. */
function fabricFill(css: string | undefined, width: number, height: number) {
  if (!css) return "transparent";
  if (!/gradient|url\(/.test(css)) return css;
  const colors = css.match(/#[0-9a-f]{3,8}\b|rgba?\([^)]+\)/gi) || [];
  if (colors.length < 2) return colors[0] || "transparent";
  return new Gradient({
    type: "linear",
    coords: { x1: 0, y1: -height / 2, x2: 0, y2: height / 2 },
    colorStops: colors.map((color, i) => ({ offset: i / (colors.length - 1), color })),
  });
}

/** Fabric can't blur a shape; a blurred one is drawn as its color fading out from the center. */
function glowFill(color: string) {
  return new Gradient({
    type: "radial",
    gradientUnits: "percentage",
    coords: { x1: 0.5, y1: 0.5, r1: 0, x2: 0.5, y2: 0.5, r2: 0.5 },
    colorStops: [
      { offset: 0, color },
      { offset: 0.55, color },
      { offset: 1, color: "rgba(255,255,255,0)" },
    ],
  });
}

function layoutOf(obj: Tagged, layer: Layer) {
  // Text is anchored by its top edge; its height grows with its lines but never below the authored box.
  if (obj instanceof Textbox && !obj.angle) {
    const width = obj.width * obj.scaleX;
    return {
      x: Math.round(obj.left - width / 2),
      y: Math.round(obj.top - ((obj as Tagged).textShift || 0)),
      width: Math.round(width),
      height: Math.max(layer.layout.height, Math.round(obj.height * obj.scaleY)),
      rotation_deg: undefined,
    };
  }
  const center = obj.getCenterPoint();
  const box = obj.box;
  const width = box ? (box.width * obj.scaleX) / box.scaleX : obj.width * obj.scaleX;
  const height = box ? (box.height * obj.scaleY) / box.scaleY : obj.height * obj.scaleY;
  return {
    x: Math.round(center.x - width / 2),
    y: Math.round(center.y - height / 2),
    width: Math.round(width),
    height: Math.round(height),
    rotation_deg: Math.round(obj.angle || 0) || undefined,
  };
}

const placed = (l: Layer) => ({
  originX: "center" as const,
  originY: "center" as const,
  left: l.layout.x + l.layout.width / 2,
  top: l.layout.y + l.layout.height / 2,
  angle: l.layout.rotation_deg || 0,
});

export async function toFabric(layer: Layer): Promise<Tagged> {
  const { layout: L, styling: s } = layer;
  let obj: FabricObject;

  if (layer.type === "text") {
    obj = new Textbox(String(s.content ?? ""), {
      width: Math.max(20, L.width),
      fontSize: s.font_size,
      fontFamily: FONTS[s.font_family] || s.font_family || FONTS.Geist,
      fontWeight: s.font_weight,
      fontStyle: s.font_style || "normal",
      fill: s.color,
      textAlign: s.text_align || "left",
      lineHeight: s.line_height || 1.2,
      charSpacing: s.letter_spacing ? (s.letter_spacing / s.font_size) * 1000 : 0,
      splitByGrapheme: false,
    });
  } else if (layer.type === "button_group") {
    const bg = new Rect({
      width: L.width,
      height: L.height,
      rx: L.border_radius || 0,
      ry: L.border_radius || 0,
      fill: fabricFill(s.background_color, L.width, L.height),
      stroke: s.border_color,
      strokeWidth: s.border_color ? s.border_width || 2 : 0,
      originX: "center",
      originY: "center",
    });
    const pad = Math.min(s.padding_left ?? (s.text_align === "left" ? 40 : 16), Math.max(0, L.width - 24));
    const label = new Textbox(String(s.label ?? ""), {
      width: Math.max(20, L.width - pad - 8),
      fontSize: s.font_size,
      fontFamily: FONTS[s.font_family] || FONTS.Geist,
      fontWeight: s.font_weight,
      fill: s.text_color,
      textAlign: s.text_align === "left" ? "left" : "center",
      originX: "left",
      originY: "center",
      left: -L.width / 2 + pad,
      top: 0,
    });
    // Like the live card: one line, shrunk to fit rather than wrapped.
    const size = s.font_size || 16;
    for (let next = size; next > size * 0.5 && (label.textLines.length > 1 || (label.dynamicMinWidth || 0) > label.width); next -= 1) {
      label.set({ fontSize: next - 1 });
      label.initDimensions();
    }
    obj = new Group([bg, label], { subTargetCheck: false });
  } else if (layer.type === "image" && layer.asset?.source && layer.asset.source !== "qr" && (layer.name !== "Contact QR Code" || layer.asset.source.startsWith("data:"))) {
    try {
      const img = await Promise.race([
        // No CORS mode: photos on S3 may not send CORS headers, and the editor never exports pixels.
        FabricImage.fromURL(assetUrl(layer.asset.source)),
        new Promise<never>((_, reject) => setTimeout(() => reject(new Error("image timeout")), 8000)),
      ]);
      const iw = img.width || 1;
      const ih = img.height || 1;
      const cover = s.object_fit !== "contain";
      const scale = cover ? Math.max(L.width / iw, L.height / ih) : Math.min(L.width / iw, L.height / ih);
      const cw = cover ? L.width / scale : iw;
      const ch = cover ? L.height / scale : ih;
      img.set({ cropX: (iw - cw) / 2, cropY: (ih - ch) / 2, width: cw, height: ch, scaleX: scale, scaleY: scale });
      if (L.border_radius) {
        const r = L.border_radius / scale;
        img.clipPath = new Rect({ width: cw, height: ch, rx: r, ry: r, originX: "center", originY: "center" });
      }
      obj = img;
    } catch {
      obj = placeholder(L.width, L.height, layer.name);
    }
  } else if (layer.type === "image") {
    obj = placeholder(L.width, L.height, layer.name === "Contact QR Code" ? "QR" : layer.name);
  } else {
    const blurred = Boolean(s.blur) && !/gradient|url\(/.test(s.background_color || "");
    obj = new Rect({
      width: L.width,
      height: L.height,
      rx: L.border_radius || 0,
      ry: L.border_radius || 0,
      fill: blurred ? glowFill(s.background_color) : fabricFill(s.background_color, L.width, L.height),
      stroke: s.border_color,
      strokeWidth: s.border_color ? s.border_width || 2 : 0,
      strokeUniform: true,
    });
    if (typeof s.opacity === "number") obj.set({ opacity: s.opacity });
  }
  obj.set(placed(layer));
  if (s._empty) obj.set({ opacity: 0.35 });
  const tagged = obj as Tagged;
  if (obj instanceof Textbox) {
    tagged.textShift = textShiftOf(s);
    obj.set({ originY: "top", top: L.y + tagged.textShift });
  }
  // Like the live card's FitText: shrink text (up to half) instead of letting it wrap past its box.
  if (obj instanceof Textbox && s.font_size && !s._empty) {
    let size = s.font_size;
    const overflows = () => obj.height > L.height * 1.08 || (obj.dynamicMinWidth || 0) > L.width + 1;
    while (overflows() && size > s.font_size * 0.5) {
      size -= 1;
      obj.set({ fontSize: size });
      obj.initDimensions();
    }
    if (size !== s.font_size) tagged.autoFit = { from: s.font_size, to: size };
  }
  tagged.layerId = layer.id;
  tagged.box = { width: L.width, height: L.height, scaleX: obj.scaleX || 1, scaleY: obj.scaleY || 1 };
  return tagged;
}

function placeholder(width: number, height: number, label: string) {
  const rect = new Rect({ width, height, fill: "#e5e7eb", stroke: "#9ca3af", strokeDashArray: [8, 6], strokeWidth: 2, originX: "center", originY: "center" });
  const text = new Textbox(label, { width, fontSize: Math.max(14, Math.min(40, width / 6)), fill: "#6b7280", textAlign: "center", fontFamily: FONTS.Geist, originX: "center", originY: "center" });
  return new Group([rect, text]);
}

/** Writes the canvas back into layers; styling the editor didn't touch is kept as authored. */
export function toDoc(canvas: Canvas, base: CardDoc, layers: Map<string, Layer>): CardDoc {
  const out: Layer[] = [];
  canvas.getObjects().forEach((obj, i) => {
    const id = (obj as Tagged).layerId;
    const layer = id && layers.get(id);
    if (!layer) return;
    const next: Layer = { ...layer, layout: { ...layer.layout, ...layoutOf(obj as Tagged, layer), z_index: i + 1 }, styling: { ...layer.styling } };
    if (!next.layout.rotation_deg) delete next.layout.rotation_deg;
    delete next.styling._empty;
    // The QR image is only for editing; live cards always draw the member's current QR.
    if (layer.name === "Contact QR Code" && next.asset) next.asset = { ...next.asset, source: "qr" };
    if (obj instanceof Textbox && layer.type === "text") {
      next.styling.content = obj.text;
      const fit = (obj as Tagged).autoFit;
      next.styling.font_size = fit && obj.fontSize === fit.to ? fit.from : Math.round(obj.fontSize);
    }
    out.push(next);
  });
  const surface = out.find((l) => l.name === "Card Surface");
  const height = surface ? surface.layout.y + surface.layout.height + 40 : base.canvas.dimensions.height;
  return { ...base, canvas: { ...base.canvas, dimensions: { ...base.canvas.dimensions, height } }, layers: out };
}

export default function CardDesignEditor({
  initialDoc,
  onSave,
  onCancel,
  saving,
}: {
  initialDoc: CardDoc;
  onSave: (doc: CardDoc) => void;
  onCancel?: () => void;
  saving?: boolean;
}) {
  const hostRef = useRef<HTMLCanvasElement>(null);
  const canvasRef = useRef<Canvas | null>(null);
  const layersRef = useRef(new Map<string, Layer>());
  const docRef = useRef<CardDoc>(initialDoc);
  const history = useRef<{ past: CardDoc[]; future: CardDoc[] }>({ past: [], future: [] });
  const [zoom, setZoom] = useState(0.45);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [, bump] = useState(0);
  const refresh = () => bump((n) => n + 1);

  const { width, height } = docRef.current.canvas.dimensions;

  const load = useCallback(async (doc: CardDoc) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    docRef.current = doc;
    layersRef.current = new Map(doc.layers.map((l) => [l.id, l]));
    canvas.clear();
    // Measure text with the card's real fonts, not a fallback.
    await document.fonts?.ready;
    // Only the card shows; the margin around it stays transparent over the editor background.
    canvas.backgroundColor = "";
    const ordered = [...doc.layers].sort((a, b) => a.layout.z_index - b.layout.z_index);
    const objects = await Promise.all(ordered.map(toFabric));
    objects.forEach((o) => canvas.add(o));
    const surface = objects.find((o) => layersRef.current.get(o.layerId || "")?.name === "Card Surface");
    if (surface) surface.set({ selectable: false, evented: false });
    // Show only what the live card shows: everything is clipped to the card surface.
    const card = doc.layers.find((l) => l.name === "Card Surface")?.layout;
    canvas.clipPath = card
      ? new Rect({ left: card.x, top: card.y, width: card.width, height: card.height, rx: card.border_radius || 0, ry: card.border_radius || 0, absolutePositioned: true })
      : undefined;
    canvas.requestRenderAll();
    refresh();
  }, []);

  /** Zoom so the whole card fits the visible area. */
  const fit = useCallback(() => {
    const area = scrollRef.current;
    const dims = docRef.current.canvas.dimensions;
    if (!area) return;
    const next = Math.min((area.clientHeight - 64) / dims.height, (area.clientWidth - 64) / dims.width, 1);
    setZoom(Math.max(0.15, +next.toFixed(2)));
  }, []);
  useEffect(() => {
    const t = setTimeout(fit, 50);
    return () => clearTimeout(t);
  }, [fit]);

  // Plain scroll moves around the card; pinch or ⌘/Ctrl + scroll zooms.
  useEffect(() => {
    const area = scrollRef.current;
    if (!area) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom((z) => Math.min(1.5, Math.max(0.15, +(z - e.deltaY * 0.002).toFixed(3))));
    };
    area.addEventListener("wheel", onWheel, { passive: false });
    return () => area.removeEventListener("wheel", onWheel);
  }, []);

  const snapshot = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return docRef.current;
    const doc = toDoc(canvas, docRef.current, layersRef.current);
    docRef.current = doc;
    layersRef.current = new Map(doc.layers.map((l) => [l.id, l]));
    return doc;
  }, []);

  const commit = useCallback(() => {
    history.current.past.push(docRef.current);
    history.current.future = [];
    snapshot();
    refresh();
  }, [snapshot]);

  useEffect(() => {
    if (!hostRef.current) return;
    const canvas = new Canvas(hostRef.current, { preserveObjectStacking: true, selectionColor: "rgba(249,115,22,0.08)", selectionBorderColor: "#f97316" });
    canvasRef.current = canvas;
    const select = () => setSelectedId(((canvas.getActiveObject() as Tagged) || {}).layerId || null);
    canvas.on("selection:created", select);
    canvas.on("selection:updated", select);
    canvas.on("selection:cleared", () => setSelectedId(null));
    canvas.on("object:modified", (e) => {
      const obj = e.target;
      // Resizing text or boxes changes their size, not their scale, so text keeps its font size.
      if (obj instanceof Textbox) {
        obj.set({ width: obj.width * obj.scaleX, fontSize: obj.fontSize * obj.scaleY, scaleX: 1, scaleY: 1 });
      } else if (obj instanceof Rect) {
        obj.set({ width: obj.width * obj.scaleX, height: obj.height * obj.scaleY, scaleX: 1, scaleY: 1 });
        (obj as Tagged).box = { width: obj.width, height: obj.height, scaleX: 1, scaleY: 1 };
      }
      commit();
    });
    canvas.on("text:editing:exited", () => commit());
    void load(initialDoc);
    return () => {
      void canvas.dispose();
      canvasRef.current = null;
    };
  }, [commit, initialDoc, load]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    canvas.setDimensions({ width: width * zoom, height: height * zoom });
    canvas.setZoom(zoom);
    canvas.requestRenderAll();
  }, [zoom, width, height]);

  const selected = selectedId ? layersRef.current.get(selectedId) : undefined;
  const activeObject = () => canvasRef.current?.getActiveObject() as Tagged | undefined;

  const restore = (doc: CardDoc) => {
    setSelectedId(null);
    void load(doc);
  };
  const undo = () => {
    const prev = history.current.past.pop();
    if (!prev) return;
    history.current.future.push(docRef.current);
    restore(prev);
  };
  const redo = () => {
    const next = history.current.future.pop();
    if (!next) return;
    history.current.past.push(docRef.current);
    restore(next);
  };

  /** Applies a styling/layout change to the selected layer and redraws it. */
  const updateSelected = async (patch: (layer: Layer) => Layer) => {
    const canvas = canvasRef.current;
    const obj = activeObject();
    if (!canvas || !obj?.layerId) return;
    history.current.past.push(snapshot());
    history.current.future = [];
    const layer = layersRef.current.get(obj.layerId)!;
    const next = patch(layer);
    layersRef.current.set(next.id, next);
    const index = canvas.getObjects().indexOf(obj);
    const replacement = await toFabric(next);
    canvas.remove(obj);
    canvas.insertAt(index, replacement);
    canvas.setActiveObject(replacement);
    canvas.requestRenderAll();
    snapshot();
    refresh();
  };

  const add = async (layer: Layer) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    history.current.past.push(snapshot());
    history.current.future = [];
    layersRef.current.set(layer.id, layer);
    const obj = await toFabric(layer);
    canvas.add(obj);
    canvas.setActiveObject(obj);
    canvas.requestRenderAll();
    snapshot();
    setSelectedId(layer.id);
  };

  const center = { x: width / 2, y: height / 3 };
  const addText = () =>
    add({
      id: uid(),
      type: "text",
      name: "Text",
      layout: { x: center.x - 300, y: center.y, width: 600, height: 80, z_index: 999 },
      styling: { content: "New text", font_family: "Geist", font_size: 48, font_weight: 500, text_align: "left", color: docRef.current.brand_theme?.palette?.text_primary || "#111111", line_height: 1.2 },
    });
  const addBox = () =>
    add({
      id: uid(),
      type: "container",
      name: "Panel",
      layout: { x: center.x - 200, y: center.y, width: 400, height: 240, z_index: 999, border_radius: 24 },
      styling: { background_color: docRef.current.brand_theme?.palette?.primary_accent || "#f97316" },
    });
  const fileRef = useRef<HTMLInputElement>(null);
  const addImage = (file?: File) => {
    if (!file) return;
    if (file.size > MAX_UPLOAD) {
      window.alert("Images must be under 400 KB.");
      return;
    }
    const reader = new FileReader();
    reader.onload = () =>
      add({
        id: uid(),
        type: "image",
        name: "Image",
        layout: { x: center.x - 200, y: center.y, width: 400, height: 300, z_index: 999 },
        styling: { object_fit: "cover" },
        asset: { source: String(reader.result), alt_text: file.name },
      });
    reader.readAsDataURL(file);
  };

  const remove = () => {
    const canvas = canvasRef.current;
    const obj = activeObject();
    if (!canvas || !obj) return;
    history.current.past.push(snapshot());
    history.current.future = [];
    canvas.remove(obj);
    canvas.discardActiveObject();
    snapshot();
    setSelectedId(null);
  };

  const restack = (dir: 1 | -1) => {
    const canvas = canvasRef.current;
    const obj = activeObject();
    if (!canvas || !obj) return;
    history.current.past.push(snapshot());
    if (dir > 0) canvas.bringObjectForward(obj);
    else canvas.sendObjectBackwards(obj);
    canvas.requestRenderAll();
    snapshot();
    refresh();
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const typing = (e.target as HTMLElement)?.closest("input, textarea, select");
      const editingText = (canvasRef.current?.getActiveObject() as Textbox | undefined)?.isEditing;
      if (typing || editingText) return;
      if ((e.key === "Delete" || e.key === "Backspace") && canvasRef.current?.getActiveObject()) {
        e.preventDefault();
        remove();
      } else if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "z") {
        e.preventDefault();
        if (e.shiftKey) redo();
        else undo();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  const layerList = useMemo(
    () => [...(docRef.current.layers || [])].sort((a, b) => b.layout.z_index - a.layout.z_index),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [docRef.current],
  );

  const selectLayer = (id: string) => {
    const canvas = canvasRef.current;
    const obj = canvas?.getObjects().find((o) => (o as Tagged).layerId === id);
    if (!canvas || !obj || !obj.selectable) return;
    canvas.setActiveObject(obj);
    canvas.requestRenderAll();
    setSelectedId(id);
  };

  const s = selected?.styling || {};
  const colorKey = selected?.type === "text" ? "color" : "background_color";
  const plainColor = (v?: string) => (v && /^#[0-9a-f]{6}$/i.test(v) ? v : "#000000");

  const field = "mt-1.5 h-9 w-full rounded-lg border border-input bg-background px-2.5 text-sm";
  const label = "text-xs font-medium text-muted-foreground";
  const section = "space-y-3 border-b border-border px-4 py-4 last:border-b-0";

  return (
    <div data-designer className="flex min-h-0 w-full flex-1 bg-muted/30">
      {/* Layers */}
      <aside className="flex w-60 shrink-0 flex-col border-r border-border bg-background">
        <div className="flex h-12 items-center justify-between border-b border-border px-4">
          <span className="text-sm font-semibold">Layers</span>
          <span className="text-xs text-muted-foreground">{layerList.length}</span>
        </div>
        <ul className="min-h-0 flex-1 space-y-0.5 overflow-y-auto p-2 text-[13px]">
          {layerList.map((l) => (
            <li key={l.id}>
              <button
                type="button"
                onClick={() => selectLayer(l.id)}
                className={cn(
                  "flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-left text-foreground/80 transition-colors hover:bg-muted cursor-pointer",
                  l.id === selectedId && "bg-orange-50 font-medium text-orange-700 hover:bg-orange-50 dark:bg-orange-950/40",
                )}
              >
                {l.type === "text" ? <Type className="h-3.5 w-3.5 shrink-0 opacity-60" /> : l.type === "image" ? <ImagePlus className="h-3.5 w-3.5 shrink-0 opacity-60" /> : <Square className="h-3.5 w-3.5 shrink-0 opacity-60" />}
                <span className="truncate">{l.type === "text" && l.name === "Text" ? String(l.styling.content).slice(0, 28) : l.name}</span>
              </button>
            </li>
          ))}
        </ul>
      </aside>

      {/* Canvas */}
      <div className="flex min-w-0 flex-1 flex-col">
        <div className="flex h-12 shrink-0 items-center gap-1 border-b border-border bg-background px-3">
          <Button size="sm" variant="ghost" onClick={addText} className="gap-1.5"><Type className="h-4 w-4" />Text</Button>
          <Button size="sm" variant="ghost" onClick={addBox} className="gap-1.5"><Square className="h-4 w-4" />Box</Button>
          <Button size="sm" variant="ghost" onClick={() => fileRef.current?.click()} className="gap-1.5"><ImagePlus className="h-4 w-4" />Image</Button>
          <input ref={fileRef} type="file" accept="image/*" className="hidden" onChange={(e) => { addImage(e.target.files?.[0]); e.target.value = ""; }} />
          <div className="mx-1.5 h-5 w-px bg-border" />
          <Button size="icon" variant="ghost" className="h-8 w-8" onClick={undo} aria-label="Undo" disabled={!history.current.past.length}><Undo2 className="h-4 w-4" /></Button>
          <Button size="icon" variant="ghost" className="h-8 w-8" onClick={redo} aria-label="Redo" disabled={!history.current.future.length}><Redo2 className="h-4 w-4" /></Button>
          <div className="ml-auto flex items-center gap-2">
            {onCancel ? <Button size="sm" variant="ghost" onClick={onCancel}>Cancel</Button> : null}
            <Button size="sm" onClick={() => onSave(snapshot())} disabled={saving}>{saving ? "Saving…" : "Save design"}</Button>
          </div>
        </div>
        <div className="relative min-h-0 flex-1">
          <div
            ref={scrollRef}
            className="absolute inset-0 overflow-auto bg-[radial-gradient(#d4d4d8_1px,transparent_1px)] [background-size:16px_16px]"
          >
            <div className="flex min-h-full min-w-full items-start justify-center p-8">
              <div className="w-fit drop-shadow-xl">
                <canvas ref={hostRef} />
              </div>
            </div>
          </div>
          <div className="absolute bottom-4 left-1/2 flex -translate-x-1/2 items-center gap-1 rounded-full border border-border bg-background px-1.5 py-1 shadow-sm">
            <Button size="icon" variant="ghost" className="h-7 w-7 rounded-full" onClick={() => setZoom((z) => Math.max(0.15, +(z - 0.05).toFixed(2)))} aria-label="Zoom out"><Minus className="h-3.5 w-3.5" /></Button>
            <span className="w-11 text-center text-xs tabular-nums">{Math.round(zoom * 100)}%</span>
            <Button size="icon" variant="ghost" className="h-7 w-7 rounded-full" onClick={() => setZoom((z) => Math.min(1.5, +(z + 0.05).toFixed(2)))} aria-label="Zoom in"><Plus className="h-3.5 w-3.5" /></Button>
            <div className="mx-0.5 h-4 w-px bg-border" />
            <Button size="sm" variant="ghost" className="h-7 rounded-full px-2.5 text-xs" onClick={fit}>Fit</Button>
          </div>
        </div>
      </div>

      {/* Properties */}
      <aside className="flex w-72 shrink-0 flex-col border-l border-border bg-background">
        <div className="flex h-12 items-center border-b border-border px-4">
          <span className="truncate text-sm font-semibold">{selected ? (selected.type === "text" && selected.name === "Text" ? "Text" : selected.name) : "Properties"}</span>
        </div>
        {!selected ? (
          <div className="p-4 text-sm leading-relaxed text-muted-foreground">
            Click anything on the card to edit it.
            <ul className="mt-3 list-disc space-y-1 pl-4 text-xs">
              <li>Drag to move, use the handles to resize or rotate</li>
              <li>Double-click text to type</li>
              <li>Scroll to move around, pinch or ⌘ + scroll to zoom</li>
            </ul>
          </div>
        ) : (
          <div className="min-h-0 flex-1 overflow-y-auto text-sm">
            <div className={section}>
              <label className="block">
                <span className={label}>Fills with</span>
                <select
                  className={field}
                  value={BINDINGS.includes(selected.name) ? selected.name : ""}
                  onChange={(e) => updateSelected((l) => ({ ...l, name: e.target.value || "Text" }))}
                >
                  {!BINDINGS.includes(selected.name) ? <option value="">{selected.name} (fixed)</option> : null}
                  {BINDINGS.map((b) => (
                    <option key={b} value={b}>{b === "Text" ? "Nothing (fixed text)" : b}</option>
                  ))}
                </select>
              </label>
              {selected.type === "text" ? (
                <label className="block">
                  <span className={label}>Text</span>
                  <textarea
                    className="mt-1.5 w-full rounded-lg border border-input bg-background p-2.5 text-sm"
                    rows={3}
                    value={String(s.content ?? "")}
                    onChange={(e) => updateSelected((l) => ({ ...l, styling: { ...l.styling, content: e.target.value } }))}
                  />
                </label>
              ) : null}
              {selected.type === "button_group" ? (
                <label className="block">
                  <span className={label}>Button label</span>
                  <Input className="mt-1.5 h-9" value={String(s.label ?? "")} onChange={(e) => updateSelected((l) => ({ ...l, styling: { ...l.styling, label: e.target.value } }))} />
                </label>
              ) : null}
            </div>

            {selected.type === "text" ? (
              <div className={section}>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Typography</p>
                <div className="grid grid-cols-2 gap-3">
                  <label className="col-span-2 block">
                    <span className={label}>Font</span>
                    <select className={field} value={s.font_family || "Geist"} onChange={(e) => updateSelected((l) => ({ ...l, styling: { ...l.styling, font_family: e.target.value } }))}>
                      {Object.keys(FONTS).map((f) => <option key={f}>{f}</option>)}
                    </select>
                  </label>
                  <label className="block">
                    <span className={label}>Size</span>
                    <Input type="number" className="mt-1.5 h-9" value={s.font_size || 32} onChange={(e) => updateSelected((l) => ({ ...l, styling: { ...l.styling, font_size: Math.max(6, Number(e.target.value) || 6) } }))} />
                  </label>
                  <label className="block">
                    <span className={label}>Weight</span>
                    <select className={field} value={s.font_weight || 400} onChange={(e) => updateSelected((l) => ({ ...l, styling: { ...l.styling, font_weight: Number(e.target.value) } }))}>
                      {[300, 400, 500, 600, 700, 800].map((w) => <option key={w} value={w}>{w}</option>)}
                    </select>
                  </label>
                  <label className="col-span-2 block">
                    <span className={label}>Align</span>
                    <div className="mt-1.5 grid grid-cols-3 gap-1 rounded-lg bg-muted p-1">
                      {["left", "center", "right"].map((a) => (
                        <button
                          key={a}
                          type="button"
                          onClick={() => updateSelected((l) => ({ ...l, styling: { ...l.styling, text_align: a } }))}
                          className={cn("h-7 rounded-md text-xs capitalize cursor-pointer", (s.text_align || "left") === a ? "bg-background font-medium shadow-sm" : "text-muted-foreground")}
                        >
                          {a}
                        </button>
                      ))}
                    </div>
                  </label>
                </div>
              </div>
            ) : null}

            {selected.type !== "image" ? (
              <div className={section}>
                <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Color</p>
                <label className="flex items-center justify-between gap-2">
                  <span className={label}>{selected.type === "text" ? "Text" : "Fill"}</span>
                  <input type="color" className="h-8 w-12 cursor-pointer rounded-md border border-input" value={plainColor(s[colorKey])} onChange={(e) => updateSelected((l) => ({ ...l, styling: { ...l.styling, [colorKey]: e.target.value.toUpperCase() } }))} />
                </label>
                {selected.type === "button_group" ? (
                  <label className="flex items-center justify-between gap-2">
                    <span className={label}>Label</span>
                    <input type="color" className="h-8 w-12 cursor-pointer rounded-md border border-input" value={plainColor(s.text_color)} onChange={(e) => updateSelected((l) => ({ ...l, styling: { ...l.styling, text_color: e.target.value.toUpperCase() } }))} />
                  </label>
                ) : null}
              </div>
            ) : null}

            <div className={section}>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Position &amp; size</p>
              <div className="grid grid-cols-2 gap-3">
                {(["x", "y", "width", "height"] as const).map((k) => (
                  <label key={k} className="block">
                    <span className={cn(label, "capitalize")}>{k === "x" || k === "y" ? k.toUpperCase() : k}</span>
                    <Input type="number" className="mt-1.5 h-9" value={selected.layout[k]} onChange={(e) => updateSelected((l) => ({ ...l, layout: { ...l.layout, [k]: Number(e.target.value) || 0 } }))} />
                  </label>
                ))}
                {selected.type !== "text" ? (
                  <label className="block">
                    <span className={label}>Corner radius</span>
                    <Input type="number" className="mt-1.5 h-9" value={selected.layout.border_radius || 0} onChange={(e) => updateSelected((l) => ({ ...l, layout: { ...l.layout, border_radius: Math.max(0, Number(e.target.value) || 0) } }))} />
                  </label>
                ) : null}
              </div>
            </div>

            <div className={section}>
              <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">Arrange</p>
              <div className="flex gap-2">
                <Button size="sm" variant="outline" onClick={() => restack(1)} className="flex-1 gap-1"><ArrowUp className="h-4 w-4" />Forward</Button>
                <Button size="sm" variant="outline" onClick={() => restack(-1)} className="flex-1 gap-1"><ArrowDown className="h-4 w-4" />Back</Button>
              </div>
              <Button size="sm" variant="outline" onClick={remove} className="w-full gap-1.5 text-red-600 hover:text-red-700"><Trash2 className="h-4 w-4" />Delete layer</Button>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
