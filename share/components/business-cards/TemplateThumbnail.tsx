import { BusinessCard, BusinessCardTemplate, CardColors } from "./types";
import { getTemplateComponent } from "./templates";
import { EVENT_CONNECT_PREVIEW } from "./templates/EventConnectCard";
import { FULL_CONTACT_PREVIEW } from "./templates/Template15";
import { STUDIO_CARD_PREVIEWS } from "./templates/StudioProfileCards";
import { PROFILE_SET_PREVIEWS } from "./templates/ProfileSetCards";
import { EDITORIAL_CARD_PREVIEWS } from "./templates/EditorialContactCards";
import { NEXT_CARD_PREVIEWS } from "./templates/NextContactCards";
import {
  DEFAULT_COLORS,
  TEMPLATE_DEFAULT_COLORS,
} from "./color-palettes";
import { useQrValueForCard } from "@/lib/usePublicSiteOrigin";

/** Sample data for template preview thumbnails */
export const SAMPLE_FORM_DATA: BusinessCard = {
  full_name: "Alex Rivera",
  designation: "Senior Product Designer",
  company_name: "Mathiverse Corp",
  company_logo: "",
  phone_country_code: "+1",
  phone_number: "555-0123",
  work_email: "alex@mathiverse.com",
  website: "https://calendly.com/alex",
  address: "123 Innovation Dr",
  bio: "Helping teams turn strategy into results at every event.",
  social_links: [
    { type: "linkedin", url: "https://linkedin.com/in/alex" },
    { type: "instagram", url: "https://instagram.com/alex" },
    { type: "twitter", url: "https://x.com/alex" },
    { type: "calendly", url: "https://calendly.com/alex" },
    { type: "department", url: "Strategy, Growth, Product" },
    { type: "accreditations", url: "SaaS, Climate, Fintech" },
  ],
  avatar_url: "",
};

interface TemplateThumbnailProps {
  template: BusinessCardTemplate;
  colors?: CardColors;
  companyLogoUrl?: string;
  className?: string;
}

const THUMBNAIL = {
  landscape: { w: 144, h: 91 },
  portrait: { w: 91, h: 144 },
};

const PORTRAIT_CARD_W = 380;
const PORTRAIT_CARD_H: Record<string, number> = {
  "template-14": 700,
  "template-15": 980,
  "template-21": 720,
  "template-22": 720,
  "template-23": 720,
  "template-24": 720,
  "template-25": 980,
  "template-26": 760,
  "template-27": 1320,
  "template-28": 1320,
  "template-29": 760,
  "template-30": 1680,
  "template-31": 920,
  "template-32": 980,
  "template-33": 1100,
  "template-34": 1360,
  "template-35": 1020,
  "template-36": 980,
  "template-37": 1280,
  "template-38": 920,
  "template-39": 980,
  "template-40": 980,
  "template-41": 1280,
  "template-42": 880,
  "template-43": 1180,
  "template-44": 1180,
  "template-45": 1180,
  "template-46": 820,
  "template-47": 920,
  "template-48": 980,
  "template-49": 1080,
  "template-50": 920,
  "template-51": 980,
  "template-52": 1120,
  "template-53": 980,
  "template-54": 1040,
  "template-55": 980,
  "template-56": 960,
  "template-57": 920,
  default: 640,
};

export default function TemplateThumbnail({
  template,
  colors,
  companyLogoUrl,
  className = "",
}: TemplateThumbnailProps) {
  const resolvedColors =
    colors ||
    TEMPLATE_DEFAULT_COLORS[template.id] ||
    DEFAULT_COLORS;
  const isPortrait = template.orientation === "portrait";
  const dims = isPortrait ? THUMBNAIL.portrait : THUMBNAIL.landscape;
  const cardW = isPortrait ? PORTRAIT_CARD_W : 600;
  const cardH = isPortrait
    ? (PORTRAIT_CARD_H[template.id] ?? PORTRAIT_CARD_H.default)
    : 380;
  const focusBottom = template.id === "template-14";
  const scale = focusBottom
    ? dims.w / cardW
    : Math.min(dims.w / cardW, dims.h / cardH);
  const scaledH = cardH * scale;
  const translateY = focusBottom ? Math.min(0, dims.h - scaledH) : 0;

  const TemplateComponent = getTemplateComponent(template.id);
  const qrValue = useQrValueForCard("preview");

  return (
    <div
      className={`overflow-hidden rounded-lg shadow-md pointer-events-none select-none ${className}`}
      style={{
        width: dims.w,
        height: dims.h,
      }}
    >
      <div
        className="pointer-events-none select-none"
        style={{
          width: cardW,
          height: cardH,
          transform: `translateY(${translateY}px) scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        <TemplateComponent
          form={{
            ...(STUDIO_CARD_PREVIEWS[template.id] ||
            PROFILE_SET_PREVIEWS[template.id] ||
            EDITORIAL_CARD_PREVIEWS[template.id] ||
            NEXT_CARD_PREVIEWS[template.id]
              ? {
                  ...SAMPLE_FORM_DATA,
                  ...(STUDIO_CARD_PREVIEWS[template.id] ||
                    PROFILE_SET_PREVIEWS[template.id] ||
                    EDITORIAL_CARD_PREVIEWS[template.id] ||
            NEXT_CARD_PREVIEWS[template.id]),
                }
              : template.id === "template-26"
                ? { ...SAMPLE_FORM_DATA, ...EVENT_CONNECT_PREVIEW }
                : template.id === "template-15"
                  ? { ...SAMPLE_FORM_DATA, ...FULL_CONTACT_PREVIEW }
                  : SAMPLE_FORM_DATA),
            company_logo:
              companyLogoUrl || SAMPLE_FORM_DATA.company_logo,
          }}
          qrValue={qrValue}
          colors={resolvedColors}
          includeEmptySocialLinks
        />
      </div>
    </div>
  );
}
