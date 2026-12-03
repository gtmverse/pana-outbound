import { useState, type FormEvent } from "react";
import { useRouter } from "next/router";
import { ArrowRight, Globe, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

const PIPELINE = [
  ["Learning what you sell", "done"],
  ["Figuring out who buys it", "done"],
  ["Finding those exact people", "done"],
  ["Writing each a personal email", "running"],
  ["Handling replies and booking meetings", "pending"],
] as const;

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
    <section className="relative overflow-hidden bg-zinc-950 pb-20 pt-16 text-white sm:pb-28 sm:pt-24">
      <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-amber-500/20 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -left-20 h-80 w-80 rounded-full bg-violet-600/20 blur-3xl" />
      <div className="relative mx-auto max-w-6xl px-5 sm:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-amber-200">
            <Sparkles className="h-3.5 w-3.5" />
            AI outbound agent
          </span>
          <h1 className="mt-6 text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
            Type your website. Get meetings.
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg">
            The agent learns what you sell, finds the people who buy it, writes each of them a
            personal email, sends from your mailbox and answers the replies — around the clock.
          </p>
          <form onSubmit={start} className="mx-auto mt-8 flex max-w-xl flex-col gap-2 sm:flex-row">
            <div className="relative flex-1">
              <Globe className="pointer-events-none absolute left-4 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-500" />
              <input
                aria-label="Your website"
                value={website}
                onChange={(e) => setWebsite(e.target.value)}
                placeholder="yourcompany.com"
                inputMode="url"
                className="h-12 w-full rounded-xl border border-white/15 bg-white/5 pl-10 pr-4 text-[15px] text-white placeholder:text-zinc-500 focus:border-white/40 focus:outline-none"
              />
            </div>
            <Button type="submit" size="lg" className="h-12 rounded-xl bg-white px-6 text-zinc-900 hover:bg-zinc-100">
              Find my clients
              <ArrowRight className="ml-1 h-4 w-4" />
            </Button>
          </form>
          <p className="mt-3 text-xs text-zinc-500">Pay as you go. No SDRs or email setup needed.</p>
        </div>
        <div className="mx-auto mt-14 max-w-2xl overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-white/10 to-white/5 p-1 shadow-2xl shadow-black/40">
          <ol className="space-y-3 rounded-xl bg-zinc-900/90 p-6 text-left sm:p-8">
            {PIPELINE.map(([label, state]) => (
              <li key={label} className="flex items-center gap-3 text-sm">
                <span
                  className={
                    state === "done"
                      ? "flex h-6 w-6 items-center justify-center rounded-full bg-emerald-500 text-xs font-bold text-white"
                      : state === "running"
                        ? "flex h-6 w-6 animate-pulse items-center justify-center rounded-full bg-amber-400 motion-reduce:animate-none"
                        : "flex h-6 w-6 rounded-full border-2 border-white/15"
                  }
                >
                  {state === "done" ? "✓" : null}
                </span>
                <span className={state === "pending" ? "text-zinc-500" : "text-zinc-100"}>{label}</span>
              </li>
            ))}
          </ol>
        </div>
      </div>
    </section>
  );
}
