/**
 * Mobile store listing URLs for the Pana Outbound app.
 * Env vars override the defaults (e.g. for regional listings).
 */
export const ANDROID_PLAY_STORE_URL =
  (typeof process !== "undefined" &&
    process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL?.trim()) ||
  "https://play.google.com/store/apps/details?id=com.mathiverse.panaevents&hl=en_IN";

export const IOS_APP_STORE_URL =
  (typeof process !== "undefined" &&
    process.env.NEXT_PUBLIC_IOS_APP_STORE_URL?.trim()) ||
  "https://apps.apple.com/in/app/pana-events-lead-capture-app/id6764499532";
