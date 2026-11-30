// Vendored from olai-frontend/lib/avatar-tone.ts by scripts/sync-card-render.sh — do not edit here.
/**
 * Deterministic "random-looking" avatar colors: light *-50 backgrounds + dark text.
 * Same seed (e.g. name + email) always maps to the same pair.
 */
const TONES: { bg: string; text: string }[] = [
  { bg: "bg-rose-50", text: "text-rose-900" },
  { bg: "bg-orange-50", text: "text-orange-900" },
  { bg: "bg-amber-50", text: "text-amber-900" },
  { bg: "bg-yellow-50", text: "text-yellow-900" },
  { bg: "bg-lime-50", text: "text-lime-900" },
  { bg: "bg-green-50", text: "text-green-900" },
  { bg: "bg-emerald-50", text: "text-emerald-900" },
  { bg: "bg-teal-50", text: "text-teal-900" },
  { bg: "bg-cyan-50", text: "text-cyan-900" },
  { bg: "bg-sky-50", text: "text-sky-900" },
  { bg: "bg-blue-50", text: "text-blue-900" },
  { bg: "bg-indigo-50", text: "text-indigo-900" },
  { bg: "bg-violet-50", text: "text-violet-900" },
  { bg: "bg-purple-50", text: "text-purple-900" },
  { bg: "bg-fuchsia-50", text: "text-fuchsia-900" },
  { bg: "bg-pink-50", text: "text-pink-900" },
];

function hashString(s: string): number {
  let h = 0;
  for (let i = 0; i < s.length; i++) {
    h = (Math.imul(31, h) + s.charCodeAt(i)) >>> 0;
  }
  return h;
}

export function getAvatarToneFromSeed(seed: string | null | undefined): {
  bg: string;
  text: string;
} {
  const key =
    (seed == null
      ? ""
      : typeof seed === "string"
        ? seed
        : typeof seed === "number" || typeof seed === "boolean"
          ? String(seed)
          : ""
    ).trim() || "?";
  return TONES[hashString(key) % TONES.length];
}
