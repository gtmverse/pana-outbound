import { BusinessCard, BusinessCardTemplate, CardColors, ContentAlignment } from "./types";
import BusinessCardPreview from "./BusinessCardPreview";
import { getTemplateComponent } from "./templates";
import { JSON_TEMPLATE_SAMPLE_SOURCE } from "./templates/JsonCardTemplate";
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
import useSWR from "swr";
import { getPlanSegmentFromMe } from "@/lib/authConfig";
import { brandSampleCard, resolveCardLogo, type CardBrandSegment } from "@/lib/cardBrandLogo";
import { cn } from "@/lib/utils";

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

const GALLERY_FORM_DATA: BusinessCard = {
  full_name: "Alex Rivera",
  designation: "Senior Product Designer",
  company_name: "Mathiverse Corp",
  company_logo: "",
  phone_country_code: "+1",
  phone_number: "555-0123",
  work_email: "",
  website: "https://calendly.com/alex",
  address: "",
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

/** Sample person and details for a layout, so a template can be previewed filled in. */
export function sampleFormForTemplate(templateId: string): BusinessCard {
  const jsonSource = JSON_TEMPLATE_SAMPLE_SOURCE[templateId];
  if (jsonSource) return sampleFormForTemplate(jsonSource);
  const studioPreview =
    STUDIO_CARD_PREVIEWS[templateId] ||
    PROFILE_SET_PREVIEWS[templateId] ||
    EDITORIAL_CARD_PREVIEWS[templateId] ||
    NEXT_CARD_PREVIEWS[templateId];
  if (studioPreview) return { ...SAMPLE_FORM_DATA, ...studioPreview };
  if (templateId === "template-26") return { ...SAMPLE_FORM_DATA, ...EVENT_CONNECT_PREVIEW };
  if (templateId === "template-15") return { ...SAMPLE_FORM_DATA, ...FULL_CONTACT_PREVIEW };
  return { ...SAMPLE_FORM_DATA };
}

interface TemplateThumbnailProps {
  template: BusinessCardTemplate;
  colors?: CardColors;
  companyLogoUrl?: string;
  /**
   * Render exactly what the editor canvas shows for this card (same preview
   * component and props), so a picked template matches its thumbnail.
   */
  preview?: {
    form: BusinessCard;
    colors: CardColors;
    bannerImageUrl?: string;
    contentAlignment?: ContentAlignment;
    hideQr?: boolean;
  } | null;
  className?: string;
  size?: "md" | "sm" | "lg" | "listing";
}

const PORTRAIT_CARD_W = 380;
const GALLERY_W = 196;
const GALLERY_MAX_H = 396;
const GALLERY_CARD_H = Math.round((GALLERY_MAX_H * PORTRAIT_CARD_W) / GALLERY_W);

const THUMBNAIL = {
  landscape: {
    lg: { w: 266, h: 168 },
    listing: { w: 168, h: 106 },
    md: { w: 144, h: 91 },
    sm: { w: 88, h: 56 },
  },
  portrait: {
    lg: { w: GALLERY_W, h: GALLERY_MAX_H },
    listing: { w: 174, h: 268 },
    md: { w: 91, h: 144 },
    sm: { w: 58, h: 90 },
  },
};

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
  "template-58": 700,
  "template-59": 700,
  "template-60": 700,
  "template-61": 700,
  "template-62": 700,
  "template-63": 700,
  "template-64": 700,
  "template-65": 700,
  "template-66": 700,
  "template-67": 700,
  "template-68": 700,
  "template-69": 700,
  "template-70": 1000,
  "template-71": 960,
  "template-72": 1000,
  "template-73": 1090,
  default: 640,
};

export default function TemplateThumbnail({
  template,
  colors,
  companyLogoUrl,
  preview,
  className = "",
  size = "md",
}: TemplateThumbnailProps) {
  const resolvedColors =
    preview?.colors ||
    colors ||
    TEMPLATE_DEFAULT_COLORS[template.id] ||
    DEFAULT_COLORS;
  const isPortrait = template.orientation === "portrait";
  const dims = isPortrait ? THUMBNAIL.portrait[size] : THUMBNAIL.landscape[size];
  const cardW = isPortrait ? PORTRAIT_CARD_W : 600;
  const cardH = isPortrait
    ? (PORTRAIT_CARD_H[template.id] ?? PORTRAIT_CARD_H.default)
    : 380;
  const isGallery = size === "lg" && isPortrait;
  const focusBottom = template.id === "template-14" && size !== "lg";
  const fillWidth =
    isGallery || focusBottom || (size === "listing" && isPortrait);
  const innerH = isGallery ? GALLERY_CARD_H : cardH;
  const scale = fillWidth
    ? dims.w / cardW
    : Math.min(dims.w / cardW, dims.h / cardH);
  const translateY = focusBottom
    ? Math.min(0, dims.h - cardH * scale)
    : 0;

  const TemplateComponent = getTemplateComponent(template.id);
  const qrValue = useQrValueForCard("preview");
  // Samples carry our brand (Pana Outbound / Pana Olai), not fictional companies.
  const { data: me } = useSWR("user-profile", null);
  const segment: CardBrandSegment = me ? getPlanSegmentFromMe(me) : "team";
  const studioPreview =
    STUDIO_CARD_PREVIEWS[template.id] ||
    PROFILE_SET_PREVIEWS[template.id] ||
    EDITORIAL_CARD_PREVIEWS[template.id] ||
    NEXT_CARD_PREVIEWS[template.id];
  const sample = studioPreview
    ? { ...SAMPLE_FORM_DATA, ...studioPreview }
    : template.id === "template-26"
      ? { ...SAMPLE_FORM_DATA, ...EVENT_CONNECT_PREVIEW }
      : template.id === "template-15"
        ? { ...SAMPLE_FORM_DATA, ...FULL_CONTACT_PREVIEW }
        : isGallery
        ? GALLERY_FORM_DATA
        : SAMPLE_FORM_DATA;
  const brandedSample = brandSampleCard(sample, segment);

  return (
    <div
      className={cn("card-light-scope relative overflow-hidden rounded-2xl pointer-events-none select-none", className)}
      style={{
        width: dims.w,
        height: dims.h,
        backgroundColor: resolvedColors.background || "#FFFFFF",
      }}
    >
      <div
        className={cn(
          "pointer-events-none select-none",
          isGallery && "[&>*]:!flex [&>*]:!h-full [&>*]:!max-h-full [&>*]:!min-h-0 [&>*]:!flex-col [&>*]:!overflow-hidden"
        )}
        style={{
          width: cardW,
          height: innerH,
          transform: `translateY(${translateY}px) scale(${scale})`,
          transformOrigin: "top left",
        }}
      >
        {preview ? (
          <BusinessCardPreview
            id={String(preview.form.id || `thumb-${template.id}`)}
            form={preview.form}
            template={template}
            colors={preview.colors}
            bannerImageUrl={preview.bannerImageUrl}
            contentAlignment={preview.contentAlignment}
            canvasOnly
            hideQr={preview.hideQr}
            requireCardActions={segment === "individual"}
          />
        ) : (
          <TemplateComponent
            form={{
              ...brandedSample,
              company_logo: resolveCardLogo(companyLogoUrl, segment),
            }}
            qrValue={qrValue}
            colors={resolvedColors}
          />
        )}
      </div>
    </div>
  );
}
