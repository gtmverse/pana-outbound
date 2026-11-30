import { useId } from "react";
import { BANNER_PATH_PORTRAIT, BANNER_PATH_SIDE } from "./onboardingCardStylePaths";

type OnboardingStyleId = "template-13" | "template-14" | "template-15";

type StyleVisual = {
  accent: string;
  bannerEnd: string;
  avatarStart: string;
  avatarEnd: string;
  name: string;
  title: string;
  qr: { x: number; y: number; size: number };
  banner: "portrait" | "side";
};

/**
 * Orange / gold / cyan thumbnails mapped to the layout they represent:
 * QR Top, QR Side, QR Bottom.
 */
const STYLE_VISUALS: Record<OnboardingStyleId, StyleVisual> = {
  "template-13": {
    accent: "#FA7846",
    bannerEnd: "#F8B59B",
    avatarStart: "#FFE9E1",
    avatarEnd: "#FFE7DE",
    name: "#111111",
    title: "#111111",
    qr: { x: 45, y: 4, size: 11 },
    banner: "portrait",
  },
  "template-15": {
    accent: "#FFD452",
    bannerEnd: "#F8EB9B",
    avatarStart: "#FFF9DB",
    avatarEnd: "#FFF5CD",
    name: "#111111",
    title: "#111111",
    qr: { x: 45, y: 23, size: 11 },
    banner: "portrait",
  },
  "template-14": {
    accent: "#52F3FF",
    bannerEnd: "#9BDCF8",
    avatarStart: "#EDFBFF",
    avatarEnd: "#EBFBFF",
    name: "#111111",
    title: "#111111",
    qr: { x: 26, y: 51, size: 9 },
    banner: "side",
  },
};

function MiniQr({ x, y, size }: { x: number; y: number; size: number }) {
  const cell = size / 7;
  const finders: Array<[number, number]> = [
    [0, 0],
    [4, 0],
    [0, 4],
  ];
  const dots: Array<[number, number]> = [
    [3, 1],
    [5, 2],
    [3, 3],
    [6, 3],
    [2, 5],
    [4, 4],
    [6, 5],
    [3, 6],
    [5, 6],
  ];
  return (
    <g transform={`translate(${x} ${y})`}>
      <rect width={size} height={size} fill="white" />
      {finders.map(([cx, cy]) => (
        <g key={`${cx}-${cy}`}>
          <rect
            x={cx * cell}
            y={cy * cell}
            width={cell * 3}
            height={cell * 3}
            fill="#111111"
          />
          <rect
            x={(cx + 0.55) * cell}
            y={(cy + 0.55) * cell}
            width={cell * 1.9}
            height={cell * 1.9}
            fill="white"
          />
          <rect
            x={(cx + 1) * cell}
            y={(cy + 1) * cell}
            width={cell}
            height={cell}
            fill="#111111"
          />
        </g>
      ))}
      {dots.map(([cx, cy]) => (
        <rect
          key={`${cx}-${cy}`}
          x={cx * cell}
          y={cy * cell}
          width={cell}
          height={cell}
          fill="#111111"
        />
      ))}
    </g>
  );
}

interface OnboardingCardStyleSvgProps {
  styleId: OnboardingStyleId;
  fullName?: string;
  jobTitle?: string;
  className?: string;
}

function TruncatedLabel({
  x,
  y,
  width,
  height,
  fill,
  opacity = 1,
  fontSize,
  fontWeight,
  children,
}: {
  x: number;
  y: number;
  width: number;
  height: number;
  fill: string;
  opacity?: number;
  fontSize: number;
  fontWeight: number;
  children: string;
}) {
  return (
    <foreignObject x={x} y={y} width={width} height={height}>
      <div
        style={{
          width: "100%",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          textAlign: "left",
          fontSize,
          fontWeight,
          lineHeight: `${height}px`,
          color: fill,
          opacity,
          fontFamily: "var(--font-poppins), ui-sans-serif, system-ui, sans-serif",
        }}
      >
        {children}
      </div>
    </foreignObject>
  );
}

/** Group 24 / 15 / 25 thumbnails, each with its own layout color. */
export function OnboardingCardStyleSvg({
  styleId,
  fullName,
  jobTitle,
  className,
}: OnboardingCardStyleSvgProps) {
  const uid = useId().replace(/:/g, "");
  const visual = STYLE_VISUALS[styleId];
  const { accent, bannerEnd, avatarStart, avatarEnd } = visual;
  const nameFill = visual.name;
  const titleFill = visual.title;
  const isSideBanner = visual.banner === "side";
  const bannerPath = isSideBanner ? BANNER_PATH_SIDE : BANNER_PATH_PORTRAIT;
  const qr = visual.qr;
  const bannerGrad = `banner-${uid}`;
  const avatarGrad = `avatar-${uid}`;
  const displayName = (fullName || "").trim() || "Your Name";
  const displayTitle = (jobTitle || "").trim() || "Job Title";
  const nameWidth = qr.y < 30 && qr.x > 40 ? 38 : 53;

  return (
    <svg
      width="61"
      height="62"
      viewBox="0 0 61 62"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
      className={className}
      style={{ textAlign: "left" }}
      aria-hidden
    >
      <rect
        x="0.5"
        y="0.5"
        width="60"
        height="61"
        rx="4.5"
        fill="white"
        stroke={accent}
      />
      <path d={bannerPath} fill={`url(#${bannerGrad})`} />
      <TruncatedLabel
        x={4}
        y={27}
        width={nameWidth}
        height={12}
        fill={nameFill}
        fontSize={8.5}
        fontWeight={700}
      >
        {displayName}
      </TruncatedLabel>
      <TruncatedLabel
        x={4}
        y={41}
        width={53}
        height={8}
        fill={titleFill}
        opacity={0.7}
        fontSize={4.8}
        fontWeight={500}
      >
        {displayTitle}
      </TruncatedLabel>
      <MiniQr x={qr.x} y={qr.y} size={qr.size} />
      <circle
        cx="10"
        cy="17"
        r="6.3"
        fill={`url(#${avatarGrad})`}
        stroke={accent}
        strokeWidth="1.4"
      />
      <defs>
        <linearGradient
          id={bannerGrad}
          x1={isSideBanner ? "0" : "1"}
          y1={isSideBanner ? "9" : "10"}
          x2={isSideBanner ? "61" : "60"}
          y2={isSideBanner ? "9" : "10"}
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor={accent} />
          <stop offset="1" stopColor={bannerEnd} />
        </linearGradient>
        <linearGradient
          id={avatarGrad}
          x1="10"
          y1="10"
          x2="10"
          y2="24"
          gradientUnits="userSpaceOnUse"
        >
          <stop stopColor={avatarStart} />
          <stop offset="1" stopColor={avatarEnd} />
        </linearGradient>
      </defs>
    </svg>
  );
}
