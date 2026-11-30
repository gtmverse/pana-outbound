export const INDIVIDUAL_CARD_INDUSTRIES = [
  { id: "all", label: "All templates" },
  { id: "events", label: "Events & conferences" },
  { id: "business", label: "Sales & business" },
  { id: "creative", label: "Design & creative" },
  { id: "founders", label: "Founders & startups" },
  { id: "creators", label: "Creators" },
  { id: "students", label: "Students" },
] as const;

export const INDIVIDUAL_CARD_STYLES = [
  { id: "minimal", label: "Minimal" },
  { id: "bold", label: "Bold" },
  { id: "classic", label: "Classic" },
  { id: "monogram", label: "Monogram" },
  { id: "photo", label: "Photo" },
] as const;

export const INDIVIDUAL_CARD_TEMPLATE_META: Record<
  string,
  { industry: string; style: string; label: string }
> = {
  "template-15": {
    industry: "business",
    style: "classic",
    label: "Full Contact Portrait",
  },
  "template-13": {
    industry: "business",
    style: "bold",
    label: "Banner · QR top",
  },
  "template-14": {
    industry: "business",
    style: "minimal",
    label: "Banner · QR bottom",
  },
  "template-26": {
    industry: "events",
    style: "photo",
    label: "Event Connect",
  },
  "template-27": { industry: "events", style: "photo", label: "Lensfold Dark" },
  "template-28": { industry: "events", style: "photo", label: "Lensfold Light" },
  "template-29": { industry: "business", style: "photo", label: "Pana Outbound" },
  "template-30": { industry: "business", style: "photo", label: "Gradient Profile" },
  "template-31": { industry: "creative", style: "photo", label: "Visual Designer" },
  "template-32": { industry: "creative", style: "bold", label: "Mint Mosaic" },
  "template-33": { industry: "creative", style: "bold", label: "Studio Forma" },
  "template-34": { industry: "business", style: "classic", label: "Consultant Profile" },
  "template-35": { industry: "business", style: "bold", label: "ID Card" },
  "template-36": { industry: "creative", style: "photo", label: "Rose Gold" },
  "template-37": { industry: "business", style: "classic", label: "Enterprise SaaS" },
  "template-38": { industry: "business", style: "photo", label: "Gold Portrait" },
  "template-39": { industry: "creators", style: "photo", label: "Creator Lilac" },
  "template-40": { industry: "creators", style: "photo", label: "Creator Cream" },
  "template-41": { industry: "founders", style: "classic", label: "Founder Health" },
  "template-42": { industry: "events", style: "bold", label: "Booth Yellow" },
  "template-43": { industry: "creative", style: "classic", label: "Cobalt Timeline" },
  "template-46": { industry: "creative", style: "photo", label: "Alder Dark" },
  "template-47": { industry: "events", style: "photo", label: "Bluepoint Event" },
  "template-48": { industry: "students", style: "photo", label: "Campus" },
  "template-49": { industry: "founders", style: "bold", label: "Daymark" },
  "template-50": { industry: "creative", style: "photo", label: "Forma" },
  "template-51": { industry: "events", style: "photo", label: "HumanKind" },
  "template-52": { industry: "creative", style: "photo", label: "Maya" },
  "template-53": { industry: "creative", style: "photo", label: "Moretti" },
  "template-54": { industry: "events", style: "bold", label: "Orbit" },
  "template-55": { industry: "creative", style: "photo", label: "Pana Olai" },
  "template-56": { industry: "business", style: "classic", label: "Relay" },
  "template-57": { industry: "creative", style: "photo", label: "Solana" },
  "template-58": { industry: "creative", style: "photo", label: "Alder Canvas" },
  "template-59": { industry: "events", style: "photo", label: "Bluepoint Canvas" },
  "template-60": { industry: "students", style: "photo", label: "Campus Canvas" },
  "template-61": { industry: "founders", style: "bold", label: "Daymark Canvas" },
  "template-62": { industry: "creative", style: "photo", label: "Forma Canvas" },
  "template-63": { industry: "events", style: "photo", label: "HumanKind Canvas" },
  "template-64": { industry: "creative", style: "photo", label: "Maya Canvas" },
  "template-65": { industry: "creative", style: "photo", label: "Moretti Canvas" },
  "template-66": { industry: "events", style: "bold", label: "Orbit Canvas" },
  "template-67": { industry: "creative", style: "photo", label: "Pana Canvas" },
  "template-68": { industry: "business", style: "classic", label: "Relay Canvas" },
  "template-69": { industry: "creative", style: "photo", label: "Solana Canvas" },
  "template-70": { industry: "events", style: "bold", label: "Afterhours" },
  "template-71": { industry: "students", style: "bold", label: "Neon Campus" },
  "template-72": { industry: "events", style: "photo", label: "Pana Halloween" },
  "template-73": { industry: "events", style: "photo", label: "Moonlight" },
};

/** Layouts that paint a cover image. Others only use the profile photo. */
const COVER_PHOTO_LAYOUTS = new Set([
  "template-13",
  "template-14",
  "template-15",
  "template-16",
  "template-17",
  "template-18",
  "template-25",
  "template-27",
  "template-28",
  "template-33",
  "template-37",
  "template-50",
  "template-53",
  "template-62",
  "template-65",
]);

export function layoutSupportsCoverPhoto(layoutId?: string | null) {
  return COVER_PHOTO_LAYOUTS.has(layoutId || "");
}

export function individualCardTemplateMeta(templateId: string) {
  return (
    INDIVIDUAL_CARD_TEMPLATE_META[templateId] || {
      industry: "business",
      style: "classic",
      label: "Portrait",
    }
  );
}

export function formatIndividualCardStyle(style: string) {
  const match = INDIVIDUAL_CARD_STYLES.find((row) => row.id === style);
  if (match) return match.label;
  if (!style) return "Modern";
  return style.charAt(0).toUpperCase() + style.slice(1);
}

export function individualCardIndustryLabel(industryId: string) {
  return (
    INDIVIDUAL_CARD_INDUSTRIES.find((row) => row.id === industryId)?.label ||
    industryId
  );
}
