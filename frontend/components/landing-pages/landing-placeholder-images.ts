/**
 * Curated Unsplash placeholders for landing block previews.
 * Saved on the section when a block is dropped — users replace via upload in the inspector.
 */

function unsplash(id: string, w = 1200): string {
  return `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${w}&q=80`;
}

export const LANDING_PLACEHOLDER_IMAGES = {
  hero: unsplash("photo-1540575467063-178a50c2df87", 1400),
  heroSplit: unsplash("photo-1492684223066-81342ee5ff30", 1200),
  boothHero: unsplash("photo-1540575467063-178a50c2df87", 1200),
  productDashboard: unsplash("photo-1551288049-bebda4e38f71", 1200),
  giveawayHero: unsplash("photo-1434493789847-2f02dc6ca35d", 1200),
  conferenceHero: unsplash("photo-1540575467063-178a50c2df87", 1400),
  saasConferenceHero: unsplash("photo-1540575467063-178a50c2df87", 1400),
  executiveDinnerHero: unsplash("photo-1517248135467-4c7edcad34c4", 1600),
  executiveDinnerPanel: unsplash("photo-1559339352-11d035aa65de", 1400),
  executiveDinnerVenue: unsplash("photo-1566073771259-6a8506099945", 1200),
  workshopTrainingHero: unsplash("photo-1551288049-bebda4e38f71", 1200),
  communityMeetupHero: unsplash("photo-1556761175-b413da4baf72", 1200),
  meetupGallery: [
    unsplash("photo-1540575467063-178a50c2df87", 600),
    unsplash("photo-1600880292203-757bb62b4baf", 600),
    unsplash("photo-1505373877841-8d25f7d46678", 600),
  ],
  speakerHeadshot: unsplash("photo-1560250097-0b93528c311a", 800),
  sessionStage: unsplash("photo-1492684223066-81342ee5ff30", 1200),
  mediaEvent: unsplash("photo-1593642632823-8f785ba67e45", 1000),
  mediaKeynote: unsplash("photo-1492684223066-81342ee5ff30", 1000),
  mediaWorkshop: unsplash("photo-1587825140708-dfaf72ae4b04", 1000),
  mediaNetworking: unsplash("photo-1593642632823-8f785ba67e45", 1000),
  venue: unsplash("photo-1486406146926-c627a92ad1ab", 1200),
  ctaBanner: unsplash("photo-1492684223066-81342ee5ff30", 1000),
  boothFloorPlan: unsplash("photo-1581091226825-a6a2a5aee158", 1200),
  prize: [
    unsplash("photo-1434493789847-2f02dc6ca35d", 600),
    unsplash("photo-1544244015-0df4b3ffc6b0", 600),
    unsplash("photo-1579586337278-3befd40fd17a", 600),
    unsplash("photo-1606220945770-b5b6c2c55bf1", 600),
    unsplash("photo-1549465220-1a8b9238cd48", 600),
  ],
  team: [
    unsplash("photo-1560250097-0b93528c311a", 400),
    unsplash("photo-1573496359142-b8d87734a5a2", 400),
    unsplash("photo-1519085362-3fd3f7c7166", 400),
    unsplash("photo-1580489944761-15a19d654956", 400),
  ],
  speaker: [
    unsplash("photo-1507003211169-0a1dd7228f2d", 400),
    unsplash("photo-1438761681033-6461ffad8d80", 400),
    unsplash("photo-1472099645785-5658abf4ff4e", 400),
    unsplash("photo-1544005313-94ddf0286df2", 400),
  ],
} as const;

export type LandingPlaceholderKey = keyof typeof LANDING_PLACEHOLDER_IMAGES;

function str(v: unknown): string {
  return v == null ? "" : String(v).trim();
}

export function placeholderImage(key: LandingPlaceholderKey, index = 0): string {
  const value = LANDING_PLACEHOLDER_IMAGES[key];
  if (Array.isArray(value)) {
    return value[Math.abs(index) % value.length] ?? value[0];
  }
  return value;
}

/** Hero / panel images: saved URL first, else placeholder (works on live pages too). */
export function resolveLandingImageUrl(
  saved: unknown,
  key: LandingPlaceholderKey,
  index = 0,
): string {
  const url = str(saved);
  if (url) return url;
  return placeholderImage(key, index);
}

/** Prize images: saved URL first, else indexed placeholder (works on live pages too). */
export function resolvePrizeImageUrl(saved: unknown, index = 0): string {
  const url = str(saved);
  if (url) return url;
  return placeholderImage("prize", index);
}

/** Editor preview: saved upload first, else placeholder. Live page: saved only. */
export function editorImageUrl(
  saved: unknown,
  key: LandingPlaceholderKey,
  options?: { index?: number; live?: boolean | null },
): string {
  const url = str(saved);
  if (url) return url;
  if (options?.live) return "";
  return placeholderImage(key, options?.index ?? 0);
}
