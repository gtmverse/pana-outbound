/** Shared brand tokens for all React Email templates. */
import { LOGO_WHITE_WORDMARK_DATA_URI } from "./logoAssets";

const appUrl = process.env.NEXT_PUBLIC_APP_URL || "https://app.pana.space";

/** Hosted pana.space wordmark (black) — preferred for email clients. */
const LOGO_BLACK_HOSTED =
  "https://event-asset-storage.s3.us-east-1.amazonaws.com/pana-space.png";

export const BRAND = {
  primary: "#f97316",
  dark: "#0a0a0a",
  appUrl,
  /** Black wordmark for light backgrounds (BareboneLayout) */
  logoUrl: LOGO_BLACK_HOSTED,
  logoUrlHosted: LOGO_BLACK_HOSTED,
  /**
   * White wordmark for dark headers (StudioLayout).
   * Kept as data URI until a white asset is published to S3.
   */
  logoWhiteUrl: LOGO_WHITE_WORDMARK_DATA_URI,
  logoWhiteUrlHosted: LOGO_WHITE_WORDMARK_DATA_URI,
  /** Pana Olai lockup for the dark Olai welcome header. */
  olaiLogoWhiteUrl:
    "https://cdn.prod.website-files.com/69dc73ad1ce96647bfd04ccd/6accf6212017bc3648967f1c_olai-logo-dark-background-v2.avif",
  supportEmail: "support@pana.space",
  privacyUrl: "https://www.pana.space/events/privacy-policy",
  termsUrl: "https://www.pana.space/events/terms-and-conditions",
  address: "8 The Green STE 13686, Dover, DE 19901",
  companyLegalName: "Mathiverse Technologies Pvt Ltd.",
} as const;
