import { useState, type FormEvent } from "react";
import { useRouter } from "next/router";
import { ArrowRight, Check, Globe } from "lucide-react";
import { AgentConsoleScene, BrandBackdrop } from "@/components/brand/agent-console-mock";
import { WELCOME_CREDITS } from "@/lib/pricingPlans";

const PROMISES = ["Sends from your own mailbox", "Verified emails only", "Pay as you go"];

export function MarketingHero() {
  const router = useRouter();
  const [website, setWebsite] = useState("");

  const start = (e: FormEvent) => {
    e.preventDefault();
    const site = website.trim();
    // The website is entered again after sign-up; keep it so it can be prefilled.
    if (site && typeof window !== "undefined") {
      try {
        sessionStorage.setItem("autostart_website", site);
      } catch {
        /* storage unavailable */
      }
    }
    router.push("/signup");
  };

  return (
    <section className="px-3 pt-3 sm:px-4 sm:pt-4">
      <div className="relative mx-auto max-w-[1400px] overflow-hidden rounded-[28px] bg-[#0b1f12] text-white">
        <BrandBackdrop />
        <div className="relative mx-auto grid max-w-6xl items-center gap-14 px-6 pb-20 pt-16 sm:px-10 sm:pt-20 lg:grid-cols-[1.1fr_1fr] lg:pb-24">
          <div>
            <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/[0.06] py-1 pl-1 pr-3 text-[12px] font-medium text-white/85">
              <span className="rounded-full bg-[#c8f04a] px-2 py-0.5 font-mono text-[11px] font-semibold text-[#1d3a12]">
                {WELCOME_CREDITS}
              </span>
              free credits to start
            </span>
            <h1 className="mt-6 text-[44px] font-semibold leading-[1.02] tracking-[-0.04em] sm:text-[60px] lg:text-[68px]">
              Type your website.
              <br />
              <span className="text-[#c8f04a]">Get meetings.</span>
            </h1>
            <p className="mt-5 max-w-[520px] text-[16px] leading-relaxed text-white/75 sm:text-[17px]">
              Five AI agents learn what you sell, find the people who buy it, write each of them a personal email,
              send from your mailbox and answer the replies, around the clock.
            </p>

            <form
              onSubmit={start}
              className="mt-8 flex max-w-[520px] flex-col gap-2 rounded-2xl border border-white/10 bg-white/[0.06] p-2 backdrop-blur-md sm:flex-row"
            >
              <div className="relative flex-1">
                <Globe className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-white/45" />
                <input
                  aria-label="Your website"
                  value={website}
                  onChange={(e) => setWebsite(e.target.value)}
                  placeholder="yourcompany.com"
                  inputMode="url"
                  autoComplete="url"
                  className="h-12 w-full rounded-xl bg-transparent pl-10 pr-3 text-[15px] text-white placeholder:text-white/40 focus:outline-none"
                />
              </div>
              <button
                type="submit"
                className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-[#c8f04a] px-6 text-[15px] font-semibold text-[#14290f] shadow-[0_10px_30px_-10px_rgba(200,240,74,0.6)] transition-all hover:bg-[#d4f56a] active:scale-[0.99]"
              >
                Find my clients <ArrowRight className="h-4 w-4" />
              </button>
            </form>

            <ul className="mt-5 flex flex-wrap gap-x-5 gap-y-2 text-[13px] text-white/65">
              {PROMISES.map((p) => (
                <li key={p} className="inline-flex items-center gap-1.5">
                  <Check className="h-3.5 w-3.5 text-[#c8f04a]" strokeWidth={2.5} />
                  {p}
                </li>
              ))}
            </ul>
          </div>

          <div className="hidden justify-center lg:flex" aria-hidden="true">
            <AgentConsoleScene className="scale-110" />
          </div>
        </div>
      </div>
    </section>
  );
}
