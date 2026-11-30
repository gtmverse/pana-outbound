/** Composition JSON v1 — universal social card document. */

export type CanvasSize =
  | "1080x1080"
  | "1080x1920"
  | "1920x1080"
  | "1200x628";

export type PrimitiveType = "Stack" | "Layer" | "Spacer" | "Grid";

export type CompositionAsset = {
  url: string;
  source: "generated" | "event_cover" | "uploaded";
  prompt?: string;
  provider?: string;
  model?: string;
  created_at?: string;
};

export type ImageRequest = {
  id: string;
  role?: "background" | "speaker" | "accent";
  prompt: string;
  size?: string;
  style?: "vivid" | "natural";
  regenerate?: boolean;
};

export type CompositionTheme = {
  accent?: string;
  fontFamily?: string;
  palette?: {
    ink?: string;
    inkMuted?: string;
    surface?: string;
  };
};

export type CompositionCanvas = {
  size: CanvasSize;
  radius?: number;
  backgroundColor?: string;
};

export type CompositionNodeProps = Record<string, unknown>;

export type CompositionNode = {
  id: string;
  type?: PrimitiveType;
  component?: string;
  props?: CompositionNodeProps;
  children?: CompositionNode[];
};

export type Composition = {
  version: 1;
  canvas: CompositionCanvas;
  theme?: CompositionTheme;
  assets?: Record<string, CompositionAsset>;
  image_requests?: ImageRequest[];
  tree: CompositionNode;
};

export type BindContext = {
  "event.name": string;
  "event.dates": string;
  "event.date_raw": string;
  "event.location": string;
  "event.cover_image_url": string | null;
  "event.logo_url": string | null;
  "event.accent_hex": string;
  "event.organizer_name": string;
  "event.website_url": string | null;
  "event.ticket_url": string | null;
  "workspace.name": string;
};

export type SocialCardStatus =
  | "draft"
  | "generating_images"
  | "ready"
  | "error";

export const CANVAS_DIMENSIONS: Record<CanvasSize, { w: number; h: number }> = {
  "1080x1080": { w: 1080, h: 1080 },
  "1080x1920": { w: 1080, h: 1920 },
  "1920x1080": { w: 1920, h: 1080 },
  "1200x628": { w: 1200, h: 628 },
};

export function canvasDimensions(size: CanvasSize) {
  return CANVAS_DIMENSIONS[size] ?? CANVAS_DIMENSIONS["1080x1080"];
}

export function isComposition(value: unknown): value is Composition {
  if (!value || typeof value !== "object") return false;
  const c = value as Composition;
  return c.version === 1 && !!c.tree && typeof c.tree === "object";
}
