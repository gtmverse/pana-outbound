// @ts-nocheck
"use client";

import { useDraggable, useDroppable } from "@dnd-kit/core";
import { useSortable } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  GripVertical,
  LayoutGrid,
  ImageIcon,
  List,
  Quote,
  Code,
  Link2,
  Layers,
  CalendarDays,
  UserCircle2,
  MapPin,
  Mail,
  Navigation,
  Sparkles,
  Users,
  MessageSquareQuote,
  BadgeCheck,
  Presentation,
  Gift,
  BookOpen,
  BarChart3,
  HelpCircle,
  Megaphone,
  CalendarClock,
  Store,
} from "lucide-react";

import { cn } from "@/lib/utils";
import { SectionPreviewBlock } from "./landing-editor-section-preview";
import type { LiveLandingPayload } from "./landing-live-helpers";
import {
  sectionLabel,
  sectionDomId,
  type LandingSection,
  type PreviewLayout,
} from "./landing-section-registry";

export const PALETTE_PREFIX = "palette:";
export const DROP_EMPTY = "drop-empty";
export const DROP_TOP = "drop-top";
export const DROP_END = "drop-end";

export function paletteDraggableId(type: string): string {
  return `${PALETTE_PREFIX}${type}`;
}

export function isPaletteDragId(id: string | number | undefined | null): boolean {
  return typeof id === "string" && id.startsWith(PALETTE_PREFIX);
}

export function paletteTypeFromId(id: string): string {
  return id.slice(PALETTE_PREFIX.length);
}

const PALETTE_ICON: Record<string, typeof LayoutGrid> = {
  hero: ImageIcon,
  cta_banner: Megaphone,
  trusted_by: BadgeCheck,
  testimonials: MessageSquareQuote,
  why_meet_us: Sparkles,
  team: Users,
  speakers: Presentation,
  schedule: CalendarClock,
  booth: Store,
  giveaways: Gift,
  resources: BookOpen,
  book_demo: CalendarDays,
  meeting_booking: CalendarDays,
  contact: Mail,
  metrics_footer: BarChart3,
  faq: HelpCircle,
  details: CalendarDays,
  stats: Layers,
  about: Quote,
  registration: Link2,
  attendees: UserCircle2,
  share: Link2,
  text: Quote,
  media_text: ImageIcon,
  media_text_list: ImageIcon,
  list: List,
  embed: Code,
  site_navigation: Navigation,
  venue: MapPin,
  default: LayoutGrid,
};

export function PaletteDraggableBlock({ type }: { type: string }) {
  const id = paletteDraggableId(type);
  const { attributes, listeners, setNodeRef, isDragging } = useDraggable({
    id,
    data: { source: "palette", sectionType: type },
  });
  const Icon = PALETTE_ICON[type] ?? PALETTE_ICON.default;

  return (
    <div
      ref={setNodeRef}
      {...listeners}
      {...attributes}
      className={cn(
        "group flex cursor-grab items-center gap-2.5 rounded-xl border border-zinc-200/80 bg-white px-2.5 py-2 transition-all active:cursor-grabbing",
        "hover:border-zinc-300 hover:bg-zinc-50/80 hover:shadow-sm",
        isDragging && "opacity-40",
      )}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-orange-100 bg-orange-50 text-orange-600">
        <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
      </span>
      <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-zinc-800">
        {sectionLabel(type)}
      </p>
      <GripVertical className="h-4 w-4 shrink-0 text-zinc-300 opacity-0 transition-opacity group-hover:opacity-100" />
    </div>
  );
}

export function CanvasDropEmpty() {
  const { setNodeRef, isOver } = useDroppable({ id: DROP_EMPTY });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "flex min-h-full flex-1 flex-col items-center justify-center px-8 py-16 text-center transition-colors",
        isOver ? "bg-violet-50/70" : "bg-white",
      )}
    >
      <div
        className={cn(
          "flex h-11 w-11 items-center justify-center rounded-xl transition-colors",
          isOver ? "bg-violet-100 text-violet-600" : "bg-zinc-100 text-zinc-400",
        )}
      >
        <LayoutGrid className="h-5 w-5" />
      </div>
      <p className="mt-4 text-sm font-medium tracking-tight text-zinc-800">
        {isOver ? "Drop to add this block" : "Add a block to get started"}
      </p>
      <p className="mt-1.5 max-w-[240px] text-[13px] leading-relaxed text-zinc-400">
        Drag a block from the library onto this page.
      </p>
    </div>
  );
}

