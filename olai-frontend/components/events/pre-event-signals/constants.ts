/** Page size for signals list (matches backend PAGE_SIZE). */
export const SIGNALS_PAGE_SIZE = 10;
/** @deprecated Use SIGNALS_PAGE_SIZE */
export const VISIBLE_PREVIEW_COUNT = SIGNALS_PAGE_SIZE;
export const BLURRED_PLACEHOLDER_COUNT = 2;
export const MOCK_ENRICHMENT_CREDITS = 450;
export const DEFAULT_SCRAPE_FREQUENCY_HOURS = 24;

export const PLATFORM_LABELS: Record<string, string> = {
  linkedin: "LinkedIn",
  twitter: "X / Twitter",
};

export const SIGNAL_TYPE_META: Record<
  string,
  { label: string; className: string }
> = {
  speaker_post: {
    label: "Speaker post",
    className: "bg-purple-100 text-purple-800",
  },
  speaker_engagement: {
    label: "Engaged w/ speaker",
    className: "bg-blue-100 text-blue-800",
  },
  hashtag_post: {
    label: "Hashtag post",
    className: "bg-gray-100 text-gray-700",
  },
  comment: { label: "Comment", className: "bg-green-100 text-green-800" },
  repost: { label: "Repost", className: "bg-gray-100 text-gray-600" },
  like: { label: "Like", className: "bg-gray-100 text-gray-600" },
  event_page_rsvp: {
    label: "RSVP",
    className: "bg-amber-100 text-amber-900",
  },
  profile_mention: {
    label: "Mention",
    className: "bg-gray-100 text-gray-600",
  },
};

export const SIGNAL_TYPE_LABELS = Object.fromEntries(
  Object.entries(SIGNAL_TYPE_META).map(([k, v]) => [k, v.label]),
);

export const STATUS_FILTERS = [
  { value: "all", label: "All statuses" },
  { value: "pending", label: "Pending" },
  { value: "enriched_pending_review", label: "Enriched — pending review" },
  { value: "approved", label: "Approved" },
  { value: "dismissed", label: "Dismissed" },
];

export const PLATFORM_FILTERS = [
  { value: "all", label: "All platforms" },
  { value: "linkedin", label: "LinkedIn" },
  { value: "twitter", label: "X / Twitter" },
];

export const SIGNAL_TYPE_FILTERS = [
  { value: "all", label: "All signal types" },
  { value: "speaker_engagement", label: "Engaged w/ speaker" },
  { value: "speaker_post", label: "Speaker post" },
  { value: "hashtag_post", label: "Hashtag post" },
  { value: "comment", label: "Comment" },
  { value: "like", label: "Like" },
  { value: "repost", label: "Repost" },
];

export const ICP_FILTERS = [
  { value: "all", label: "All ICP matches" },
  { value: "strong", label: "Strong ICP match" },
  { value: "partial", label: "Partial match" },
  { value: "weak", label: "Weak / no match" },
];

export const AUTHOR_KIND_TABS = [
  { value: "person", label: "People" },
  { value: "company", label: "Companies" },
];

export function revealStorageKey(eventId: string) {
  return `pre_event_signals_revealed_${eventId}`;
}

export function creditsStorageKey(workspaceId: string) {
  return `pre_event_enrichment_credits_${workspaceId}`;
}
