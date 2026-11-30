import React, { useMemo } from "react";
import { cn } from "@/lib/utils";

interface EventCoverPlaceholderProps {
  title?: string | null;
  eventId?: string | number | null;
  size?: "sm" | "md" | "lg";
  className?: string;
}

interface ThemeConfig {
  bg: string;
  glowColor: string;
  secondaryGlow: string;
}

const LUXURY_THEMES: ThemeConfig[] = [
  // 0: Sapphire & Indigo Aurora
  {
    bg: "bg-gradient-to-br from-indigo-100/90 via-violet-50 to-slate-100 dark:from-[#0b0e1a] dark:via-[#1a1744] dark:to-[#0f172a]",
    glowColor: "rgba(99, 102, 241, 0.35)",
    secondaryGlow: "rgba(168, 85, 247, 0.25)",
  },
  // 1: Emerald & Teal Horizon
  {
    bg: "bg-gradient-to-br from-emerald-100/90 via-teal-50 to-slate-100 dark:from-[#04140e] dark:via-[#064335] dark:to-[#032018]",
    glowColor: "rgba(16, 185, 129, 0.35)",
    secondaryGlow: "rgba(20, 184, 166, 0.25)",
  },
  // 2: Warm Obsidian Amber & Sunset
  {
    bg: "bg-gradient-to-br from-amber-100/90 via-orange-50 to-stone-100 dark:from-[#170c06] dark:via-[#3d1804] dark:to-[#191512]",
    glowColor: "rgba(245, 158, 11, 0.35)",
    secondaryGlow: "rgba(251, 146, 60, 0.25)",
  },
  // 3: Royal Plum & Velvet Rose
  {
    bg: "bg-gradient-to-br from-rose-100/90 via-pink-50 to-zinc-100 dark:from-[#160613] dark:via-[#46091a] dark:to-[#18181b]",
    glowColor: "rgba(244, 63, 94, 0.35)",
    secondaryGlow: "rgba(217, 70, 239, 0.25)",
  },
  // 4: Electric Cyan & Deep Oceanic
  {
    bg: "bg-gradient-to-br from-sky-100/90 via-cyan-50 to-slate-100 dark:from-[#051320] dark:via-[#0b3b59] dark:to-[#072438]",
    glowColor: "rgba(14, 165, 233, 0.35)",
    secondaryGlow: "rgba(6, 182, 212, 0.25)",
  },
  // 5: Titanium Carbon & Pearl
  {
    bg: "bg-gradient-to-br from-slate-200/90 via-gray-100 to-zinc-100 dark:from-[#0a0a0c] dark:via-[#222328] dark:to-[#131417]",
    glowColor: "rgba(148, 163, 184, 0.30)",
    secondaryGlow: "rgba(161, 161, 170, 0.20)",
  },
];

function getThemeIndex(str: string): number {
  if (!str) return 0;
  let hash = 0;
  for (let i = 0; i < str.length; i++) {
    hash = (hash << 5) - hash + str.charCodeAt(i);
    hash |= 0;
  }
  return Math.abs(hash) % LUXURY_THEMES.length;
}

export default function EventCoverPlaceholder({
  title,
  eventId,
  size = "lg",
  className,
}: EventCoverPlaceholderProps) {
  const cleanTitle = (title || "").trim();
  const displayTitle = cleanTitle || "Untitled Event";
  const seed = `${cleanTitle || ""}_${eventId || ""}`;

  const theme = useMemo(() => {
    const idx = getThemeIndex(seed);
    return LUXURY_THEMES[idx];
  }, [seed]);

  if (size === "sm") {
    // 40x40 table thumbnail - text alone
    return (
      <div
        className={cn(
          "relative flex h-full w-full items-center justify-center overflow-hidden select-none",
          theme.bg,
          className
        )}
      >
        <div
          className="absolute inset-0 opacity-40 dark:opacity-70"
          style={{
            background: `radial-gradient(circle at 50% 50%, ${theme.glowColor}, transparent 70%)`,
          }}
        />
        <span className="relative z-10 px-1 truncate text-xs font-bold tracking-tight text-slate-900 dark:text-white">
          {displayTitle.charAt(0).toUpperCase()}
        </span>
      </div>
    );
  }

  if (size === "md") {
    // List view thumbnail (72px high, 112px wide) - text alone
    return (
      <div
        className={cn(
          "relative flex h-full w-full items-center justify-center overflow-hidden px-3 select-none",
          theme.bg,
          className
        )}
      >
        {/* Ambient atmospheric glows */}
        <div
          className="absolute -top-6 -right-6 h-20 w-20 rounded-full blur-xl opacity-40 dark:opacity-60 transition-transform duration-500 group-hover:scale-125"
          style={{ backgroundColor: theme.glowColor }}
        />
        <div
          className="absolute -bottom-6 -left-6 h-20 w-20 rounded-full blur-xl opacity-30 dark:opacity-40 transition-transform duration-500 group-hover:scale-125"
          style={{ backgroundColor: theme.secondaryGlow }}
        />

        {/* Satin glass reflection sheen */}
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-transparent via-white/40 dark:via-white/[0.04] to-transparent" />

        {/* Text alone */}
        <span className="relative z-10 max-w-full truncate text-xs sm:text-sm font-semibold tracking-tight text-slate-900 dark:text-white transition-transform duration-300 group-hover:scale-105">
          {displayTitle}
        </span>
      </div>
    );
  }

  // Large (Grid Card View: aspect 2/1, max-h-[140px]) - text alone
  return (
    <div
      className={cn(
        "relative flex h-full w-full items-center justify-center overflow-hidden px-6 select-none",
        theme.bg,
        className
      )}
    >
      {/* Dynamic ambient celestial glow orbs */}
      <div
        className="absolute -top-10 -right-8 h-36 w-36 rounded-full blur-2xl opacity-40 dark:opacity-65 transition-all duration-700 ease-out group-hover:scale-125 group-hover:opacity-75"
        style={{ backgroundColor: theme.glowColor }}
      />
      <div
        className="absolute -bottom-10 -left-8 h-36 w-36 rounded-full blur-2xl opacity-30 dark:opacity-50 transition-all duration-700 ease-out group-hover:scale-125 group-hover:opacity-65"
        style={{ backgroundColor: theme.secondaryGlow }}
      />

      {/* Satin light refraction sheen */}
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-tr from-transparent via-white/40 dark:via-white/[0.04] to-transparent" />

      {/* Text alone - high contrast in both light and dark themes */}
      <div className="relative z-10 flex w-full items-center justify-center text-center">
        <span className="line-clamp-2 max-w-[85%] text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white transition-transform duration-300 ease-out group-hover:scale-105">
          {displayTitle}
        </span>
      </div>
    </div>
  );
}
