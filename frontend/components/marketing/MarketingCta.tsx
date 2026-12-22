import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { BrandBackdrop } from "@/components/brand/agent-console-mock";
import { WELCOME_CREDITS } from "@/lib/pricingPlans";

export function MarketingCta() {
  return (
    <section className="px-3 pb-3 sm:px-4 sm:pb-4">
      <div className="relative mx-auto max-w-[1400px] overflow-hidden rounded-[28px] bg-[#0b1f12] px-6 py-20 text-center text-white sm:py-24">
        <BrandBackdrop />
        <div className="relative mx-auto max-w-2xl">
          <h2 className="text-[34px] font-semibold leading-[1.1] tracking-[-0.03em] sm:text-[48px]">
            Let the team find
            <br />
            <span className="text-[#c8f04a]">your next clients.</span>
          </h2>
          <p className="mt-4 text-[16px] text-white/70">
            Enter your website and see the first prospects and emails in minutes. {WELCOME_CREDITS} free credits to
            start.
          </p>
          <Link
            href="/signup"
            className="mt-8 inline-flex h-12 items-center gap-2 rounded-full bg-[#c8f04a] px-7 text-[15px] font-semibold text-[#14290f] shadow-[0_10px_30px_-10px_rgba(200,240,74,0.6)] transition-all hover:bg-[#d4f56a]"
          >
            Get started free <ArrowRight className="h-4 w-4" />
          </Link>
        </div>
      </div>
    </section>
  );
}
