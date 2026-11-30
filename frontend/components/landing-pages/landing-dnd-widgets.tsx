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
  Ticket,
  PanelBottom,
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
  tickets: Ticket,
  exhibitors: Store,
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
  site_footer: PanelBottom,
  venue: MapPin,
  default: LayoutGrid,
};

export function PaletteDraggableBlock({
  type,
  onActivate,
  onPage = false,
}: {
  type: string;
  /** Single click: jump to (or add) this block on the canvas. Drags don't fire it. */
  onActivate?: (type: string) => void;
  /** The block already exists on the page. */
  onPage?: boolean;
}) {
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
      onClick={() => onActivate?.(type)}
      title={onPage ? "Click to go to this block · drag to add another" : "Click to add · or drag onto the page"}
      className={cn(
        "group flex cursor-pointer items-center gap-3 rounded-xl border border-zinc-200/70 bg-white px-2.5 py-2 transition-all duration-150 active:cursor-grabbing",
        "hover:-translate-y-px hover:border-orange-200 hover:shadow-[0_6px_16px_-8px_rgba(234,88,12,0.25)]",
        isDragging && "opacity-40",
      )}
    >
      <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-orange-100 bg-orange-50 text-orange-600 transition-colors group-hover:border-orange-500 group-hover:bg-orange-500 group-hover:text-white">
        <Icon className="h-3.5 w-3.5" strokeWidth={1.75} />
      </span>
      <p className="min-w-0 flex-1 truncate text-[13px] font-medium text-zinc-800">
        {sectionLabel(type)}
      </p>
      {onPage ? (
        <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-orange-500 group-hover:hidden" aria-label="On this page" />
      ) : null}
      <GripVertical className="h-4 w-4 shrink-0 text-zinc-400 opacity-0 transition-opacity group-hover:opacity-100" />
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
        isOver ? "bg-orange-50/70" : "bg-white",
      )}
    >
      <div
        className={cn(
          "flex h-11 w-11 items-center justify-center rounded-xl transition-colors",
          isOver ? "bg-orange-100 text-orange-600" : "bg-zinc-100 text-zinc-400",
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
        isOver ? "min-h-[36px] border-b-2 border-orange-400 bg-orange-50" : "h-0",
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
        isOver ? "border-orange-400 bg-orange-50 text-orange-700" : "border-zinc-200 text-zinc-400",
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
  navFixed = false,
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
  /** Hero sits under a nav that floats over it: pad the top so content clears the nav. */
  navFixed?: boolean;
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
      className={cn("scroll-mt-20", isDragging ? "opacity-70" : "", hidden && !isDragging && "opacity-60")}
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
          <div
            className={cn(
              "pointer-events-none absolute inset-0 z-40 transition-shadow duration-150",
              selected
                ? "shadow-[inset_0_0_0_2px_#f97316]"
                : "group-hover/card:shadow-[inset_0_0_0_1px_rgba(249,115,22,0.55)]",
            )}
            aria-hidden
          >
            <span
              className={cn(
                "absolute right-2 top-2 rounded-md px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.12em] shadow-sm transition-opacity",
                selected
                  ? "bg-orange-500 text-white opacity-100"
                  : "bg-white/95 text-zinc-600 opacity-0 ring-1 ring-zinc-200 group-hover/card:opacity-100",
              )}
            >
              {sectionLabel(section.type)}
            </span>
          </div>
        ) : null}
        {showDragHandle ? (
          <button
            type="button"
            data-lp-drag
            title="Drag to reorder"
            className={cn(
              "absolute left-2 top-2 z-[41] flex h-8 w-8 cursor-grab items-center justify-center rounded-lg border border-zinc-200 bg-white/95 text-zinc-600 shadow-[0_4px_12px_-4px_rgba(0,0,0,0.2)] backdrop-blur active:cursor-grabbing",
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
          navFixed={navFixed}
        />
      </div>
    </div>
  );
}
