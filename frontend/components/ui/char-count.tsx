import { cn } from "@/lib/utils";

/** "1,240 / 2,000" under a text box: amber near the limit, red past it. */
export function CharCount({ value, limit, className }: { value: string; limit: number; className?: string }) {
  const used = value.length;
  const over = used - limit;
  const near = over <= 0 && used >= limit * 0.9;
  return (
    <p
      aria-live="polite"
      className={cn(
        "text-[11px] tabular-nums",
        over > 0 ? "font-medium text-red-600" : near ? "text-amber-700" : "text-muted-foreground",
        className,
      )}
    >
      {over > 0 ? `${over.toLocaleString()} over the limit · ` : ""}
      {used.toLocaleString()} / {limit.toLocaleString()}
    </p>
  );
}
