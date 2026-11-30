/**
 * Shared loader / spinner components.
 *
 * Usage:
 *   <PageLoader />            — full viewport centred (page-level data fetch)
 *   <SectionLoader />         — centred inside any flex/grid container (card, panel, table)
 *   <InlineLoader />          — small icon-sized spinner (next to text, inside rows)
 *   <ButtonLoader />          — 16 px spinner for inside buttons
 *
 * Colour follows the workspace accent (--primary). Pass `color` to override.
 */

import { cn } from "@/lib/utils";

interface SpinnerProps {
  /** Extra Tailwind classes forwarded to the outer element. */
  className?: string;
  /** Override the spinner colour (defaults to workspace accent via --primary). */
  color?: string;
}

/** Raw SVG spinner — the single source of truth for the animation. */
function Spinner({
  size = 40,
  color,
  className,
}: SpinnerProps & { size?: number }) {
  return (
    <svg
      xmlns="http://www.w3.org/2000/svg"
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke={color ?? "hsl(var(--primary))"}
      strokeWidth={2.5}
      strokeLinecap="round"
      strokeLinejoin="round"
      className={cn("animate-spin", className)}
      aria-hidden="true"
    >
      <path d="M21 12a9 9 0 1 1-6.219-8.56" />
    </svg>
  );
}

/**
 * Full-viewport centred loader.
 * Use for top-level page data fetches.
 */
export function PageLoader({ className, color }: SpinnerProps) {
  return (
    <div
      className={cn(
        "flex min-h-[60vh] w-full flex-col items-center justify-center gap-3",
        className,
      )}
      role="status"
      aria-label="Loading"
    >
      <Spinner size={48} color={color} />
    </div>
  );
}

/**
 * Section-level centred loader.
 * Use inside cards, panels, table bodies, drawers, etc.
 */
export function SectionLoader({ className, color }: SpinnerProps) {
  return (
    <div
      className={cn(
        "flex w-full flex-col items-center justify-center py-16",
        className,
      )}
      role="status"
      aria-label="Loading"
    >
      <Spinner size={40} color={color} />
    </div>
  );
}

/**
 * Small inline spinner (20 px).
 * Use beside text labels, inside table rows, notification panels, etc.
 */
export function InlineLoader({ className, color }: SpinnerProps) {
  return (
    <span role="status" aria-label="Loading" className={cn("inline-flex", className)}>
      <Spinner size={20} color={color} />
    </span>
  );
}

/**
 * Button-sized spinner (16 px).
 * Drop-in replacement for `<Loader2 className="h-4 w-4 animate-spin" />` inside buttons.
 */
export function ButtonLoader({ className, color }: SpinnerProps) {
  return (
    <span role="status" aria-label="Loading" className={cn("inline-flex", className)}>
      <Spinner size={16} color={color} />
    </span>
  );
}
