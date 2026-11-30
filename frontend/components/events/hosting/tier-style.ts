/** Visual tokens per sponsorship tier, shared by exhibitor and booth package cards. */
export type TierStyle = {
  /** Gradient for bands and stubs. */
  band: string;
  /** Ink on top of the band. */
  ink: string;
  /** Solid swatch for legends and bars. */
  swatch: string;
  /** Rank for sorting: top tiers first. */
  rank: number;
};

const STYLES: Record<string, TierStyle> = {
  platinum: { band: "from-slate-900 via-slate-700 to-slate-500", ink: "text-white", swatch: "bg-slate-800", rank: 0 },
  gold: { band: "from-amber-500 via-yellow-400 to-amber-300", ink: "text-amber-950", swatch: "bg-amber-400", rank: 1 },
  silver: { band: "from-zinc-400 via-zinc-300 to-zinc-200", ink: "text-zinc-900", swatch: "bg-zinc-400", rank: 2 },
  bronze: { band: "from-orange-700 via-orange-500 to-amber-500", ink: "text-white", swatch: "bg-orange-600", rank: 3 },
  partner: { band: "from-sky-600 via-sky-500 to-cyan-400", ink: "text-white", swatch: "bg-sky-500", rank: 4 },
  exhibitor: { band: "from-violet-600 via-indigo-500 to-indigo-400", ink: "text-white", swatch: "bg-indigo-500", rank: 5 },
};

export function tierStyle(tier: string): TierStyle {
  return STYLES[tier] ?? STYLES.exhibitor;
}
