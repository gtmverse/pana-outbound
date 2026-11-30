import Head from "next/head";
import { MarketingNav } from "./MarketingNav";
import { MarketingHero } from "./MarketingHero";
import { MarketingLogoStrip } from "./MarketingLogoStrip";
import { MarketingFeatures } from "./MarketingFeatures";
import { MarketingHowItWorks } from "./MarketingHowItWorks";
import { MarketingTestimonials } from "./MarketingTestimonials";
import { MarketingCta } from "./MarketingCta";
import { MarketingFooter } from "./MarketingFooter";

export default function MarketingHomePage() {
  return (
    <>
      <Head>
        <title>Pana Space — Event management, landing pages & lead capture</title>
        <meta
          name="description"
          content="Plan events, build AI-powered landing pages, capture leads, and prove ROI — all in one platform."
        />
        <meta property="og:title" content="Pana Space — Event management platform" />
        <meta
          property="og:description"
          content="Plan events, build AI-powered landing pages, capture leads, and prove ROI."
        />
        <meta name="twitter:card" content="summary_large_image" />
      </Head>
      <div className="min-h-screen bg-white antialiased">
        <MarketingNav />
        <main>
          <MarketingHero />
          <MarketingLogoStrip />
          <MarketingFeatures />
          <MarketingHowItWorks />
          <MarketingTestimonials />
          <MarketingCta />
        </main>
        <MarketingFooter />
      </div>
    </>
  );
}
