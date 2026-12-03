import Link from "next/link";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";

export function MarketingCta() {
  return (
    <section className="bg-zinc-950 py-20 text-white sm:py-24">
      <div className="mx-auto max-w-3xl px-5 text-center sm:px-8">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">
          Let the agent find your next clients
        </h2>
        <p className="mt-4 text-base text-zinc-400">
          Enter your website and see the first prospects and emails in minutes.
        </p>
        <Link href="/signup" className="mt-8 inline-block">
          <Button size="lg" className="rounded-xl bg-white px-8 text-zinc-900 hover:bg-zinc-100">
            Get started free
            <ArrowRight className="ml-1 h-4 w-4" />
          </Button>
        </Link>
      </div>
    </section>
  );
}