export function CanvasDropTopStrip() {
  const { setNodeRef, isOver } = useDroppable({ id: DROP_TOP });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "relative z-40 w-full transition-all",
        // Idle: no layout height — a 6px white strip looked like a page top border on dark nav.
        isOver ? "min-h-[36px] border-b border-violet-300 bg-violet-50" : "h-0",
      )}
    >
      {!isOver ? (
        <div className="absolute inset-x-0 top-0 h-3" aria-hidden />
      ) : null}
    </div>
  );
}

export function CanvasDropEndStrip() {
  const { setNodeRef, isOver } = useDroppable({ id: DROP_END });
  return (
    <div
      ref={setNodeRef}
      className={cn(
        "mt-3 flex min-h-[44px] items-center justify-center rounded-lg border border-dashed text-[11px] font-semibold uppercase tracking-[0.14em]",
        isOver ? "border-violet-400 bg-violet-50 text-violet-800" : "border-zinc-200 text-zinc-400",
      )}
    >
      Add to end of page
    </div>
  );
}

export function SortableLandingSectionCard({
  section,
  accentHex,
  selected,
  onSelect,
  previewLayout,
  scrollToAnchor,
  /** Only in edit mode — canvas blocks are always flush (no card chrome). */
  showDragHandle = false,
  live = null,
  pullUnderNav = false,
}: {
  section: LandingSection;
  accentHex: string;
  selected: boolean;
  onSelect: () => void;
  previewLayout: PreviewLayout;
  scrollToAnchor?: (anchorId: string) => void;
  showDragHandle?: boolean;
  live?: LiveLandingPayload | null;
  pullUnderNav?: boolean;
}) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: section.id,
    data: { source: "section" },
  });
  const style = {
    transform: isDragging ? CSS.Transform.toString(transform) : undefined,
    transition: isDragging ? transition : undefined,
    zIndex: isDragging ? 50 : undefined,
  };

  const hidden = section.props?.hidden === true;

  return (
    <div
      ref={setNodeRef}
      id={sectionDomId(section.anchor_id, section.id)}
      style={style}
      className={cn(isDragging ? "opacity-70" : "", hidden && !isDragging && "opacity-60")}
    >
      <div
        tabIndex={0}
        role="group"
        onClick={(e) => {
          if (/** @type {HTMLElement} */ (e.target).closest("[data-lp-drag]")) return;
          onSelect();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === " ") {
            e.preventDefault();
            onSelect();
          }
        }}
        className={cn(
          // No ring/border chrome — on dark sections it reads as a white page border.
          "group/card relative isolate overflow-visible rounded-none border-0 bg-transparent shadow-none outline-none ring-0 focus:outline-none focus-visible:outline-none",
        )}
      >
        {hidden ? (
          <div
            className="pointer-events-none absolute left-1/2 top-3 z-20 -translate-x-1/2"
            aria-hidden
          >
            <span className="rounded-full bg-zinc-900/85 px-2.5 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-white shadow-sm">
              Hidden on live page
            </span>
          </div>
        ) : null}
        {showDragHandle ? (
          <button
            type="button"
            data-lp-drag
            title="Drag to reorder"
            className={cn(
              "absolute left-2 top-2 z-30 flex h-9 w-9 cursor-grab items-center justify-center rounded-md border border-zinc-300/90 bg-white text-zinc-600 shadow-sm backdrop-blur active:cursor-grabbing",
              "pointer-events-none opacity-0 transition-opacity hover:bg-zinc-50",
              "group-hover/card:pointer-events-auto group-hover/card:opacity-100",
              "focus:pointer-events-auto focus:opacity-100",
              selected && "pointer-events-auto opacity-100",
              isDragging && "pointer-events-auto opacity-100",
            )}
            {...listeners}
            {...attributes}
          >
            <GripVertical className="h-4 w-4" />
          </button>
        ) : null}
        <SectionPreviewBlock
          section={section}
          accentHex={accentHex}
          previewLayout={previewLayout}
          scrollToAnchor={scrollToAnchor}
          live={live}
          pullUnderNav={pullUnderNav}
        />
      </div>
    </div>
  );
}
