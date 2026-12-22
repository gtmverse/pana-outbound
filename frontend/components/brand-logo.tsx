import { BRAND_ICON, BRAND_NAME, BRAND_WORDMARK, BRAND_WORDMARK_WHITE } from "@/lib/brand";
import { cn } from "@/lib/utils";

type BrandLogoProps = {
  className?: string;
  /** Icon only (collapsed sidebar, small headers). */
  iconOnly?: boolean;
  /** White wordmark for dark backgrounds. */
  inverted?: boolean;
  /** Always the dark-on-light version, even in dark mode: for areas that stay
   * light, where the dark-mode white wordmark would disappear. */
  onLight?: boolean;
  size?: "sm" | "md" | "lg";
};

const SIZES = {
  sm: { icon: "h-5 w-5", wordmark: "h-7" },
  md: { icon: "h-7 w-7", wordmark: "h-9" },
  lg: { icon: "h-9 w-9", wordmark: "h-11" },
};

/** Product mark: the wordmark images from lib/brand.ts. */
export function BrandLogo({ className, iconOnly, inverted, onLight, size = "md" }: BrandLogoProps) {
  const s = SIZES[size];

  if (iconOnly) {
    return (
      <span className={cn("inline-flex items-center", className)} aria-label={BRAND_NAME}>
        <img
          src={BRAND_ICON}
          alt=""
          className={cn(
            s.icon,
            "object-contain",
            inverted ? "brightness-0 invert" : onLight ? "" : "dark:brightness-0 dark:invert",
          )}
        />
      </span>
    );
  }

  const wordmarkClass = cn(s.wordmark, "w-auto select-none object-contain");

  return (
    <span className={cn("inline-flex items-center", className)} role="img" aria-label={BRAND_NAME}>
      {inverted ? (
        <img src={BRAND_WORDMARK_WHITE} alt="" draggable={false} className={wordmarkClass} />
      ) : onLight ? (
        <img src={BRAND_WORDMARK} alt="" draggable={false} className={wordmarkClass} />
      ) : (
        <>
          <img src={BRAND_WORDMARK} alt="" draggable={false} className={cn(wordmarkClass, "dark:hidden")} />
          <img
            src={BRAND_WORDMARK_WHITE}
            alt=""
            draggable={false}
            className={cn(wordmarkClass, "hidden dark:block")}
          />
        </>
      )}
    </span>
  );
}

export default BrandLogo;
