// Vendored from olai-frontend/components/business-cards/patterns.tsx by scripts/sync-card-render.sh — do not edit here.
/** Reusable SVG patterns for business cards - subtle, professional textures */

/** Dot grid overlay - for gradient/dark banner areas */
export const DotPattern = ({ id = "bc-dots" }: { id?: string }) => (
  <svg width="100%" height="100%" className="absolute inset-0 pointer-events-none">
    <defs>
      <pattern id={id} x="0" y="0" width="12" height="12" patternUnits="userSpaceOnUse">
        <circle cx="2" cy="2" r="0.8" fill="white" opacity="0.25" />
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={`url(#${id})`} />
  </svg>
);

/** Light dot grid - for light/cream body areas */
export const DotPatternLight = ({ id = "bc-dots-light" }: { id?: string }) => (
  <svg width="100%" height="100%" className="absolute inset-0 pointer-events-none">
    <defs>
      <pattern id={id} x="0" y="0" width="16" height="16" patternUnits="userSpaceOnUse">
        <circle cx="3" cy="3" r="0.6" fill="#64748b" opacity="0.08" />
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={`url(#${id})`} />
  </svg>
);

/** Diagonal lines - for dark panels */
export const DiagonalPattern = ({ id = "bc-diag" }: { id?: string }) => (
  <svg width="100%" height="100%" className="absolute inset-0 pointer-events-none">
    <defs>
      <pattern id={id} x="0" y="0" width="20" height="20" patternUnits="userSpaceOnUse" patternTransform="rotate(-45)">
        <line x1="0" y1="0" x2="0" y2="20" stroke="white" strokeWidth="0.5" opacity="0.15" />
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={`url(#${id})`} />
  </svg>
);

/** Crosshatch - for light panels */
export const CrosshatchPattern = ({ id = "bc-cross" }: { id?: string }) => (
  <svg width="100%" height="100%" className="absolute inset-0 pointer-events-none">
    <defs>
      <pattern id={id} x="0" y="0" width="8" height="8" patternUnits="userSpaceOnUse">
        <path d="M 0 0 L 8 8 M 8 0 L 0 8" stroke="#475569" strokeWidth="0.35" opacity="0.1" />
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={`url(#${id})`} />
  </svg>
);

/** Diamond grid - elegant */
export const DiamondPattern = ({ id = "bc-diamond" }: { id?: string }) => (
  <svg width="100%" height="100%" className="absolute inset-0 pointer-events-none">
    <defs>
      <pattern id={id} x="0" y="0" width="24" height="24" patternUnits="userSpaceOnUse">
        <path d="M 12 0 L 24 12 L 12 24 L 0 12 Z" fill="none" stroke="white" strokeWidth="0.4" opacity="0.2" />
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={`url(#${id})`} />
  </svg>
);

/** Soft wave used on executive / consultant portraits */
export const WavePattern = ({
  id = "bc-wave",
  fill = "rgba(255,255,255,0.08)",
}: {
  id?: string;
  fill?: string;
}) => (
  <svg
    className="pointer-events-none absolute inset-x-0 top-0 h-[58%] w-full"
    viewBox="0 0 380 380"
    preserveAspectRatio="none"
    aria-hidden
  >
    <path
      id={id}
      d="M0 0h380v210C300 250 240 180 190 210 120 250 70 200 0 230V0Z"
      fill={fill}
    />
  </svg>
);
export const HexagonPattern = ({ id = "bc-hex" }: { id?: string }) => (
  <svg width="100%" height="100%" className="absolute inset-0 pointer-events-none">
    <defs>
      <pattern id={id} x="0" y="0" width="28" height="24" patternUnits="userSpaceOnUse">
        <path d="M 14 0 L 21 6 L 21 18 L 14 24 L 7 18 L 7 6 Z" fill="none" stroke="white" strokeWidth="0.4" opacity="0.2" />
      </pattern>
    </defs>
    <rect width="100%" height="100%" fill={`url(#${id})`} />
  </svg>
);
