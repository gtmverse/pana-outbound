import { BRAND_ICON, BRAND_NAME } from "@/lib/brand";
import { cn } from "@/lib/utils";

type BrandLogoProps = {
  className?: string;
  /** Icon only (collapsed sidebar, small headers). */
  iconOnly?: boolean;
  /** Light text for dark backgrounds. */
  inverted?: boolean;
  /** Always the dark-on-light version, even in dark mode: for areas that stay
   * light (sign in / sign up), where the dark-mode white text disappears. */
  onLight?: boolean;
  size?: "sm" | "md" | "lg";
};

const SIZES = {
  sm: { icon: "h-5 w-5", text: "text-[15px]" },
  md: { icon: "h-7 w-7", text: "text-[18px]" },
  lg: { icon: "h-9 w-9", text: "text-[22px]" },
};

/** Product mark: icon + name from lib/brand.ts. */
export function BrandLogo({ className, iconOnly, inverted, onLight, size = "md" }: BrandLogoProps) {
  const s = SIZES[size];
  return (
    <span className={cn("inline-flex items-center gap-2", className)} aria-label={BRAND_NAME}>
      <img
        src={BRAND_ICON}
        alt=""
        className={cn(
          s.icon,
          "object-contain",
          inverted ? "brightness-0 invert" : onLight ? "" : "dark:brightness-0 dark:invert",
        )}
      />
      {iconOnly ? null : (
        <span
          className={cn(
            s.text,
            "whitespace-nowrap font-semibold tracking-[-0.02em]",
            inverted ? "text-white" : onLight ? "text-[#111]" : "text-[#111] dark:text-white",
          )}
        >
          {BRAND_NAME}
        </span>
      )}
    </span>
  );
}

export default BrandLogo;
