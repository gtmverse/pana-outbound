/**
 * Mobile store listing URLs for the Pana Outbound app.
 * Set NEXT_PUBLIC_IOS_APP_STORE_URL once the App Store listing is live.
 */
export const ANDROID_PLAY_STORE_URL =
  (typeof process !== "undefined" &&
    process.env.NEXT_PUBLIC_ANDROID_PLAY_STORE_URL?.trim()) ||
  "https://play.google.com/store/apps/details?id=com.mathiverse.panaevents";

export const IOS_APP_STORE_URL =
  (typeof process !== "undefined" &&
    process.env.NEXT_PUBLIC_IOS_APP_STORE_URL?.trim()) ||
  "";
