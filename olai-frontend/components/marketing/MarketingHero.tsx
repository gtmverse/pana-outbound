import Link from "next/link";
import { ArrowRight, Sparkles } from "lucide-react";
import { Button } from "@/components/ui/button";

export function MarketingHero() {
  return (
    <section className="relative overflow-hidden bg-zinc-950 pb-20 pt-16 text-white sm:pb-28 sm:pt-24">
      <div className="pointer-events-none absolute -right-32 -top-32 h-96 w-96 rounded-full bg-violet-600/30 blur-3xl" />
      <div className="pointer-events-none absolute -bottom-40 -left-20 h-80 w-80 rounded-full bg-indigo-500/20 blur-3xl" />
      <div className="relative mx-auto max-w-6xl px-5 sm:px-8">
        <div className="mx-auto max-w-3xl text-center">
          <span className="inline-flex items-center gap-2 rounded-full border border-white/15 bg-white/5 px-3.5 py-1 text-[11px] font-semibold uppercase tracking-[0.18em] text-violet-200">
            <Sparkles className="h-3.5 w-3.5" />
            AI-powered event operations
          </span>
          <h1 className="mt-6 text-4xl font-semibold leading-[1.08] tracking-tight sm:text-5xl lg:text-6xl">
            Run events, capture leads, and ship landing pages — in one place
          </h1>
          <p className="mx-auto mt-5 max-w-2xl text-base leading-relaxed text-zinc-400 sm:text-lg">
            Pana Space helps marketing and event teams plan conferences, build beautiful
            registration pages with AI, and turn every booth conversation into pipeline.
          </p>
          <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
            <Link href="/login">
              <Button size="lg" className="rounded-xl bg-white px-8 text-zinc-900 hover:bg-zinc-100">
                Start free
                <ArrowRight className="ml-1 h-4 w-4" />
              </Button>
            </Link>
            <a href="#features">
              <Button
                size="lg"
                variant="outline"
                className="rounded-xl border-white/20 bg-transparent text-white hover:bg-white/10"
              >
                Explore features
              </Button>
            </a>
          </div>
        </div>
        <div className="mx-auto mt-14 max-w-4xl overflow-hidden rounded-2xl border border-white/10 bg-gradient-to-b from-white/10 to-white/5 p-1 shadow-2xl shadow-black/40">
          <div className="rounded-xl bg-zinc-900/90 p-6 sm:p-8">
            <div className="grid gap-4 sm:grid-cols-3">
              {["Events", "Landing pages", "Leads"].map((label) => (
                <div
                  key={label}
                  className="rounded-xl border border-white/10 bg-white/5 p-4 text-left"
                >
                  <p className="text-xs font-medium uppercase tracking-wide text-zinc-500">{label}</p>
                  <p className="mt-2 text-2xl font-semibold text-white">
                    {label === "Events" ? "24" : label === "Landing pages" ? "8" : "1.2k"}
                  </p>
                  <p className="mt-1 text-xs text-emerald-400">+12% this month</p>
                </div>
              ))}
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}
