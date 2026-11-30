/** Shared visual tokens for landing section previews (editor + live). */

export const lpSectionPadY =
  "py-16 sm:py-20 lg:py-24";

export const lpSectionPadX =
  "px-5 sm:px-8 lg:px-10";

export const lpBtnPrimary =
  "inline-flex items-center justify-center gap-2 rounded-xl px-6 py-3 text-sm font-semibold tracking-[-0.005em] text-white shadow-[inset_0_1px_0_rgba(255,255,255,0.18),0_1px_2px_rgba(0,0,0,0.12),0_8px_24px_-8px_rgba(0,0,0,0.35)] transition-all duration-200 hover:-translate-y-px hover:brightness-110 hover:shadow-[inset_0_1px_0_rgba(255,255,255,0.22),0_2px_4px_rgba(0,0,0,0.12),0_14px_32px_-10px_rgba(0,0,0,0.4)] active:translate-y-0 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/40 focus-visible:ring-offset-2 focus-visible:ring-offset-transparent motion-reduce:transform-none";

export const lpBtnSecondary =
  "inline-flex items-center justify-center rounded-xl border border-white/25 bg-white/[0.07] px-6 py-3 text-sm font-medium text-white backdrop-blur-md transition-all duration-200 hover:border-white/40 hover:bg-white/20 active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white/30";

export const lpBtnSecondaryLight =
  "inline-flex items-center justify-center rounded-xl border border-zinc-200/90 bg-white px-6 py-3 text-sm font-medium text-zinc-800 shadow-sm transition-all duration-200 hover:border-zinc-300 hover:bg-zinc-50 hover:shadow-md active:scale-[0.98] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300";

export const lpBtnGhost =
  "inline-flex items-center justify-center rounded-xl px-4 py-2 text-sm font-medium text-zinc-600 transition-colors hover:bg-zinc-100 hover:text-zinc-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-300";

export const lpCard =
  "rounded-2xl border border-zinc-200/60 bg-white p-6 shadow-[0_1px_2px_rgba(16,24,40,0.04),0_4px_16px_-4px_rgba(16,24,40,0.06)] transition-all duration-300 hover:-translate-y-0.5 hover:shadow-[0_2px_4px_rgba(16,24,40,0.04),0_16px_40px_-12px_rgba(16,24,40,0.14)] motion-reduce:transform-none";

/** Light enterprise card — matches Why meet us / Trusted by blocks. */
export const lpCardSurface =
  "rounded-2xl border border-zinc-200/60 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-shadow duration-200 hover:shadow-[0_12px_32px_-12px_rgba(16,24,40,0.14)]";

export const lpCardInteractive =
  "rounded-2xl border border-zinc-200/60 bg-white shadow-[0_1px_2px_rgba(16,24,40,0.04)] transition-all duration-200 hover:-translate-y-0.5 hover:shadow-[0_12px_32px_-12px_rgba(16,24,40,0.14)] motion-reduce:transform-none";

export const lpIconTile =
  "flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-zinc-900 text-white shadow-md ring-4 ring-zinc-900/5";

export const lpEyebrow =
  "text-[11px] font-semibold uppercase tracking-[0.22em] text-zinc-500";

export const lpSectionIntroMb = "mb-10 sm:mb-12";

export const lpSectionTitle =
  "font-semibold tracking-tight text-zinc-900 text-2xl sm:text-[1.75rem] lg:text-[2rem]";

export const lpSectionLead =
  "text-[15px] leading-relaxed text-zinc-600 sm:text-base max-w-2xl";

export const lpDisplayTitle =
  "font-semibold tracking-tight text-zinc-900 text-3xl sm:text-4xl lg:text-5xl";

export const lpBadge =
  "inline-flex w-fit items-center gap-2 rounded-full bg-white/[0.08] px-3.5 py-1.5 text-[10.5px] font-semibold uppercase tracking-[0.2em] text-white/90 shadow-[inset_0_1px_0_rgba(255,255,255,0.08)] backdrop-blur-md ring-1 ring-white/15";

export const lpImageFrame =
  "overflow-hidden rounded-2xl bg-zinc-100 shadow-[0_2px_4px_rgba(16,24,40,0.04),0_24px_56px_-16px_rgba(16,24,40,0.18)] ring-1 ring-zinc-900/[0.06]";

export const lpFormSkeleton =
  "h-11 rounded-xl bg-zinc-100/90 ring-1 ring-zinc-200/60";

export const lpGlassNav =
  "border-b border-zinc-200/70 bg-white/90 text-zinc-900 backdrop-blur-xl supports-[backdrop-filter]:bg-white/80";

export const lpGlassNavDark =
  "border-b border-white/[0.06] bg-[#0a1220] text-white";

/** Booth / expo landing nav — dark forest green aligned with green accent CTAs. */
export const lpNavBoothForest = "bg-[#0d2818] text-white";

/** Transparent / glass nav sitting on a hero. */
export const lpNavOverHero =
  "border-b border-white/[0.08] bg-[#0a1220]/40 text-white backdrop-blur-xl";

/** Forest-green tinted glass over a dark booth hero (Booth Traffic Generator). */
export const lpNavOverHeroBooth =
  "bg-[#0d2818]/55 text-white backdrop-blur-md";

/** Sticky nav after scroll — solid surface so links stay readable. */
export const lpNavStickySolid =
  "bg-[#0a1220]/95 text-white shadow-md shadow-black/20 backdrop-blur-md";

export const lpAvatarFallback =
  "flex h-full w-full items-center justify-center bg-gradient-to-br from-zinc-200 to-zinc-300 text-sm font-semibold text-zinc-600";

export const lpFadeIn =
  "motion-safe:animate-in motion-safe:fade-in motion-safe:duration-500";

/** Default entrance for site navigation. */
export const lpNavEnter =
  "motion-safe:animate-in motion-safe:fade-in motion-safe:slide-in-from-top-2 motion-safe:duration-500";