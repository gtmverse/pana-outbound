import Head from "next/head";
import { BRAND_DESCRIPTION, BRAND_NAME, BRAND_TAGLINE } from "@/lib/brand";
import { MarketingNav } from "./MarketingNav";
import { MarketingHero } from "./MarketingHero";
import { MarketingFeatures } from "./MarketingFeatures";
import { MarketingHowItWorks } from "./MarketingHowItWorks";
import { MarketingCta } from "./MarketingCta";
import { MarketingFooter } from "./MarketingFooter";

export default function MarketingHomePage() {
  const title = `${BRAND_NAME} — ${BRAND_TAGLINE}`;
  return (
    <>
      <Head>
        <title>{title}</title>
        <meta name="description" content={BRAND_DESCRIPTION} />
        <meta property="og:title" content={title} />
        <meta property="og:description" content={BRAND_DESCRIPTION} />
        <meta name="twitter:card" content="summary_large_image" />
      </Head>
      <div className="card-light-scope min-h-screen bg-[#f6f7f5] text-[#111] antialiased [color-scheme:light]">
        <MarketingNav />
        <main>
          <MarketingHero />
          <MarketingHowItWorks />
          <MarketingFeatures />
          <MarketingCta />
        </main>
        <MarketingFooter />
      </div>
    </>
  );
}
