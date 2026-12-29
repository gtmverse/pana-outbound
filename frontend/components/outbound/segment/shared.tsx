/** Small building blocks shared by the segment page's panels. */
import type { ReactNode } from "react";
import { cn } from "@/lib/utils";

export const card = "rounded-2xl border border-gray-200/80 bg-white dark:border-border dark:bg-card";
export const label = "text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400";

/** A titled block inside a panel tab, e.g. "Channels" or "Who replies". */
export function Block({
  icon,
  title,
  hint,
  action,
  children,
  className,
}: {
  icon?: ReactNode;
  title: string;
  hint?: ReactNode;
  action?: ReactNode;
  children: ReactNode;
  className?: string;
}) {
  return (
    <section className={className}>
      <div className="mb-2 flex items-end justify-between gap-3">
        <div className="min-w-0">
          <h3 className="flex items-center gap-2 text-[13px] font-semibold text-gray-950 dark:text-foreground">
            {icon ? <span className="text-gray-500 [&>svg]:h-4 [&>svg]:w-4">{icon}</span> : null}
            {title}
          </h3>
          {hint ? <p className="mt-0.5 text-xs text-muted-foreground">{hint}</p> : null}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
}

/** A label, a bar scaled to the largest value, and the count. */
export function BarRow({ name, value, max }: { name: ReactNode; value: number; max: number }) {
  const w = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <div className="grid grid-cols-[minmax(0,7.5rem)_1fr_auto] items-center gap-3 py-1 text-[13px]">
      <span className="truncate text-gray-700 dark:text-foreground">{name}</span>
      <span className="h-1.5 overflow-hidden rounded-full bg-gray-100 dark:bg-muted">
        <span className="block h-full rounded-full bg-gray-400 dark:bg-gray-500" style={{ width: `${w}%` }} />
      </span>
      <span className="w-12 text-right tabular-nums text-muted-foreground">{value.toLocaleString()}</span>
    </div>
  );
}

/** Segmented control used for sub-views (Companies / People). */
export function Segmented<T extends string>({
  value,
  onChange,
  items,
}: {
  value: T;
  onChange: (v: T) => void;
  items: { key: T; label: string; icon?: ReactNode; count?: number }[];
}) {
  return (
    <div className="inline-flex rounded-xl bg-gray-100/80 p-1 dark:bg-muted">
      {items.map((it) => {
        const on = it.key === value;
        return (
          <button
            key={it.key}
            type="button"
            aria-pressed={on}
            onClick={() => onChange(it.key)}
            className={cn(
              "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[13px] font-medium transition-colors",
              on
                ? "bg-white text-gray-950 shadow-sm dark:bg-card dark:text-foreground"
                : "text-gray-500 hover:text-gray-900 dark:hover:text-foreground",
            )}
          >
            {it.icon ? <span className="[&>svg]:h-3.5 [&>svg]:w-3.5">{it.icon}</span> : null}
            {it.label}
            {it.count !== undefined ? <span className="text-xs tabular-nums text-gray-400">{it.count.toLocaleString()}</span> : null}
          </button>
        );
      })}
    </div>
  );
}

/** Country name to a flag emoji, for the common names Apollo returns. */
const COUNTRY_CODES: Record<string, string> = {
  "united states": "US", usa: "US", "united kingdom": "GB", uk: "GB", india: "IN", canada: "CA",
  australia: "AU", germany: "DE", france: "FR", netherlands: "NL", spain: "ES", italy: "IT",
  singapore: "SG", "united arab emirates": "AE", ireland: "IE", sweden: "SE", switzerland: "CH",
  brazil: "BR", mexico: "MX", japan: "JP", israel: "IL", "new zealand": "NZ", denmark: "DK",
  norway: "NO", finland: "FI", belgium: "BE", austria: "AT", poland: "PL", portugal: "PT",
  "south africa": "ZA", nigeria: "NG", kenya: "KE", indonesia: "ID", philippines: "PH",
  malaysia: "MY", vietnam: "VN", "saudi arabia": "SA", "south korea": "KR", china: "CN",
  "hong kong": "HK", argentina: "AR", colombia: "CO", chile: "CL", egypt: "EG", pakistan: "PK",
  bangladesh: "BD", "sri lanka": "LK", estonia: "EE", ukraine: "UA", romania: "RO", greece: "GR",
};

export function flag(country: string): string {
  const raw = (country || "").trim();
  const code = raw.length === 2 ? raw.toUpperCase() : COUNTRY_CODES[raw.toLowerCase()];
  if (!code) return "";
  return String.fromCodePoint(...[...code].map((c) => 0x1f1a5 + c.charCodeAt(0)));
}

export function Country({ name, short = false }: { name: string; short?: boolean }) {
  if (!name) return <span className="text-gray-300">—</span>;
  const f = flag(name);
  const code = name.length === 2 ? name.toUpperCase() : COUNTRY_CODES[name.toLowerCase()];
  return (
    <span className="inline-flex items-center gap-1.5 whitespace-nowrap" title={name}>
      {f ? <span aria-hidden>{f}</span> : null}
      {short && code ? code : name}
    </span>
  );
}
