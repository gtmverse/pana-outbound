import type { QrFrame } from "@/lib/individualQr";

type Caption = { x: number; y: number; fill: string; size: number };
type Slot = { x: number; y: number; size: number };

type FrameSpec = {
  id: QrFrame;
  w: number;
  h: number;
  slot: Slot;
  body: string;
  caption?: Caption;
};

function qrBits(x: number, y: number, size: number) {
  const n = 11;
  const u = size / n;
  let out = `<rect x="${x}" y="${y}" width="${size}" height="${size}" rx="2" fill="#ffffff"/>`;
  const finder = (c: number, r: number) => (c < 3 && r < 3) || (c > n - 4 && r < 3) || (c < 3 && r > n - 4);
  for (let r = 0; r < n; r += 1) {
    for (let c = 0; c < n; c += 1) {
      const mark = finder(c, r) || (c + r) % 3 === 0;
      if (!mark) continue;
      out += `<rect x="${(x + c * u).toFixed(2)}" y="${(y + r * u).toFixed(2)}" width="${(u * 0.86).toFixed(2)}" height="${(u * 0.86).toFixed(2)}" fill="#111111"/>`;
    }
  }
  return out;
}

const ink = "#111111";
const gray = "#4b5563";

const SPECS: FrameSpec[] = [
  {
    id: "envelope",
    w: 240,
    h: 280,
    slot: { x: 72, y: 40, size: 96 },
    body: `
      <rect x="28" y="16" width="184" height="248" fill="${ink}"/>
      <rect x="44" y="32" width="152" height="112" fill="#ffffff"/>
      <polygon points="44,136 120,176 196,136" fill="${ink}"/>
      ${qrBits(72, 40, 96)}
    `,
    caption: { x: 120, y: 220, fill: "#ffffff", size: 22 },
  },
  {
    id: "banner",
    w: 240,
    h: 280,
    slot: { x: 52, y: 36, size: 136 },
    body: `
      <rect x="24" y="16" width="192" height="248" rx="18" fill="#2563eb"/>
      <rect x="40" y="32" width="160" height="148" fill="#ffffff"/>
      ${qrBits(52, 36, 136)}
    `,
    caption: { x: 120, y: 220, fill: "#ffffff", size: 22 },
  },
  {
    id: "hand",
    w: 240,
    h: 320,
    slot: { x: 66, y: 58, size: 108 },
    body: `
      <rect x="48" y="44" width="144" height="140" rx="16" fill="${ink}"/>
      <rect x="60" y="56" width="120" height="116" fill="#ffffff"/>
      ${qrBits(66, 58, 108)}
      <rect x="28" y="188" width="184" height="14" rx="4" fill="${gray}"/>
      <rect x="6" y="230" width="40" height="26" rx="4" fill="${gray}"/>
      <ellipse cx="62" cy="224" rx="18" ry="11" fill="#ffffff" stroke="${ink}" stroke-width="5" transform="rotate(-30 62 224)"/>
      <ellipse cx="92" cy="218" rx="16" ry="10" fill="#ffffff" stroke="${ink}" stroke-width="5"/>
      <ellipse cx="124" cy="212" rx="16" ry="10" fill="#ffffff" stroke="${ink}" stroke-width="5"/>
      <ellipse cx="156" cy="214" rx="16" ry="10" fill="#ffffff" stroke="${ink}" stroke-width="5"/>
      <ellipse cx="184" cy="224" rx="14" ry="10" fill="#ffffff" stroke="${ink}" stroke-width="5"/>
      <ellipse cx="128" cy="246" rx="78" ry="24" fill="#ffffff" stroke="${ink}" stroke-width="6"/>
    `,
    caption: { x: 120, y: 32, fill: ink, size: 22 },
  },
  {
    id: "card",
    w: 240,
    h: 280,
    slot: { x: 66, y: 46, size: 108 },
    body: `
      <g stroke="${ink}" stroke-width="7" stroke-linecap="round">
        <line x1="18" y1="34" x2="38" y2="18"/>
        <line x1="10" y1="62" x2="30" y2="46"/>
        <line x1="16" y1="90" x2="34" y2="76"/>
        <line x1="206" y1="168" x2="228" y2="184"/>
        <line x1="212" y1="198" x2="232" y2="214"/>
        <line x1="202" y1="226" x2="222" y2="242"/>
      </g>
      <rect x="44" y="28" width="152" height="220" rx="22" fill="${ink}"/>
      <rect x="58" y="42" width="124" height="120" fill="#ffffff"/>
      ${qrBits(66, 46, 108)}
    `,
    caption: { x: 120, y: 210, fill: "#ffffff", size: 20 },
  },
  {
    id: "mug",
    w: 240,
    h: 280,
    slot: { x: 70, y: 86, size: 92 },
    body: `
      <circle cx="78" cy="58" r="26" fill="#ffffff" stroke="${ink}" stroke-width="7"/>
      <circle cx="114" cy="44" r="28" fill="#ffffff" stroke="${ink}" stroke-width="7"/>
      <circle cx="150" cy="58" r="26" fill="#ffffff" stroke="${ink}" stroke-width="7"/>
      <rect x="52" y="70" width="124" height="156" rx="16" fill="#ffffff" stroke="${ink}" stroke-width="8"/>
      <path d="M176 100c28 2 28 46 0 50" fill="none" stroke="${ink}" stroke-width="10" stroke-linecap="round"/>
      <rect x="56" y="176" width="116" height="46" rx="10" fill="${ink}"/>
      ${qrBits(70, 86, 92)}
    `,
    caption: { x: 114, y: 206, fill: "#ffffff", size: 18 },
  },
  {
    id: "scooter",
    w: 320,
    h: 230,
    slot: { x: 26, y: 24, size: 92 },
    body: `
      <rect x="12" y="12" width="120" height="164" rx="16" fill="${ink}"/>
      <rect x="24" y="24" width="96" height="100" fill="#ffffff"/>
      ${qrBits(26, 24, 92)}
      <circle cx="262" cy="168" r="32" fill="${ink}"/>
      <circle cx="262" cy="168" r="12" fill="#ffffff"/>
      <circle cx="176" cy="174" r="22" fill="#374151"/>
      <circle cx="176" cy="174" r="8" fill="#ffffff"/>
      <rect x="158" y="152" width="88" height="14" rx="4" fill="#4b5563"/>
      <rect x="164" y="108" width="36" height="48" rx="8" fill="#6b7280"/>
      <ellipse cx="214" cy="112" rx="30" ry="12" fill="#374151"/>
      <line x1="176" y1="108" x2="198" y2="64" stroke="${ink}" stroke-width="8" stroke-linecap="round"/>
      <rect x="188" y="56" width="30" height="10" rx="3" fill="${ink}"/>
    `,
    caption: { x: 72, y: 156, fill: "#ffffff", size: 16 },
  },
  {
    id: "coffee",
    w: 240,
    h: 280,
    slot: { x: 58, y: 62, size: 112 },
    body: `
      <path d="M72 48c8-18 8-18 0-32M112 48c8-18 8-18 0-32M152 48c8-18 8-18 0-32" fill="none" stroke="${ink}" stroke-width="8" stroke-linecap="round"/>
      <rect x="44" y="56" width="136" height="128" rx="12" fill="#ffffff" stroke="${ink}" stroke-width="10"/>
      <path d="M180 78c22 8 22 36 0 46" fill="none" stroke="${ink}" stroke-width="10" stroke-linecap="round"/>
      <ellipse cx="112" cy="196" rx="92" ry="16" fill="${ink}"/>
      ${qrBits(58, 62, 112)}
    `,
    caption: { x: 120, y: 248, fill: ink, size: 22 },
  },
  {
    id: "chef",
    w: 240,
    h: 300,
    slot: { x: 68, y: 124, size: 104 },
    body: `
      <path d="M78 96c-8-36 28-52 42-28 8-22 40-20 46 6 24-16 44 16 24 32H78z" fill="#ffffff" stroke="${ink}" stroke-width="8" stroke-linejoin="round"/>
      <rect x="92" y="90" width="56" height="18" fill="#ffffff" stroke="${ink}" stroke-width="6"/>
      <path d="M100 96v10M120 96v10M140 96v10" stroke="${ink}" stroke-width="3"/>
      <rect x="48" y="104" width="144" height="172" rx="14" fill="${ink}"/>
      <rect x="62" y="118" width="116" height="108" fill="#ffffff"/>
      ${qrBits(68, 124, 104)}
    `,
    caption: { x: 120, y: 256, fill: "#ffffff", size: 20 },
  },
  {
    id: "tag",
    w: 240,
    h: 260,
    slot: { x: 58, y: 58, size: 124 },
    body: `
      <path d="M36 86V46h40M164 174v40h-40" fill="none" stroke="${ink}" stroke-width="12" stroke-linecap="round" stroke-linejoin="round"/>
      <path d="M18 168h28v16H28c-8 0-12-6-10-14z" fill="${ink}"/>
      <rect x="42" y="156" width="14" height="16" rx="3" fill="${ink}"/>
      <rect x="52" y="168" width="46" height="14" rx="4" fill="${ink}"/>
      <rect x="176" y="28" width="40" height="22" rx="6" fill="${ink}"/>
      <rect x="156" y="46" width="36" height="14" rx="4" fill="${ink}"/>
      ${qrBits(58, 58, 124)}
    `,
    caption: { x: 168, y: 230, fill: ink, size: 20 },
  },
  {
    id: "ribbon",
    w: 240,
    h: 300,
    slot: { x: 62, y: 108, size: 116 },
    body: `
      <path d="M28 78h184l-18 22H46z" fill="${gray}"/>
      <ellipse cx="78" cy="70" rx="42" ry="28" fill="${ink}"/>
      <ellipse cx="162" cy="70" rx="42" ry="28" fill="${ink}"/>
      <rect x="108" y="52" width="24" height="40" rx="4" fill="${gray}"/>
      <rect x="48" y="96" width="144" height="180" rx="12" fill="${ink}"/>
      <rect x="62" y="110" width="116" height="108" fill="#ffffff"/>
      ${qrBits(62, 108, 116)}
    `,
    caption: { x: 120, y: 252, fill: "#ffffff", size: 20 },
  },
  {
    id: "bubble",
    w: 240,
    h: 280,
    slot: { x: 52, y: 36, size: 136 },
    body: `
      <path d="M28 24h184v150l-40 18 18 48-70-48H28z" fill="${ink}"/>
      <rect x="44" y="40" width="152" height="120" rx="8" fill="#ffffff"/>
      ${qrBits(52, 36, 136)}
    `,
    caption: { x: 120, y: 248, fill: ink, size: 20 },
  },
  {
    id: "board",
    w: 240,
    h: 280,
    slot: { x: 58, y: 72, size: 124 },
    body: `
      <rect x="40" y="36" width="160" height="220" rx="16" fill="${ink}"/>
      <rect x="86" y="18" width="68" height="28" rx="8" fill="${gray}"/>
      <rect x="52" y="64" width="136" height="128" fill="#ffffff"/>
      ${qrBits(58, 72, 124)}
    `,
    caption: { x: 120, y: 230, fill: "#ffffff", size: 20 },
  },
  {
    id: "drink",
    w: 240,
    h: 280,
    slot: { x: 70, y: 78, size: 100 },
    body: `
      <path d="M168 24l-16 36" stroke="${ink}" stroke-width="8" stroke-linecap="round"/>
      <rect x="48" y="48" width="144" height="22" rx="6" fill="${ink}"/>
      <path d="M60 70h120l-16 140H76z" fill="#ffffff" stroke="${ink}" stroke-width="8" stroke-linejoin="round"/>
      ${qrBits(70, 78, 100)}
    `,
    caption: { x: 120, y: 258, fill: ink, size: 20 },
  },
  {
    id: "sash",
    w: 240,
    h: 280,
    slot: { x: 58, y: 36, size: 124 },
    body: `
      <rect x="36" y="20" width="168" height="220" rx="16" fill="${ink}"/>
      <rect x="52" y="36" width="136" height="128" fill="#ffffff"/>
      ${qrBits(58, 36, 124)}
      <path d="M20 176h200l-16 36H36z" fill="${ink}"/>
    `,
    caption: { x: 120, y: 202, fill: "#ffffff", size: 20 },
  },
  {
    id: "takeaway",
    w: 240,
    h: 280,
    slot: { x: 68, y: 78, size: 104 },
    body: `
      <ellipse cx="120" cy="58" rx="72" ry="16" fill="${ink}"/>
      <path d="M52 64h136l-18 150H70z" fill="#ffffff" stroke="${ink}" stroke-width="8" stroke-linejoin="round"/>
      ${qrBits(68, 78, 104)}
    `,
    caption: { x: 120, y: 258, fill: ink, size: 20 },
  },
  {
    id: "cloche",
    w: 240,
    h: 260,
    slot: { x: 70, y: 78, size: 100 },
    body: `
      <path d="M36 180c0-80 168-80 168 0" fill="#ffffff" stroke="${ink}" stroke-width="10"/>
      <ellipse cx="120" cy="180" rx="100" ry="18" fill="${ink}"/>
      <circle cx="120" cy="48" r="8" fill="${ink}"/>
      ${qrBits(70, 78, 100)}
    `,
    caption: { x: 120, y: 236, fill: ink, size: 20 },
  },
  {
    id: "tote",
    w: 240,
    h: 280,
    slot: { x: 62, y: 88, size: 116 },
    body: `
      <path d="M78 72c0-28 84-28 84 0" fill="none" stroke="${ink}" stroke-width="10"/>
      <path d="M40 72h160v150c0 20-24 28-80 28s-80-8-80-28z" fill="#ffffff" stroke="${ink}" stroke-width="10"/>
      ${qrBits(62, 88, 116)}
    `,
    caption: { x: 120, y: 230, fill: ink, size: 20 },
  },
];

function escapeXml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

export function frameSpec(id: QrFrame) {
  return SPECS.find((item) => item.id === id) || null;
}

export function frameLayout(id: QrFrame, artWidth: number) {
  const spec = frameSpec(id);
  if (!spec) return null;
  const scale = artWidth / spec.w;
  return {
    width: artWidth,
    height: spec.h * scale,
    qrSize: spec.slot.size * scale,
    qrLeft: spec.slot.x * scale,
    qrTop: spec.slot.y * scale,
  };
}

export function frameSvgDocument(id: QrFrame, text: string, textColor: string, width: number, height: number) {
  const spec = frameSpec(id);
  if (!spec) return "";
  const caption = spec.caption
    ? `<text x="${spec.caption.x}" y="${spec.caption.y}" text-anchor="middle" font-family="Arial,sans-serif" font-size="${spec.caption.size}" font-weight="700" fill="${textColor || spec.caption.fill}">${escapeXml((text || "Scan me!").slice(0, 18))}</text>`
    : "";
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${spec.w} ${spec.h}">${spec.body}${caption}</svg>`;
}
