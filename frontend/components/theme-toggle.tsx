"use client";

import * as React from "react";
import { Moon, Sun } from "lucide-react";
import { useTheme } from "@/lib/useTheme";
import { cn } from "@/lib/utils";

interface ThemeToggleProps {
  className?: string;
  align?: "start" | "center" | "end" | string;
}

export function ThemeToggle({ className }: ThemeToggleProps) {
  const { setTheme, resolvedTheme, mounted } = useTheme();

  if (!mounted) {
    return (
      <div className={cn("h-7 w-14 rounded-full bg-muted/60 animate-pulse", className)} />
    );
  }

  const isDark = resolvedTheme === "dark";

  const handleToggle = () => {
    const next = isDark ? "light" : "dark";
    setTheme(next);
  };

  return (
    <button
      type="button"
      role="switch"
      aria-checked={isDark}
      onClick={handleToggle}
      title={isDark ? "Switch to light mode" : "Switch to dark mode"}
      className={cn(
        "group relative inline-flex h-7 w-14 shrink-0 cursor-pointer items-center rounded-full p-0.5 transition-colors duration-200 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary select-none",
        isDark
          ? "bg-slate-800 border border-slate-700 hover:bg-slate-750"
          : "bg-slate-200 border border-slate-300 hover:bg-slate-300/80",
        className,
      )}
    >
      <span className="sr-only">Toggle dark mode</span>

      {/* Sun on left, Moon on right */}
      <div className="flex w-full items-center justify-between px-1 pointer-events-none">
        <Sun
          className={cn(
            "h-3 w-3 transition-opacity duration-200",
            isDark ? "text-slate-500 opacity-40" : "text-amber-500 opacity-100",
          )}
        />
        <Moon
          className={cn(
            "h-3 w-3 transition-opacity duration-200",
            isDark ? "text-blue-400 opacity-100" : "text-slate-400 opacity-40",
          )}
        />
      </div>

      {/* Sliding Knob */}
      <span
        className={cn(
          "absolute left-0.5 flex h-6 w-6 items-center justify-center rounded-full shadow-md transition-transform duration-200 ease-out",
          isDark
            ? "translate-x-7 bg-slate-900 border border-slate-700 text-blue-400 shadow-[0_0_8px_rgba(96,165,250,0.25)]"
            : "translate-x-0 bg-white border border-amber-200/80 text-amber-500 shadow-[0_1px_3px_rgba(0,0,0,0.12)]",
        )}
      >
        {isDark ? (
          <Moon className="h-3.5 w-3.5 fill-blue-400/20" />
        ) : (
          <Sun className="h-3.5 w-3.5 fill-amber-500/20" />
        )}
      </span>
    </button>
  );
}
