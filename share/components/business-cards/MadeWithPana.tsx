const PRODUCT_SITES = {
  events: "https://www.pana.space/events",
  olai: "https://panaolai.com",
} as const;

/** "Made with Pana" badge under a public business card; links to the product the card was made in. */
export default function MadeWithPana({ product }: { product: keyof typeof PRODUCT_SITES }) {
  const href = `${PRODUCT_SITES[product]}?utm_source=business_card&utm_medium=made_with_pana`;
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      className="mt-5 inline-flex items-center gap-1.5 rounded-full border border-black/5 bg-white/70 px-3 py-1.5 text-xs text-gray-500 no-underline shadow-sm backdrop-blur transition-colors hover:bg-white hover:text-gray-700"
    >
      <img src="/images/pana-space-icon.svg" alt="" aria-hidden="true" className="h-3.5 w-3.5" />
      <span>
        Made with <span className="font-semibold text-gray-800">Pana</span>
      </span>
    </a>
  );
}
