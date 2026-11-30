import React from "react";
import { cn } from "@/lib/utils";

type LinkedInAccountCapacityProps = {
  dailyActionsUsed?: number;
  dailyActionsLimit?: number;
  dailyActionsRemaining?: number;
  actionCapacity?: number;
  className?: string;
};

export function LinkedInAccountCapacity({
  dailyActionsUsed = 0,
  dailyActionsLimit,
  dailyActionsRemaining,
  actionCapacity,
  className,
}: LinkedInAccountCapacityProps) {
  // Determine if we have valid backend capacity fields
  const hasCapacityData = dailyActionsLimit !== undefined || actionCapacity !== undefined;

  if (!hasCapacityData) {
    return (
      <div className={cn("text-xs text-muted-foreground", className)}>
        Capacity data unavailable
      </div>
    );
  }

  // Use the specific limits or fallback to actionCapacity
  const limit = dailyActionsLimit ?? actionCapacity ?? 0;
  const used = dailyActionsUsed ?? 0;
  
  // Use remaining from backend if provided, otherwise calculate
  const remaining = dailyActionsRemaining ?? Math.max(0, limit - used);
  const percentage = limit > 0 ? Math.min(100, (used / limit) * 100) : 0;
  
  const isExhausted = remaining <= 0;
  const isWarning = percentage >= 80 && !isExhausted;

  return (
    <div className={cn("flex flex-col space-y-1.5 w-full", className)}>
      <div className="flex items-center justify-between text-xs">
        <span className={cn(
          "font-medium",
          isExhausted ? "text-destructive" : isWarning ? "text-amber-600" : "text-muted-foreground"
        )}>
          {isExhausted ? "Capacity Exhausted" : `${remaining} actions remaining today`}
        </span>
        <span className="text-muted-foreground tabular-nums">
          {used} / {limit}
        </span>
      </div>
      
      <div className="h-1.5 w-full bg-secondary overflow-hidden rounded-full">
        <div 
          className={cn(
            "h-full rounded-full transition-all duration-300",
            isExhausted ? "bg-destructive" : isWarning ? "bg-amber-500" : "bg-emerald-500"
          )}
          style={{ width: `${percentage}%` }}
        />
      </div>
    </div>
  );
}
