import React from "react";
import { cn } from "@/lib/utils";
import { PlayCircle, PauseCircle, CheckCircle2, AlertCircle, Edit3, Loader2, Archive } from "lucide-react";

export type WhatsAppStatusBadgeProps = {
  status: string;
  className?: string;
  size?: "sm" | "md" | "lg";
  showIcon?: boolean;
};

export function WhatsAppStatusBadge({
  status,
  className,
  size = "md",
  showIcon = true,
}: WhatsAppStatusBadgeProps) {
  const normalizedStatus = (status || "draft").toLowerCase();

  const config: Record<
    string,
    { color: string; icon: React.ComponentType<{ className?: string }>; label: string; animateIcon?: boolean }
  > = {
    active: {
      color: "bg-emerald-50 text-emerald-700 border-emerald-200 dark:bg-emerald-950/50 dark:text-emerald-400 dark:border-emerald-900",
      icon: PlayCircle,
      label: "Active",
    },
    running: {
      color: "bg-blue-50 text-blue-700 border-blue-200 dark:bg-blue-950/50 dark:text-blue-400 dark:border-blue-900",
      icon: Loader2,
      label: "Running",
      animateIcon: true,
    },
    paused: {
      color: "bg-amber-50 text-amber-700 border-amber-200 dark:bg-amber-950/50 dark:text-amber-400 dark:border-amber-900",
      icon: PauseCircle,
      label: "Paused",
    },
    completed: {
      color: "bg-purple-50 text-purple-700 border-purple-200 dark:bg-purple-950/50 dark:text-purple-400 dark:border-purple-900",
      icon: CheckCircle2,
      label: "Completed",
    },
    archived: {
      color: "bg-gray-100 text-gray-700 border-gray-200 dark:bg-gray-800 dark:text-gray-300 dark:border-gray-700",
      icon: Archive,
      label: "Archived",
    },
    error: {
      color: "bg-rose-50 text-rose-700 border-rose-200 dark:bg-rose-950/50 dark:text-rose-400 dark:border-rose-900",
      icon: AlertCircle,
      label: "Error",
    },
    draft: {
      color: "bg-slate-100 text-slate-700 border-slate-200 dark:bg-slate-800 dark:text-slate-300 dark:border-slate-700",
      icon: Edit3,
      label: "Draft",
    },
  };

  const style = config[normalizedStatus] || config.draft;
  const Icon = style.icon;

  const sizeStyles = {
    sm: "px-2 py-0.5 text-[10px] gap-1",
    md: "px-2.5 py-0.5 text-xs gap-1.5",
    lg: "px-3 py-1 text-sm gap-2",
  };

  const iconSizes = {
    sm: "h-3 w-3",
    md: "h-3.5 w-3.5",
    lg: "h-4 w-4",
  };

  return (
    <span
      className={cn(
        "inline-flex items-center rounded-full border font-semibold tracking-wide uppercase transition-colors",
        sizeStyles[size],
        style.color,
        className,
      )}
      title={`Status: ${style.label}`}
    >
      {showIcon && (
        <Icon
          className={cn(
            iconSizes[size],
            style.animateIcon && "animate-spin",
          )}
        />
      )}
      {style.label}
    </span>
  );
}
