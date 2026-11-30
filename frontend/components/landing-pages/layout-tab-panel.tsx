import { Check } from "lucide-react";

import { cn } from "@/lib/utils";
import type { LandingSection } from "./landing-section-registry";
import {
  getBlockLayouts,
  layoutChangePatch,
  resolveLayoutId,
} from "./block-catalog";
import { isSplitHeroLayout } from "./landing-hero-helpers";

type LayoutWireframeProps = {
  type: string;
  layoutId: string;
  selected: boolean;
};

function LayoutWireframe({ type, layoutId, selected }: LayoutWireframeProps) {
  const bar = selected ? "bg-orange-400" : "bg-zinc-300";
  const fill = selected ? "bg-orange-50" : "bg-zinc-100";
  const stroke = selected ? "border-orange-200" : "border-zinc-200";
  const accent = selected ? "bg-orange-500" : "bg-zinc-400";

  if (type === "hero") {
    if (layoutId === "aurora_spotlight") {
      return (
        <div className="relative h-full min-h-[72px] overflow-hidden rounded-lg bg-[#07060d]">
          <div className="absolute -left-3 -top-4 h-12 w-14 rounded-full bg-indigo-500/70 blur-lg" />
          <div className="absolute -right-3 -top-2 h-10 w-12 rounded-full bg-fuchsia-500/60 blur-lg" />
          <div className="relative flex h-full flex-col items-center justify-center gap-1 px-2">
            <div className="h-1.5 w-3/5 rounded-sm bg-white/90" />
            <div className="h-1 w-2/5 rounded-sm bg-white/45" />
            <div className={cn("mt-0.5 h-2 w-5 rounded-full", accent)} />
            <div className="mt-1 grid w-4/5 grid-cols-3 divide-x divide-white/10 rounded-sm border border-white/15 bg-white/5">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-1.5" />
              ))}
            </div>
          </div>
        </div>
      );
    }
    if (layoutId === "editorial_split") {
      return (
        <div className={cn("flex h-full min-h-[72px] items-center gap-2 overflow-hidden rounded-lg border p-1.5", stroke, "bg-[#faf7f2]")}>
          <div className="flex flex-1 flex-col gap-1 pl-0.5">
            <div className={cn("h-0.5 w-3 rounded-sm", accent)} />
            <div className="h-2 w-full rounded-sm bg-zinc-800" />
            <div className="h-2 w-3/4 rounded-sm bg-zinc-800" />
            <div className={cn("mt-0.5 h-2 w-5 rounded-full", accent)} />
          </div>
          <div className="relative h-full w-9">
            <div className={cn("absolute bottom-0 right-0 h-4/5 w-4/5 rounded-md opacity-30", accent)} />
            <div className="absolute left-0 top-0 h-[90%] w-[85%] rounded-md bg-zinc-400" />
            <div className="absolute -left-0.5 bottom-1 h-3 w-3 rounded-sm bg-white shadow" />
          </div>
        </div>
      );
    }
    if (layoutId === "bento_showcase") {
      return (
        <div className={cn("flex h-full min-h-[72px] flex-col gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-zinc-100")}>
          <div className="flex items-end justify-between gap-2">
            <div className="h-1.5 w-1/2 rounded-sm bg-zinc-800" />
            <div className={cn("h-1.5 w-4 rounded-sm", accent)} />
          </div>
          <div className="grid flex-1 grid-cols-4 grid-rows-2 gap-0.5">
            <div className="col-span-2 row-span-2 rounded-sm bg-zinc-400" />
            <div className={cn("rounded-sm", accent)} />
            <div className="rounded-sm bg-zinc-900" />
            <div className="col-span-2 rounded-sm border border-zinc-200 bg-white" />
          </div>
        </div>
      );
    }
    if (layoutId === "split_image_right") {
      return (
        <div className={cn("flex h-full min-h-[72px] gap-1.5 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className={cn("flex flex-1 flex-col justify-center gap-1 p-1", fill)}>
            <div className={cn("h-1.5 w-4/5 rounded-sm", bar)} />
            <div className={cn("h-1 w-1/2 rounded-sm opacity-70", bar)} />
            <div className="mt-0.5 flex gap-1">
              <div className={cn("h-2 w-4 rounded-sm", accent)} />
              <div className="h-2 w-4 rounded-sm border border-zinc-300" />
            </div>
          </div>
          <div className={cn("w-8 rounded-md", bar, "opacity-50")} />
        </div>
      );
    }
    if (layoutId === "full_bleed_image") {
      return (
        <div className="relative h-full min-h-[72px] overflow-hidden rounded-lg bg-gradient-to-br from-zinc-600 to-zinc-800">
          <div className="absolute inset-0 bg-black/25" />
          <div className="absolute inset-x-2.5 bottom-2.5 space-y-1">
            <div className="h-1.5 w-2/3 rounded-sm bg-white/90" />
            <div className="h-1 w-1/2 rounded-sm bg-white/55" />
            <div className={cn("mt-1 h-2 w-5 rounded-sm", accent)} />
          </div>
        </div>
      );
    }
    if (layoutId === "meeting_accelerator" || layoutId === "booth_traffic") {
      const green = layoutId === "booth_traffic";
      return (
        <div
          className={cn(
            "flex h-full min-h-[72px] gap-1.5 overflow-hidden rounded-lg border p-1.5",
            green ? "border-emerald-900/60 bg-[#0A1A1A]" : "border-zinc-800 bg-[#000D21]",
          )}
        >
          <div className="flex flex-1 flex-col justify-center gap-1 p-1">
            <div className={cn("h-1 w-6 rounded-full", green ? "bg-emerald-400/80" : "bg-white/25")} />
            <div className="h-1.5 w-4/5 rounded-sm bg-white/85" />
            <div className="h-1 w-1/2 rounded-sm bg-white/35" />
            <div className="mt-0.5 flex gap-1">
              <div className={cn("h-2 w-4 rounded-sm", green ? "bg-emerald-500" : accent)} />
              <div className="h-2 w-4 rounded-sm border border-white/25" />
            </div>
          </div>
          <div className="w-8 rounded-md bg-white/15" />
        </div>
      );
    }
    if (layoutId === "centered_gradient" || layoutId === "minimal_headline") {
      return (
        <div className={cn("flex h-full min-h-[72px] flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border p-2", stroke, fill)}>
          <div className={cn("h-1.5 w-3/5 rounded-sm", bar)} />
          <div className={cn("h-1 w-2/5 rounded-sm opacity-70", bar)} />
          <div className={cn("mt-1 h-2 w-5 rounded-sm", accent)} />
        </div>
      );
    }
    if (layoutId === "speaker_spotlight") {
      return (
        <div className={cn("flex h-14 gap-1 rounded border p-1", stroke, "border-violet-100 bg-[#FAFAFA]")}>
          <div className="flex flex-1 flex-col justify-center gap-0.5 p-1">
            <div className="h-1 w-3 rounded-sm bg-violet-500/80" />
            <div className={cn("h-1 w-3/4 rounded-sm", bar)} />
            <div className="h-1 w-4 rounded-sm bg-violet-500/70" />
          </div>
          <div className="w-5 rounded-sm bg-gradient-to-br from-violet-200 to-violet-100" />
        </div>
      );
    }
    if (layoutId === "product_launch_hub") {
      return (
        <div className={cn("flex h-14 gap-1 rounded border p-1", stroke, "border-orange-100 bg-[#FBF9F7]")}>
          <div className="flex flex-1 flex-col justify-center gap-0.5 p-1">
            <div className="h-1 w-3 rounded-sm bg-orange-400/80" />
            <div className={cn("h-1 w-3/4 rounded-sm", bar)} />
            <div className="flex gap-0.5">
              <div className="h-1 w-2 rounded-sm bg-orange-500/80" />
              <div className="h-1 w-2 rounded-sm border border-orange-300" />
            </div>
          </div>
          <div className="w-5 rounded-sm bg-orange-100" />
        </div>
      );
    }
    if (layoutId === "giveaway_focused") {
      return (
        <div className={cn("flex h-14 gap-1 rounded border p-1", stroke, "border-pink-100 bg-[#FFF0F5]")}>
          <div className="flex flex-1 flex-col justify-center gap-0.5 p-1">
            <div className="h-1 w-3 rounded-sm bg-pink-500/80" />
            <div className={cn("h-1 w-3/4 rounded-sm", bar)} />
            <div className="flex gap-0.5">
              <div className="h-1 w-2 rounded-sm bg-pink-500/80" />
              <div className="h-1 w-2 rounded-sm border border-pink-300" />
            </div>
          </div>
          <div className="w-5 rounded-sm bg-pink-100" />
        </div>
      );
    }
    if (layoutId === "conference_summit") {
      return (
        <div className={cn("flex h-14 gap-1 rounded border p-1", stroke, "border-zinc-800 bg-[#0A0A12]")}>
          <div className="flex flex-1 flex-col justify-center gap-0.5 p-1">
            <div className={cn("h-1 w-3/4 rounded-sm bg-white/90")} />
            <div className="h-0.5 w-1/2 rounded-sm bg-white/40" />
            <div className="h-1 w-2 rounded-sm bg-indigo-500/90" />
          </div>
          <div className="w-5 rounded-sm bg-indigo-900/60" />
        </div>
      );
    }
    if (layoutId === "executive_dinner") {
      return (
        <div className={cn("relative h-14 overflow-hidden rounded border", stroke, "border-green-900 bg-[#0D2818]")}>
          <div className="absolute inset-0 bg-gradient-to-r from-[#0D2818] via-[#1B4332]/80 to-transparent" />
          <div className="relative flex h-full flex-col justify-end gap-0.5 p-2">
            <div className="h-1 w-2/3 rounded-sm bg-white/90" />
            <div className="h-0.5 w-1/2 rounded-sm bg-white/40" />
            <div className="h-1 w-3 rounded-sm bg-green-600/90" />
          </div>
        </div>
      );
    }
    if (layoutId === "workshop_training") {
      return (
        <div className={cn("flex h-14 gap-1 rounded border p-1", stroke, "border-blue-200 bg-[#F0F7FF]")}>
          <div className="flex flex-1 flex-col justify-center gap-0.5 p-1">
            <div className="h-1 w-3/4 rounded-sm bg-zinc-800/90" />
            <div className="h-0.5 w-1/2 rounded-sm bg-zinc-500/50" />
            <div className="flex gap-0.5">
              <div className="h-1 w-2 rounded-sm bg-blue-600/90" />
              <div className="h-1 w-2 rounded-sm border border-blue-400/80" />
            </div>
          </div>
          <div className="w-5 rounded-sm bg-blue-200/80" />
        </div>
      );
    }
    if (layoutId === "community_meetup") {
      return (
        <div className={cn("flex h-14 gap-1 rounded border p-1", stroke, "border-orange-200 bg-[#FFF5F2]")}>
          <div className="flex flex-1 flex-col justify-center gap-0.5 p-1">
            <div className="h-1 w-3/4 rounded-sm bg-zinc-800/90" />
            <div className="h-0.5 w-1/2 rounded-sm bg-zinc-500/50" />
            <div className="h-1 w-3 rounded-sm bg-orange-500/90" />
          </div>
          <div className="w-5 rounded-sm bg-orange-200/80" />
        </div>
      );
    }
    if (layoutId === "saas_conference") {
      return (
        <div className={cn("relative h-14 overflow-hidden rounded border", stroke, "border-violet-900 bg-[#0A0618]")}>
          <div className="absolute inset-0 bg-gradient-to-t from-black/70 to-violet-900/40" />
          <div className="relative flex h-full flex-col items-center justify-end gap-0.5 p-1.5">
            <div className="h-0.5 w-2 rounded-full bg-violet-400/80" />
            <div className="h-1 w-2/3 rounded-sm bg-white/90" />
            <div className="mt-0.5 h-1 w-full rounded-sm bg-black/40" />
          </div>
        </div>
      );
    }
    if (layoutId === "minimal_headline") {
      return (
        <div className={cn("flex h-14 items-center justify-center rounded border", stroke, fill)}>
          <div className={cn("h-1 w-2/3 rounded-sm", bar)} />
        </div>
      );
    }
    return (
      <div className={cn("flex h-14 flex-col items-center justify-end gap-0.5 rounded border p-2", stroke, fill)}>
        <div className={cn("h-1 w-3/4 rounded-sm", bar)} />
        <div className={cn("h-0.5 w-1/2 rounded-sm opacity-60", bar)} />
      </div>
    );
  }

  if (type === "site_navigation") {
    const page = (
      <div className="flex flex-1 flex-col justify-center gap-1 bg-zinc-50 px-3">
        <div className="h-1.5 w-3/5 rounded-sm bg-zinc-300" />
        <div className="h-1 w-2/5 rounded-sm bg-zinc-200" />
      </div>
    );
    const links = (n = 3, tone = "bg-white/50") => (
      <div className="flex items-center gap-1">
        {Array.from({ length: n }).map((_, i) => (
          <div key={i} className={cn("h-1 w-2.5 rounded-sm", tone)} />
        ))}
      </div>
    );
    if (layoutId === "floating_capsule") {
      return (
        <div className="flex h-full min-h-[72px] flex-col overflow-hidden rounded-lg border border-zinc-200 bg-zinc-50 p-1.5">
          <div className="flex h-6 items-center justify-between rounded-full bg-zinc-950 px-2 shadow-md">
            <div className="h-1.5 w-4 rounded-sm bg-white/90" />
            {links(3, "bg-white/45")}
            <div className={cn("h-3.5 w-5 rounded-full", accent)} />
          </div>
          {page}
        </div>
      );
    }
    if (layoutId === "logo_left_links_right" || layoutId === "plain_minimal") {
      const plain = layoutId === "plain_minimal";
      return (
        <div className="flex h-full min-h-[72px] flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white">
          <div className={cn("flex h-7 items-center justify-between px-2.5", plain ? "bg-zinc-50" : "border-b border-zinc-100 bg-zinc-950")}>
            <div className={cn("h-1.5 w-5 rounded-sm", plain ? "bg-zinc-800" : "bg-white/90")} />
            <div className="flex items-center gap-1.5">
              {links(3, plain ? "bg-zinc-400" : "bg-white/45")}
              {plain ? <div className={cn("h-1 w-3 rounded-sm", accent)} /> : <div className={cn("h-2.5 w-5 rounded-sm", accent)} />}
            </div>
          </div>
          {page}
        </div>
      );
    }
    if (layoutId === "logo_centered") {
      return (
        <div className="flex h-full min-h-[72px] flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white">
          <div className="grid h-7 grid-cols-[1fr_auto_1fr] items-center gap-1 border-b border-zinc-100 bg-zinc-950 px-2">
            {links(2, "bg-white/45")}
            <div className="h-2 w-6 rounded-sm bg-white/90" />
            <div className="flex items-center justify-end gap-1">
              {links(1, "bg-white/45")}
              <div className={cn("h-2.5 w-4 rounded-sm", accent)} />
            </div>
          </div>
          {page}
        </div>
      );
    }
    if (layoutId === "stacked_centered") {
      return (
        <div className="flex h-full min-h-[72px] flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white">
          <div className="flex flex-col items-center gap-1 border-b border-zinc-100 bg-zinc-950 px-2 py-1">
            <div className="h-2 w-8 rounded-sm bg-white/90" />
            <div className="w-full border-t border-white/10 pt-1">
              <div className="flex justify-center">{links(4, "bg-white/45")}</div>
            </div>
          </div>
          {page}
        </div>
      );
    }
    if (layoutId === "transparent_over_hero") {
      return (
        <div className="relative h-full min-h-[72px] overflow-hidden rounded-lg bg-gradient-to-br from-[#0b1220] via-[#152238] to-[#1e293b]">
          <div className="absolute inset-x-0 top-0 flex h-7 items-center justify-between border-b border-white/10 bg-white/10 px-2.5 backdrop-blur-sm">
            <div className="h-1.5 w-5 rounded-sm bg-white/90" />
            <div className="flex items-center gap-1">
              <div className="h-1 w-2.5 rounded-sm bg-white/55" />
              <div className="h-1 w-2.5 rounded-sm bg-white/55" />
              <div className="h-1 w-2.5 rounded-sm bg-white/55" />
            </div>
            <div className={cn("h-2.5 w-5 rounded-sm", accent)} />
          </div>
          <div className="absolute inset-x-3 bottom-3 space-y-1">
            <div className="h-1.5 w-2/3 rounded-sm bg-white/35" />
            <div className="h-1 w-1/2 rounded-sm bg-white/20" />
          </div>
        </div>
      );
    }
    return (
      <div className="flex h-full min-h-[72px] flex-col overflow-hidden rounded-lg border border-zinc-200 bg-white">
        <div className="flex h-7 items-center justify-between border-b border-zinc-100 bg-zinc-950 px-2.5">
          <div className="h-1.5 w-5 rounded-sm bg-white/90" />
          <div className="flex items-center gap-1">
            <div className="h-1 w-2.5 rounded-sm bg-white/45" />
            <div className="h-1 w-2.5 rounded-sm bg-white/45" />
            <div className="h-1 w-2.5 rounded-sm bg-white/45" />
          </div>
          <div className={cn("h-2.5 w-5 rounded-sm", accent)} />
        </div>
        <div className="flex flex-1 flex-col justify-center gap-1 bg-zinc-50 px-3">
          <div className="h-1.5 w-3/5 rounded-sm bg-zinc-300" />
          <div className="h-1 w-2/5 rounded-sm bg-zinc-200" />
        </div>
      </div>
    );
  }

  if (type === "cta_banner") {
    if (layoutId === "split_image") {
      return (
        <div className={cn("flex h-14 gap-1 rounded border p-1", stroke)}>
          <div className={cn("flex flex-1 flex-col justify-center gap-0.5 p-1", fill)}>
            <div className={cn("h-1 w-3/4 rounded-sm", bar)} />
            <div className={cn("h-1.5 w-4 rounded-sm", bar, "opacity-60")} />
          </div>
          <div className={cn("w-5 rounded-sm", bar, "opacity-30")} />
        </div>
      );
    }
    if (layoutId === "minimal_centered") {
      return (
        <div className={cn("flex h-14 flex-col items-center justify-center gap-1 rounded border", stroke, fill)}>
          <div className={cn("h-1 w-2/3 rounded-sm", bar)} />
          <div className={cn("h-0.5 w-1/3 rounded-sm opacity-50", bar)} />
        </div>
      );
    }
    if (layoutId === "dual_action_cards") {
      return (
        <div className={cn("grid h-14 grid-cols-2 gap-1 rounded border p-1", stroke, "border-violet-100 bg-violet-50/40")}>
          {[0, 1].map((i) => (
            <div key={i} className={cn("flex flex-col justify-end gap-0.5 rounded-sm bg-white p-1", fill)}>
              <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-50")} />
              <div className={cn("h-1 w-3 rounded-sm", i === 0 ? "bg-violet-500/80" : "border border-violet-300 bg-white")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "countdown_register") {
      return (
        <div className={cn("flex h-14 items-center justify-between rounded border px-2", stroke, "border-indigo-300 bg-indigo-500")}>
          <div className="flex gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-3 w-2 rounded-sm bg-white/30" />
            ))}
          </div>
          <div className="h-2 w-5 rounded-sm bg-indigo-900/50" />
        </div>
      );
    }
    if (layoutId === "limited_seats_band") {
      return (
        <div className={cn("flex h-14 items-center justify-between rounded border px-2", stroke, "border-blue-300 bg-blue-600")}>
          <div className="flex flex-col gap-0.5">
            <div className="h-0.5 w-8 rounded-sm bg-white/90" />
            <div className="h-0.5 w-6 rounded-sm bg-white/50" />
          </div>
          <div className="h-2 w-5 rounded-sm bg-white" />
        </div>
      );
    }
    return (
      <div className={cn("flex h-14 flex-col items-center justify-center gap-1 rounded border", stroke, bar, "opacity-20")}>
        <div className={cn("h-1 w-2/3 rounded-sm", selected ? "bg-indigo-500" : "bg-zinc-500")} />
        <div className={cn("h-1.5 w-5 rounded-sm", selected ? "bg-indigo-400" : "bg-zinc-400")} />
      </div>
    );
  }

  if (type === "trusted_by") {
    if (layoutId === "logo_loop") {
      return (
        <div className={cn("flex h-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg border py-2", stroke, "bg-white")}>
          <div className={cn("h-1 w-1/3 rounded-sm opacity-50", bar)} />
          <div className="relative w-full overflow-hidden">
            <div className="flex w-[165%] -translate-x-[20%] items-center gap-1">
              {[0, 1, 2, 3, 4, 5, 6].map((i) => (
                <div key={i} className={cn("h-3 w-7 shrink-0 rounded-sm", fill)} />
              ))}
            </div>
            <div className="pointer-events-none absolute inset-y-0 left-0 w-6 bg-gradient-to-r from-white to-transparent" />
            <div className="pointer-events-none absolute inset-y-0 right-0 w-6 bg-gradient-to-l from-white to-transparent" />
          </div>
          <div className="flex items-center gap-0.5">
            <div className={cn("h-px w-4", selected ? "bg-orange-400" : "bg-zinc-300")} />
            <div
              className={cn(
                "h-1.5 w-1.5 rotate-45 border-r border-t",
                selected ? "border-orange-400" : "border-zinc-400",
              )}
            />
          </div>
        </div>
      );
    }
    if (layoutId === "logo_grid") {
      return (
        <div className={cn("grid h-full grid-cols-3 grid-rows-2 gap-1 overflow-hidden rounded-lg border p-2", stroke, "bg-white")}>
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <div key={i} className={cn("flex min-h-0 items-center justify-center rounded-md", fill)}>
              <div className={cn("h-1 w-4 rounded-sm", bar, "opacity-50")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "quote_plus_logos") {
      return (
        <div className={cn("flex h-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg border px-3 py-2", stroke, "bg-white")}>
          <div className={cn("h-1.5 w-4/5 rounded-sm", bar)} />
          <div className={cn("h-1 w-2/3 rounded-sm opacity-50", bar)} />
          <div className="mt-0.5 flex w-full items-center justify-center gap-1.5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={cn("h-2.5 flex-1 rounded-sm", fill)} />
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "sponsor_grid") {
      return (
        <div className={cn("grid h-full grid-cols-4 gap-1 overflow-hidden rounded-lg border p-2", stroke, fill)}>
          {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
            <div key={i} className={cn("rounded-sm bg-white", bar, "opacity-25")} />
          ))}
        </div>
      );
    }
    if (layoutId === "sponsor_tiers") {
      return (
        <div className={cn("flex h-full flex-col justify-center gap-1.5 overflow-hidden rounded-lg border p-2", stroke, "bg-white")}>
          <div className={cn("h-1 w-1/3 self-center rounded-sm opacity-50", bar)} />
          <div className="flex gap-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className={cn("h-3 flex-1 rounded-sm", fill)} />
            ))}
          </div>
          <div className={cn("h-1 w-1/4 self-center rounded-sm opacity-40", bar)} />
          <div className="flex gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={cn("h-3 flex-1 rounded-sm", fill)} />
            ))}
          </div>
        </div>
      );
    }
    return (
      <div className={cn("flex h-full flex-col items-center justify-center gap-2 overflow-hidden rounded-lg border px-3 py-2", stroke, "bg-white")}>
        <div className={cn("h-1 w-1/2 rounded-sm opacity-50", bar)} />
        <div className="flex w-full items-center justify-center gap-1.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className={cn("h-3 flex-1 rounded-sm", fill)} />
          ))}
        </div>
      </div>
    );
  }

  if (type === "why_meet_us") {
    if (layoutId === "icon_grid") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={cn("flex min-h-0 flex-col items-center justify-center gap-0.5 rounded-md p-1", fill)}>
              <div className={cn("h-2.5 w-2.5 rounded-md", bar, "opacity-70")} />
              <div className={cn("h-0.5 w-6 rounded-sm", bar, "opacity-40")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "two_column") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1.5 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="flex flex-col justify-center gap-1 px-1">
            <div className={cn("h-1.5 w-3/4 rounded-sm", bar)} />
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-35")} />
            <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-25")} />
          </div>
          <div className="flex flex-col justify-center gap-1 rounded-md p-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-1">
                <div className={cn("h-2 w-2 shrink-0 rounded-sm", bar, "opacity-60")} />
                <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-30")} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "stats_plus_copy") {
      return (
        <div className={cn("flex h-full items-center justify-center gap-1.5 overflow-hidden rounded-lg border px-2 py-2", stroke, "bg-white")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn("flex h-full min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-md", fill)}>
              <div className={cn("h-2 w-5 rounded-sm", bar, "opacity-70")} />
              <div className={cn("h-0.5 w-4 rounded-sm", bar, "opacity-35")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "experience_panels") {
      return (
        <div className={cn("grid h-14 grid-cols-2 gap-1 rounded border p-1", stroke, "border-emerald-200 bg-emerald-50/50")}>
          <div className={cn("flex flex-col justify-center gap-0.5 rounded-sm bg-white p-1", fill)}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-0.5">
                <div className="h-1 w-1 rounded-sm bg-emerald-500" />
                <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-30")} />
              </div>
            ))}
          </div>
          <div className={cn("flex flex-col justify-center gap-0.5 rounded-sm bg-white p-1", fill)}>
            {[0, 1].map((i) => (
              <div key={i} className="flex items-center gap-0.5">
                <div className="h-1 w-2 rounded-sm bg-emerald-500/80" />
                <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-30")} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "session_about") {
      return (
        <div className={cn("grid h-14 grid-cols-2 gap-1 rounded border p-1", stroke, fill)}>
          <div className={cn("flex flex-col justify-center gap-0.5 p-1", fill)}>
            <div className={cn("h-0.5 w-2/3 rounded-sm", bar)} />
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-0.5">
                <div className="h-1 w-1 rounded-full bg-violet-500/70" />
                <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-30")} />
              </div>
            ))}
          </div>
          <div className={cn("rounded-sm", bar, "opacity-25")} />
        </div>
      );
    }
    if (layoutId === "how_to_win") {
      return (
        <div className={cn("flex h-full flex-col items-center justify-center gap-1.5 overflow-hidden rounded-lg border px-3 py-2", stroke, "border-pink-100 bg-[#FFF0F5]")}>
          <div className="flex gap-2">
            {[1, 2, 3].map((n) => (
              <div key={n} className="flex flex-col items-center gap-0.5">
                <div className="flex h-4 w-4 items-center justify-center rounded-full bg-white text-[7px] font-bold text-pink-700 shadow-sm">
                  {n}
                </div>
                <div className={cn("h-0.5 w-4 rounded-sm", bar, "opacity-30")} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "community_stats") {
      return (
        <div className={cn("flex h-14 flex-col items-center justify-center gap-1 rounded border p-1", stroke, "bg-zinc-100")}>
          <div className="h-0.5 w-1/2 rounded-sm bg-indigo-400/70" />
          <div className="flex gap-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex flex-col items-center gap-0.5">
                <div className="h-1 w-2 rounded-sm bg-indigo-500/70" />
                <div className={cn("h-0.5 w-2 rounded-sm", bar, "opacity-30")} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "awards_grid") {
      return (
        <div className={cn("grid h-14 grid-cols-4 gap-0.5 rounded border p-1", stroke, "bg-zinc-100")}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={cn("flex flex-col items-center justify-center gap-0.5 rounded-sm bg-white p-0.5", fill)}>
              <div className="h-1.5 w-1.5 rounded-sm bg-indigo-400/70" />
              <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-30")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "topic_checklist") {
      return (
        <div className={cn("grid h-14 grid-cols-2 gap-0.5 rounded border p-1", stroke, fill)}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-0.5 px-0.5">
              <div className="h-1.5 w-1.5 shrink-0 rounded-full bg-green-600/80" />
              <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-35")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "learn_cards") {
      return (
        <div className={cn("grid h-14 grid-cols-2 gap-0.5 rounded border p-1", stroke, "bg-blue-50")}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-0.5 rounded-sm bg-blue-100/80 px-0.5">
              <div className="h-1.5 w-1.5 shrink-0 rounded-full bg-blue-600/80" />
              <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-35")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "impact_stats") {
      return (
        <div className={cn("flex h-14 flex-col items-center justify-center gap-1 rounded border p-1", stroke, fill)}>
          <div className="h-0.5 w-1/2 rounded-sm bg-blue-500/70" />
          <div className="flex gap-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col items-center gap-0.5">
                <div className="h-1 w-2 rounded-sm bg-blue-600/70" />
                <div className={cn("h-0.5 w-2 rounded-sm", bar, "opacity-30")} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "audience_row") {
      return (
        <div className={cn("flex h-14 flex-col justify-center gap-1 rounded border p-1", stroke, "border-orange-100 bg-white")}>
          <div className="mx-auto h-0.5 w-1/2 rounded-sm bg-orange-500/70" />
          <div className="flex justify-center gap-1 px-1">
            {[0, 1, 2, 3, 4].map((i) => (
              <div key={i} className="flex flex-col items-center gap-0.5">
                <div className="h-2.5 w-2.5 rounded-full bg-orange-100" />
                <div className={cn("h-0.5 w-2 rounded-sm", bar, "opacity-30")} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "benefits_panel") {
      return (
        <div className={cn("relative h-14 overflow-hidden rounded border p-1", stroke, "border-green-900 bg-[#1B4332]")}>
          <div className="absolute inset-0 bg-gradient-to-r from-[#1B4332] to-[#2D6A4F]/60" />
          <div className="relative flex h-full flex-col justify-center gap-0.5 px-1.5">
            <div className="h-0.5 w-1/3 rounded-sm bg-white/80" />
            {[0, 1].map((i) => (
              <div key={i} className="flex items-center gap-0.5">
                <div className="h-1 w-1 rounded-full bg-white/50" />
                <div className="h-0.5 flex-1 rounded-sm bg-white/30" />
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "problem_grid") {
      return (
        <div className={cn("flex h-14 flex-col items-center justify-center gap-1 rounded border p-1", stroke, fill)}>
          <div className="h-0.5 w-1/2 rounded-sm bg-orange-400/70" />
          <div className={cn("h-0.5 w-2/3 rounded-sm", bar)} />
          <div className="flex gap-0.5">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col items-center gap-0.5">
                <div className="h-2 w-2 rounded-sm bg-orange-400/60" />
                <div className={cn("h-0.5 w-3 rounded-sm", bar, "opacity-30")} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "solution_features") {
      return (
        <div className={cn("flex h-14 flex-col items-center justify-center gap-0.5 rounded border p-1", stroke, fill)}>
          <div className="h-0.5 w-1/2 rounded-sm bg-orange-400/70" />
          <div className="grid grid-cols-4 gap-0.5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className="h-3 w-3 rounded-sm bg-orange-300/50" />
            ))}
          </div>
        </div>
      );
    }
    return (
      <div className={cn("grid h-14 grid-cols-2 gap-1 rounded border p-1", stroke, fill)}>
        <div className={cn("flex flex-col justify-center gap-1 rounded-sm p-1", fill)}>
          <div className={cn("h-1 w-3/4 rounded-sm", bar)} />
          <div className={cn("h-0.5 w-1/2 rounded-sm opacity-40", bar)} />
        </div>
        <div className={cn("flex flex-col justify-center gap-0.5 rounded-sm p-0.5", fill)}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-0.5">
              <div className={cn("h-1 w-1 rounded-sm", bar, "opacity-60")} />
              <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-30")} />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (type === "testimonials") {
    if (layoutId === "single_quote") {
      return (
        <div className={cn("relative flex h-full flex-col items-center justify-center overflow-hidden rounded-lg border px-4 py-2", stroke, "bg-white")}>
          <div className={cn("h-1.5 w-3/4 rounded-sm", bar)} />
          <div className={cn("mt-1 h-1 w-1/2 rounded-sm opacity-50", bar)} />
          <div className="mt-1.5 flex items-center gap-1">
            <div className={cn("h-2 w-2 rounded-full", fill)} />
            <div className={cn("h-0.5 w-5 rounded-sm opacity-50", bar)} />
          </div>
          <div className={cn("absolute left-1 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border", stroke, fill)} />
          <div className={cn("absolute right-1 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border", stroke, fill)} />
        </div>
      );
    }
    if (layoutId === "logo_quote_grid") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          {[0, 1].map((i) => (
            <div key={i} className={cn("flex min-h-0 flex-col gap-1 rounded-md p-1", fill)}>
              <div className={cn("h-1 w-4 rounded-sm", bar, "opacity-50")} />
              <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-30")} />
              <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-20")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "carousel") {
      return (
        <div className={cn("relative flex h-full items-center overflow-hidden rounded-lg border px-5", stroke, "bg-white")}>
          <div className={cn("absolute left-1 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border", stroke, fill)} />
          <div className={cn("h-[70%] w-[48%] shrink-0 rounded-md", fill)} />
          <div className={cn("ml-1 h-[70%] w-[48%] shrink-0 rounded-md opacity-60", fill)} />
          <div className={cn("absolute right-1 top-1/2 h-3 w-3 -translate-y-1/2 rounded-full border", stroke, fill)} />
        </div>
      );
    }
    if (layoutId === "community_love") {
      return (
        <div className={cn("flex h-full items-center gap-1.5 overflow-hidden rounded-lg border p-1.5", stroke, "border-orange-100 bg-orange-50/80")}>
          <div className="h-7 w-7 shrink-0 rounded-full bg-orange-200/80" />
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-40")} />
            <div className={cn("h-0.5 w-1/3 rounded-sm", bar, "opacity-25")} />
          </div>
        </div>
      );
    }
    return (
      <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
        {[0, 1].map((i) => (
          <div key={i} className={cn("flex min-h-0 flex-col justify-between rounded-md p-1", fill)}>
            <div className="space-y-0.5">
              <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-40")} />
              <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-25")} />
            </div>
            <div className="mt-1 flex items-center gap-1">
              <div className={cn("h-2 w-2 rounded-full", bar, "opacity-40")} />
              <div className={cn("h-0.5 w-5 rounded-sm", bar, "opacity-30")} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (type === "faq") {
    if (layoutId === "two_column") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="flex flex-col justify-center gap-1 px-0.5">
            <div className={cn("h-0.5 w-4/5 rounded-sm", accent)} />
            <div className={cn("h-0.5 w-3/5 rounded-sm", bar, "opacity-25")} />
            <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-25")} />
          </div>
          <div className={cn("flex flex-col justify-center gap-1 rounded-md p-1.5", fill)}>
            <div className={cn("h-0.5 w-3/4 rounded-sm", bar, "opacity-50")} />
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-20")} />
            <div className={cn("h-0.5 w-5/6 rounded-sm", bar, "opacity-20")} />
          </div>
        </div>
      );
    }
    if (layoutId === "compact_list") {
      return (
        <div className={cn("flex h-full flex-col justify-center gap-1 overflow-hidden rounded-lg border px-2 py-1.5", stroke, "bg-white")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-start gap-1">
              <div className={cn("h-1 w-2 shrink-0 rounded-sm", bar, "opacity-20")} />
              <div className="flex min-w-0 flex-1 flex-col gap-0.5">
                <div className={cn("h-0.5 w-3/4 rounded-sm", bar, "opacity-50")} />
                <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-20")} />
              </div>
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "faq_register_split") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="flex flex-col justify-center gap-1">
            <div className={cn("h-1.5 w-full rounded-sm", bar, "opacity-35")} />
            <div className={cn("h-1.5 w-full rounded-sm", bar, "opacity-20")} />
          </div>
          <div className={cn("flex flex-col justify-end gap-0.5 rounded-md p-1", fill)}>
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-20")} />
            <div className={cn("h-2 w-full rounded-sm", accent)} />
          </div>
        </div>
      );
    }
    return (
      <div className={cn("flex h-full flex-col justify-center gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
        <div className={cn("h-2 w-full rounded-sm", bar, "opacity-35")} />
        <div className={cn("h-1.5 w-full rounded-sm", bar, "opacity-15")} />
        <div className={cn("h-1.5 w-full rounded-sm", bar, "opacity-25")} />
      </div>
    );
  }

  if (type === "speakers") {
    if (layoutId === "featured_keynote") {
      return (
        <div className={cn("grid h-full grid-cols-[1.1fr_0.9fr] gap-1 overflow-hidden rounded-lg border p-1.5", stroke)} style={{ backgroundColor: "#111118" }}>
          <div className="flex flex-col justify-center gap-1 px-1">
            <div className="h-1.5 w-6 rounded-full bg-white/40" />
            <div className="h-1 w-4/5 rounded-sm bg-white/80" />
            <div className="h-0.5 w-3/5 rounded-sm bg-white/40" />
            <div className="mt-1 flex gap-0.5">
              <div className="h-2 w-2 rounded-full bg-white/50" />
              <div className="h-2 w-2 rounded-full bg-white/25" />
              <div className="h-2 w-2 rounded-full bg-white/25" />
            </div>
          </div>
          <div className="rounded-md bg-white/25" />
        </div>
      );
    }
    if (layoutId === "horizontal_scroll") {
      return (
        <div className={cn("grid h-full grid-cols-3 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn("flex min-h-0 flex-col overflow-hidden rounded-md", fill)}>
              <div className={cn("h-[68%] w-full", bar, "opacity-45")} />
              <div className="flex flex-1 flex-col items-center justify-center gap-0.5 px-0.5">
                <div className={cn("h-0.5 w-4/5 rounded-sm", bar, "opacity-50")} />
                <div className={cn("h-0.5 w-3/5 rounded-sm", bar, "opacity-25")} />
              </div>
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "speaker_profile") {
      return (
        <div className={cn("flex h-full items-center gap-1.5 overflow-hidden rounded-lg border p-1.5", stroke, "border-zinc-200 bg-zinc-50/80")}>
          <div className={cn("h-8 w-8 shrink-0 rounded-full", bar, "opacity-40")} />
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
            <div className={cn("h-0.5 w-2/3 rounded-sm", bar)} />
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-30")} />
            <div className={cn("h-0.5 w-4/5 rounded-sm", bar, "opacity-20")} />
          </div>
        </div>
      );
    }
    if (layoutId === "trainer_profile") {
      return (
        <div className={cn("flex h-full items-center gap-1.5 overflow-hidden rounded-lg border p-1.5", stroke, "border-blue-100 bg-blue-50/80")}>
          <div className="h-8 w-8 shrink-0 rounded-full bg-blue-300/60" />
          <div className="flex min-w-0 flex-1 flex-col justify-center gap-0.5">
            <div className="h-0.5 w-1/3 rounded-sm bg-blue-500/70" />
            <div className={cn("h-0.5 w-2/3 rounded-sm", bar)} />
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-30")} />
          </div>
        </div>
      );
    }
    if (layoutId === "speaker_row") {
      return (
        <div className={cn("flex h-full flex-col justify-center gap-1 overflow-hidden rounded-lg border px-2 py-1.5", stroke, "bg-white")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-1">
              <div className={cn("h-2 w-2.5 shrink-0 rounded-sm", bar, "opacity-25")} />
              <div className={cn("h-3 w-3 shrink-0 rounded-sm", bar, "opacity-50")} />
              <div className={cn("h-0.5 w-[28%] rounded-sm", bar, "opacity-40")} />
              <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-20")} />
            </div>
          ))}
        </div>
      );
    }
    return (
      <div className={cn("flex h-full flex-col justify-center gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
        {[0, 1].map((i) => (
          <div key={i} className={cn("flex items-center gap-1 rounded-md p-1", fill)}>
            <div className={cn("h-5 w-5 shrink-0 rounded-sm", bar, "opacity-45")} />
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-50")} />
              <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-25")} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (type === "team") {
    if (layoutId === "compact_list") {
      return (
        <div className={cn("flex h-full flex-col justify-center gap-1.5 overflow-hidden rounded-lg border px-2 py-2", stroke, "bg-white")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-1">
              <div className={cn("h-3 w-3 shrink-0 rounded-full", bar, "opacity-50")} />
              <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-35")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "featured_plus_grid") {
      return (
        <div className={cn("grid h-full grid-cols-[0.85fr_1.15fr] gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className={cn("flex flex-col overflow-hidden rounded-md", fill)}>
            <div className={cn("h-[58%] w-full", bar, "opacity-40")} />
            <div className="flex flex-1 flex-col items-center justify-center gap-0.5 px-1">
              <div className={cn("h-0.5 w-6 rounded-sm", bar, "opacity-50")} />
              <div className={cn("h-0.5 w-4 rounded-sm", bar, "opacity-30")} />
            </div>
          </div>
          <div className={cn("flex flex-col justify-center gap-1 rounded-md px-1", fill)}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-1">
                <div className={cn("h-2.5 w-2.5 shrink-0 rounded-full", bar, "opacity-45")} />
                <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-30")} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "four_column") {
      return (
        <div className={cn("grid h-full grid-cols-4 items-center gap-1 overflow-hidden rounded-lg border px-2 py-2", stroke, "bg-white")}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col items-center gap-0.5">
              <div className={cn("h-4 w-4 rounded-full", bar, "opacity-50")} />
              <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-30")} />
            </div>
          ))}
        </div>
      );
    }
    return (
      <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className={cn("flex min-h-0 flex-col overflow-hidden rounded-md", fill)}>
            <div className={cn("h-[62%] w-full", bar, "opacity-40")} />
            <div className="flex flex-1 items-center justify-center">
              <div className={cn("h-0.5 w-5 rounded-sm", bar, "opacity-35")} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (type === "schedule") {
    if (layoutId === "simple_table") {
      return (
        <div className={cn("flex h-full flex-col overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className={cn("mb-1 grid grid-cols-4 gap-0.5 rounded-sm px-1 py-0.5", fill)}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={cn("h-0.5 rounded-sm", bar, "opacity-40")} />
            ))}
          </div>
          {[0, 1, 2].map((i) => (
            <div key={i} className="mb-0.5 grid grid-cols-4 gap-0.5 px-1">
              <div className={cn("h-0.5 rounded-sm", bar, "opacity-50")} />
              <div className={cn("h-0.5 rounded-sm", bar, "opacity-25")} />
              <div className={cn("h-0.5 rounded-sm", bar, "opacity-20")} />
              <div className={cn("h-0.5 rounded-sm", bar, "opacity-20")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "day_tabs") {
      return (
        <div className={cn("flex h-full flex-col gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="flex gap-0.5">
            {[0, 1, 2].map((i) => (
              <div key={i} className={cn("h-2 flex-1 rounded-full", i === 0 ? accent : fill)} />
            ))}
          </div>
          {[0, 1].map((i) => (
            <div key={i} className={cn("flex flex-1 items-center gap-1 rounded-md px-1", fill)}>
              <div className={cn("h-2 w-4 shrink-0 rounded-sm", bar, "opacity-50")} />
              <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-30")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "demo_slot_cards") {
      return (
        <div className={cn("grid h-full grid-cols-4 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={cn("flex min-h-0 flex-col justify-end gap-0.5 rounded-md p-1", fill)}>
              <div className={cn("h-1.5 w-full rounded-sm", bar, "opacity-50")} />
              <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-25")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "agenda_overview") {
      return (
        <div className={cn("flex h-full flex-col gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="flex justify-center gap-0.5">
            {[0, 1, 2].map((i) => (
              <div key={i} className={cn("h-2 w-5 rounded-full", i === 0 ? accent : fill)} />
            ))}
          </div>
          <div className="flex flex-1 flex-col justify-center gap-1 px-1">
            {[0, 1].map((i) => (
              <div key={i} className="flex gap-1">
                <div className={cn("h-0.5 w-4 shrink-0 rounded-sm", bar, "opacity-50")} />
                <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-25")} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "curriculum_list") {
      return (
        <div className={cn("flex h-full flex-col justify-center gap-1 overflow-hidden rounded-lg border px-2 py-1.5", stroke, "bg-white")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-1 border-b border-zinc-100 pb-0.5 last:border-0">
              <div className={cn("h-0.5 w-4 shrink-0 rounded-sm", bar, "opacity-50")} />
              <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-25")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "meetup_agenda") {
      return (
        <div className={cn("flex h-full flex-col justify-center gap-1 overflow-hidden rounded-lg border px-2 py-1.5", stroke, "border-orange-100 bg-white")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-1">
              <div className="h-0.5 w-4 shrink-0 rounded-sm bg-zinc-700/60" />
              <div className="h-0.5 flex-1 rounded-sm bg-slate-600/40" />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "agenda_highlights_split") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className={cn("flex flex-col gap-0.5 rounded-md p-1", fill)}>
            <div className="mb-0.5 flex gap-0.5">
              <div className={cn("h-1.5 w-3 rounded-full", accent)} />
              <div className={cn("h-1.5 w-3 rounded-full", bar, "opacity-20")} />
            </div>
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-35")} />
            <div className={cn("h-0.5 w-3/4 rounded-sm", bar, "opacity-20")} />
          </div>
          <div className="grid grid-cols-2 gap-0.5">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={cn("rounded-sm", fill)} />
            ))}
          </div>
        </div>
      );
    }
    return (
      <div className={cn("relative h-full overflow-hidden rounded-lg border pl-3", stroke, "bg-white")}>
        <div className={cn("absolute bottom-2 left-1.5 top-2 w-px", bar, "opacity-40")} />
        <div className="flex h-full flex-col justify-center gap-1.5 pl-2 pr-2">
          <div className={cn("h-0.5 w-4/5 rounded-sm", bar, "opacity-60")} />
          <div className={cn("h-0.5 w-3/5 rounded-sm", bar, "opacity-30")} />
          <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-20")} />
        </div>
      </div>
    );
  }

  if (type === "booth") {
    if (layoutId === "map_hero") {
      return (
        <div className={cn("relative h-full overflow-hidden rounded-lg border", stroke, "bg-[#d7e2ec]")}>
          <div className="absolute inset-x-2 top-3 h-0.5 rounded-full bg-white/80" />
          <div className="absolute left-[28%] top-2 bottom-2 w-0.5 rounded-full bg-white/70" />
          <div className={cn("absolute left-1/2 top-[38%] h-3 w-3 -translate-x-1/2 rounded-full", accent)} />
          <div className="absolute bottom-1.5 left-1.5 rounded-md bg-white px-1.5 py-1 shadow-sm">
            <div className={cn("h-1 w-6 rounded-sm", bar, "opacity-60")} />
            <div className={cn("mt-0.5 h-0.5 w-4 rounded-sm", bar, "opacity-30")} />
          </div>
        </div>
      );
    }
    if (layoutId === "floor_plan_image") {
      return (
        <div className={cn("relative h-full overflow-hidden rounded-lg border", stroke, "bg-white")}>
          <div className={cn("h-full w-full", bar, "opacity-25")} />
          <div className="absolute bottom-1.5 left-1.5 rounded-md bg-white px-1.5 py-1 shadow-sm">
            <div className={cn("h-1 w-6 rounded-sm", bar, "opacity-60")} />
            <div className={cn("mt-0.5 h-0.5 w-4 rounded-sm", bar, "opacity-30")} />
          </div>
        </div>
      );
    }
    if (layoutId === "checklist_cards") {
      return (
        <div className={cn("grid h-full grid-cols-3 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn("flex min-h-0 flex-col justify-end gap-0.5 rounded-md p-1", fill)}>
              <div className={cn("h-0.5 w-1/2 rounded-sm", bar, "opacity-40")} />
              <div className={cn("h-1.5 w-full rounded-sm", bar, "opacity-55")} />
            </div>
          ))}
        </div>
      );
    }
    return (
      <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
        <div className="flex flex-col justify-center gap-1 px-1">
          <div className={cn("h-2.5 w-8 rounded-sm", bar, "opacity-60")} />
          <div className={cn("h-0.5 w-4/5 rounded-sm", bar, "opacity-30")} />
          <div className={cn("h-0.5 w-3/5 rounded-sm", bar, "opacity-20")} />
        </div>
        <div className={cn("rounded-md", fill)} />
      </div>
    );
  }

  if (type === "tickets") {
    if (layoutId === "pricing_columns") {
      return (
        <div className={cn("grid h-full grid-cols-3 items-stretch gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className={cn("flex flex-col justify-between rounded-md p-1", i === 1 ? "bg-zinc-900" : fill)}>
              <div className={cn("h-0.5 w-1/2 rounded-sm", i === 1 ? "bg-white/50" : bar, i === 1 ? "" : "opacity-40")} />
              <div className={cn("h-2 w-3/4 rounded-sm", i === 1 ? "bg-white/90" : bar, i === 1 ? "" : "opacity-60")} />
              <div className={cn("h-1.5 w-full rounded-full", i === 1 ? accent : bar, i === 1 ? "" : "opacity-30")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "pass_rows") {
      return (
        <div className={cn("grid h-full grid-cols-[0.8fr_1.2fr] gap-1.5 overflow-hidden rounded-lg border p-1.5", stroke, "bg-[#f7f5f0]")}>
          <div className="flex flex-col justify-center gap-1">
            <div className={cn("h-2 w-full rounded-sm", bar, "opacity-60")} />
            <div className={cn("h-0.5 w-3/4 rounded-sm", bar, "opacity-30")} />
          </div>
          <div className="flex flex-col justify-center gap-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center justify-between rounded-sm bg-white px-1 py-1">
                <div className={cn("h-0.5 w-6 rounded-sm", bar, "opacity-40")} />
                <div className={cn("h-1.5 w-1.5 rounded-full", accent)} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    return (
      <div className="relative grid h-full grid-cols-3 gap-1.5 overflow-hidden rounded-lg bg-[#09090f] p-1.5">
        <div className={cn("absolute -top-6 left-1/2 h-10 w-20 -translate-x-1/2 rounded-full opacity-60 blur-lg", accent)} />
        {[0, 1, 2].map((i) => (
          <div key={i} className={cn("relative flex flex-col overflow-hidden rounded-md bg-white/[0.08]", i === 1 && "ring-1 ring-orange-400/80")}>
            <div className="flex-1 space-y-0.5 p-1">
              <div className="h-0.5 w-1/2 rounded-sm bg-white/40" />
              <div className="h-0.5 w-3/4 rounded-sm bg-white/20" />
            </div>
            <div className="mx-1 border-t border-dashed border-white/25" />
            <div className="flex items-end justify-between p-1">
              <div className="h-1.5 w-3 rounded-sm bg-white/80" />
              <div className="flex h-1.5 gap-px">
                {[0, 1, 2, 3].map((j) => (
                  <div key={j} className="w-px bg-white/50" />
                ))}
              </div>
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (type === "exhibitors") {
    if (layoutId === "exhibit_pitch") {
      return (
        <div className="grid h-full grid-cols-2 gap-1.5 overflow-hidden rounded-lg bg-[#0b1220] p-1.5">
          <div className="flex flex-col justify-center gap-1">
            <div className="h-2 w-full rounded-sm bg-white/80" />
            <div className="flex gap-1">
              {[0, 1, 2].map((i) => (
                <div key={i} className="h-1.5 w-2 rounded-sm bg-white/40" />
              ))}
            </div>
          </div>
          <div className="flex flex-col justify-center gap-1">
            {["bg-zinc-300", "bg-amber-300", "bg-zinc-400"].map((c, i) => (
              <div key={i} className="flex items-center gap-1 rounded-sm bg-white/10 p-0.5">
                <div className={cn("h-2 w-2 rounded-sm", c)} />
                <div className="h-0.5 flex-1 rounded-sm bg-white/30" />
              </div>
            ))}
          </div>
        </div>
      );
    }
    return (
      <div className={cn("grid h-full grid-cols-3 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-stone-50")}>
        {["from-zinc-300 to-zinc-100", "from-amber-400 to-amber-200", "from-slate-400 to-slate-200"].map((g, i) => (
          <div key={i} className="flex flex-col overflow-hidden rounded-md bg-white shadow-sm">
            <div className={cn("h-3 bg-gradient-to-br", g)} />
            <div className="flex flex-1 flex-col justify-between p-1">
              <div className={cn("h-1.5 w-3/4 rounded-sm", bar, "opacity-60")} />
              <div className={cn("h-1 w-full rounded-sm", i === 1 ? "bg-zinc-800" : bar, i === 1 ? "" : "opacity-30")} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (type === "giveaways") {
    if (layoutId === "countdown_banner") {
      return (
        <div className={cn("flex h-full flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border p-2", stroke, "bg-[#0c0c14]")}>
          <div className="h-0.5 w-1/2 rounded-sm bg-white/70" />
          <div className="flex gap-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="h-3 w-4 rounded-sm bg-white/15" />
            ))}
          </div>
          <div className={cn("h-2 w-6 rounded-sm", accent)} />
        </div>
      );
    }
    if (layoutId === "rules_plus_cta") {
      return (
        <div className={cn("flex h-full flex-col justify-between overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="space-y-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-1">
                <div className={cn("h-2 w-2 shrink-0 rounded-sm", bar, "opacity-30")} />
                <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-25")} />
              </div>
            ))}
          </div>
          <div className={cn("h-2 w-8 rounded-sm", accent)} />
        </div>
      );
    }
    if (layoutId === "prize_qr_split") {
      return (
        <div className={cn("grid h-full grid-cols-3 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="col-span-2 grid grid-cols-2 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={cn("rounded-md", fill)}>
                <div className={cn("h-[62%] w-full rounded-t-md", bar, "opacity-35")} />
              </div>
            ))}
          </div>
          <div className={cn("flex items-center justify-center rounded-md", fill)}>
            <div className="h-6 w-6 rounded-sm border border-zinc-200 bg-white" />
          </div>
        </div>
      );
    }
    if (layoutId === "prize_gallery") {
      return (
        <div className={cn("grid h-full grid-cols-5 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className={cn("flex min-h-0 flex-col overflow-hidden rounded-md", fill)}>
              <div className={cn("h-[62%] w-full", bar, "opacity-40")} />
              <div className="flex flex-1 items-center justify-center">
                <div className={cn("h-0.5 w-3 rounded-sm", bar, "opacity-35")} />
              </div>
            </div>
          ))}
        </div>
      );
    }
    return (
      <div className={cn("grid h-full grid-cols-3 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
        {[0, 1, 2].map((i) => (
          <div key={i} className={cn("flex min-h-0 flex-col overflow-hidden rounded-md", fill)}>
            <div className={cn("h-[62%] w-full", bar, "opacity-40")} />
            <div className="flex flex-1 items-center justify-center">
              <div className={cn("h-0.5 w-4 rounded-sm", bar, "opacity-35")} />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (type === "resources") {
    if (layoutId === "link_list") {
      return (
        <div className={cn("flex h-full flex-col justify-center gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-1">
              <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-30")} />
              <div className={cn("h-1.5 w-1.5 shrink-0 rounded-sm", bar, "opacity-40")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "featured_resource") {
      return (
        <div className={cn("flex h-full flex-col gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className={cn("flex flex-1 items-center gap-1 rounded-md px-1", fill)}>
            <div className={cn("h-4 w-4 shrink-0 rounded-sm", accent)} />
            <div className="flex-1 space-y-0.5">
              <div className={cn("h-0.5 w-3/4 rounded-sm", bar, "opacity-50")} />
              <div className={cn("h-0.5 w-1/2 rounded-sm", bar, "opacity-25")} />
            </div>
          </div>
          <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-25")} />
          <div className={cn("h-0.5 w-1/2 rounded-sm", bar, "opacity-20")} />
        </div>
      );
    }
    if (layoutId === "past_highlights") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className={cn("relative rounded-md", bar, "opacity-30")}>
            <div className="absolute inset-0 flex items-center justify-center">
              <div className="h-2 w-2 rounded-full bg-white/80" />
            </div>
          </div>
          <div className="grid grid-cols-2 gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={cn("rounded-md", fill)} />
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "meetup_highlights") {
      return (
        <div className={cn("flex h-full flex-col justify-center gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="flex justify-center gap-2">
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex flex-col items-center gap-0.5">
                <div className={cn("h-2 w-4 rounded-sm", bar, "opacity-55")} />
                <div className={cn("h-0.5 w-3 rounded-sm", bar, "opacity-25")} />
              </div>
            ))}
          </div>
          <div className="grid grid-cols-3 gap-1">
            {[0, 1, 2].map((i) => (
              <div key={i} className={cn("h-4 rounded-sm", fill)} />
            ))}
          </div>
        </div>
      );
    }
    if (layoutId === "deliverables_grid") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex items-center gap-1 rounded-md px-0.5">
              <div className={cn("h-3 w-3 shrink-0 rounded-sm", accent, "opacity-70")} />
              <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-30")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "recognition_past_split") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className={cn("grid grid-cols-2 gap-0.5 rounded-md p-0.5", fill)}>
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={cn("rounded-sm", bar, "opacity-25")} />
            ))}
          </div>
          <div className={cn("rounded-md", fill)} />
        </div>
      );
    }
    return (
      <div className={cn("grid h-full grid-cols-3 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
        {[0, 1, 2].map((i) => (
          <div key={i} className={cn("flex min-h-0 flex-col justify-end gap-0.5 rounded-md p-1", fill)}>
            <div className={cn("h-3 w-3 rounded-sm", accent, "opacity-70")} />
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-35")} />
            <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-20")} />
          </div>
        ))}
      </div>
    );
  }

  if (type === "book_demo") {
    if (layoutId === "split_bullets_form") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="flex flex-col justify-center gap-1 px-1">
            <div className={cn("h-1 w-4/5 rounded-sm", bar, "opacity-50")} />
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center gap-1">
                <div className={cn("h-2 w-2 shrink-0 rounded-sm", bar, "opacity-30")} />
                <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-25")} />
              </div>
            ))}
          </div>
          <div className={cn("flex items-end rounded-md p-1", fill)}>
            <div className={cn("h-2 w-full rounded-sm", accent)} />
          </div>
        </div>
      );
    }
    if (layoutId === "sticky_sidebar_form") {
      return (
        <div className={cn("grid h-full grid-cols-[1fr_4.5rem] gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="flex flex-col justify-center gap-1">
            <div className={cn("h-0.5 w-3/4 rounded-sm", bar, "opacity-45")} />
            {[0, 1].map((i) => (
              <div key={i} className={cn("flex items-center gap-1 rounded-md p-0.5", fill)}>
                <div className={cn("h-2 w-2 shrink-0 rounded-sm", accent, "opacity-70")} />
                <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-30")} />
              </div>
            ))}
          </div>
          <div className={cn("flex flex-col justify-between rounded-md p-1", fill)}>
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-30")} />
            <div className={cn("h-2 w-full rounded-sm", accent)} />
          </div>
        </div>
      );
    }
    if (layoutId === "datetime_form") {
      return (
        <div className={cn("flex h-full flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border p-2", stroke, "bg-white")}>
          <div className={cn("h-0.5 w-1/2 rounded-sm", bar, "opacity-40")} />
          <div className={cn("flex w-4/5 flex-col gap-0.5 rounded-md p-1", fill)}>
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-20")} />
            <div className={cn("h-2 w-full rounded-sm", accent)} />
          </div>
        </div>
      );
    }
    if (layoutId === "rsvp_panel" || layoutId === "invitation_request") {
      return (
        <div className={cn("flex h-full flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border p-2", stroke, "bg-orange-50/80")}>
          <div className={cn("h-0.5 w-1/3 rounded-sm", accent, "opacity-70")} />
          <div className={cn("mt-0.5 grid w-4/5 grid-cols-2 gap-0.5 rounded-md p-1", fill)}>
            <div className={cn("h-1.5 rounded-sm", bar, "opacity-20")} />
            <div className={cn("h-1.5 rounded-sm", bar, "opacity-20")} />
            <div className={cn("col-span-2 h-2 rounded-sm", accent)} />
          </div>
        </div>
      );
    }
    return (
      <div className={cn("flex h-full flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border p-2", stroke, "bg-white")}>
        <div className={cn("h-0.5 w-1/2 rounded-sm", bar, "opacity-45")} />
        <div className={cn("flex w-4/5 flex-1 flex-col justify-end gap-0.5 rounded-md p-1", fill)}>
          <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-20")} />
          <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-20")} />
          <div className={cn("h-2 w-full rounded-sm", accent)} />
        </div>
      </div>
    );
  }

  if (type === "meeting_booking") {
    if (layoutId === "inline_form") {
      return (
        <div className={cn("flex h-14 items-center justify-center rounded border p-2", stroke, fill)}>
          <div className={cn("h-9 w-3/4 rounded-sm", bar, "opacity-25")} />
        </div>
      );
    }
    if (layoutId === "cta_to_external") {
      return (
        <div className={cn("flex h-14 flex-col items-center justify-center gap-1 rounded border p-2", stroke, fill)}>
          <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-40")} />
          <div className={cn("h-2 w-8 rounded-sm", bar, "opacity-60")} />
        </div>
      );
    }
    return (
      <div className={cn("flex h-14 flex-col justify-center gap-0.5 rounded border p-1.5", stroke, fill)}>
        <div className={cn("h-0.5 w-1/2 rounded-sm opacity-50", bar)} />
        <div className={cn("flex-1 rounded-sm", bar, "opacity-20")} />
      </div>
    );
  }

  if (type === "venue") {
    if (layoutId === "venue_map_split") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="flex flex-col justify-center gap-1 px-1">
            <div className={cn("h-0.5 w-1/3 rounded-sm", accent, "opacity-70")} />
            <div className={cn("h-1 w-3/4 rounded-sm", bar, "opacity-50")} />
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-25")} />
          </div>
          <div className="relative overflow-hidden rounded-md bg-[#d7e2ec]">
            <div className={cn("absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full", accent)} />
          </div>
        </div>
      );
    }
    if (layoutId === "details_with_photo") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="flex flex-col justify-center gap-1 px-1">
            <div className={cn("h-0.5 w-1/3 rounded-sm", bar, "opacity-40")} />
            <div className={cn("h-1 w-3/4 rounded-sm", bar, "opacity-50")} />
            <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-25")} />
          </div>
          <div className={cn("rounded-md", bar, "opacity-20")} />
        </div>
      );
    }
    if (layoutId === "conference_venue_card") {
      return (
        <div className={cn("flex h-full flex-col overflow-hidden rounded-lg border", stroke, "bg-white")}>
          <div className={cn("h-7 w-full", bar, "opacity-20")} />
          <div className="flex flex-1 flex-col justify-center gap-0.5 px-1.5">
            <div className={cn("h-0.5 w-2/3 rounded-sm", bar, "opacity-50")} />
            <div className={cn("h-0.5 w-1/2 rounded-sm", bar, "opacity-25")} />
          </div>
        </div>
      );
    }
    return (
      <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
        <div className="flex flex-col gap-1">
          <div className={cn("min-h-0 flex-1 rounded-md", bar, "opacity-20")} />
          <div className={cn("h-0.5 w-3/4 rounded-sm", bar, "opacity-30")} />
        </div>
        <div className="relative overflow-hidden rounded-md bg-[#d7e2ec]">
          <div className={cn("absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full", accent)} />
        </div>
      </div>
    );
  }

  if (type === "contact") {
    if (layoutId === "form_only") {
      return (
        <div className={cn("flex h-full flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border p-2", stroke, "bg-white")}>
          <div className={cn("h-0.5 w-1/2 rounded-sm", bar, "opacity-45")} />
          <div className={cn("flex w-4/5 flex-1 flex-col justify-end gap-0.5 rounded-md p-1", fill)}>
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-20")} />
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-20")} />
            <div className={cn("h-2 w-full rounded-sm", accent)} />
          </div>
        </div>
      );
    }
    if (layoutId === "map_plus_form") {
      return (
        <div className={cn("grid h-full grid-cols-[1.15fr_0.85fr] gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className="relative overflow-hidden rounded-md bg-[#d7e2ec]">
            <div
              className="absolute inset-0"
              style={{
                backgroundImage:
                  "linear-gradient(rgba(255,255,255,0.7) 1px, transparent 1px), linear-gradient(90deg, rgba(255,255,255,0.7) 1px, transparent 1px)",
                backgroundSize: "8px 8px",
              }}
            />
            <div className={cn("absolute left-1/2 top-1/2 h-2 w-2 -translate-x-1/2 -translate-y-1/2 rounded-full", accent)} />
          </div>
          <div className={cn("flex flex-col justify-end gap-0.5 rounded-md p-1", fill)}>
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-20")} />
            <div className={cn("h-2 w-full rounded-sm", accent)} />
          </div>
        </div>
      );
    }
    return (
      <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
        <div className="flex flex-col justify-center gap-1 px-0.5">
          <div className={cn("h-0.5 w-3/4 rounded-sm", bar, "opacity-50")} />
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex items-center gap-1">
              <div className={cn("h-2 w-2 shrink-0 rounded-sm", accent, "opacity-70")} />
              <div className={cn("h-0.5 flex-1 rounded-sm", bar, "opacity-25")} />
            </div>
          ))}
        </div>
        <div className={cn("flex flex-col justify-end gap-0.5 rounded-md p-1", fill)}>
          <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-20")} />
          <div className={cn("h-2 w-full rounded-sm", accent)} />
        </div>
      </div>
    );
  }

  if (type === "site_footer") {
    if (layoutId === "centered") {
      return (
        <div className={cn("flex h-full min-h-[72px] flex-col items-center justify-center gap-1 overflow-hidden rounded-lg border bg-white", stroke)}>
          <div className={cn("h-1.5 w-8 rounded-sm", bar)} />
          <div className="flex gap-1">
            {[0, 1, 2, 3].map((i) => (
              <div key={i} className={cn("h-0.5 w-3 rounded-sm opacity-40", bar)} />
            ))}
          </div>
          <div className="flex gap-0.5">
            {[0, 1, 2].map((i) => (
              <div key={i} className={cn("h-1.5 w-1.5 rounded-full opacity-40", bar)} />
            ))}
          </div>
          <div className="mt-0.5 h-px w-4/5 bg-zinc-200" />
        </div>
      );
    }
    if (layoutId === "cta_band") {
      return (
        <div className="flex h-full min-h-[72px] flex-col gap-1 overflow-hidden rounded-lg bg-zinc-950 p-1.5">
          <div className={cn("flex flex-1 items-center justify-between rounded-md px-1.5", accent)}>
            <div className="h-1.5 w-1/2 rounded-sm bg-white/90" />
            <div className="h-2 w-4 rounded-full bg-white" />
          </div>
          <div className="flex items-center justify-between px-0.5">
            <div className="h-1 w-4 rounded-sm bg-white/60" />
            <div className="h-0.5 w-8 rounded-sm bg-white/25" />
          </div>
        </div>
      );
    }
    return (
      <div className="relative flex h-full min-h-[72px] flex-col overflow-hidden rounded-lg bg-zinc-950 p-1.5">
        <div className="grid flex-1 grid-cols-[1.5fr_1fr_1fr] gap-1.5">
          <div className="space-y-0.5">
            <div className="h-1.5 w-6 rounded-sm bg-white/80" />
            <div className="h-0.5 w-8 rounded-sm bg-white/30" />
          </div>
          {[0, 1].map((i) => (
            <div key={i} className="space-y-0.5">
              {[0, 1, 2].map((j) => (
                <div key={j} className="h-0.5 w-4 rounded-sm bg-white/30" />
              ))}
            </div>
          ))}
        </div>
        <div className="text-center text-[13px] font-bold leading-none tracking-tighter text-white/10">BRAND</div>
      </div>
    );
  }

  if (type === "metrics_footer") {
    if (layoutId === "qr_footer") {
      return (
        <div className={cn("flex h-full items-center justify-between overflow-hidden rounded-lg border px-2", stroke, "border-violet-300 bg-[#5D3FD3]")}>
          <div className="h-0.5 w-1/2 rounded-sm bg-white/70" />
          <div className="h-5 w-5 rounded-sm bg-white" />
        </div>
      );
    }
    if (layoutId === "site_footer_bar") {
      return (
        <div className={cn("flex h-full items-center justify-between overflow-hidden rounded-lg border px-2", stroke, "bg-zinc-50")}>
          <div className={cn("h-0.5 w-8 rounded-sm", bar, "opacity-50")} />
          <div className={cn("h-0.5 w-12 rounded-sm", bar, "opacity-25")} />
          <div className="flex gap-0.5">
            <div className={cn("h-2 w-2 rounded-full", bar, "opacity-30")} />
            <div className={cn("h-2 w-2 rounded-full", bar, "opacity-30")} />
          </div>
        </div>
      );
    }
    if (layoutId === "dark_bar") {
      return (
        <div className={cn("grid h-full grid-cols-4 gap-0.5 overflow-hidden rounded-lg border p-1", stroke, "border-zinc-700 bg-zinc-900")}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="flex flex-col items-center justify-center gap-0.5 rounded-sm bg-white/5 p-0.5">
              <div className="h-1 w-2 rounded-sm bg-emerald-400/80" />
              <div className="h-0.5 w-3 rounded-sm bg-white/40" />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "number_row") {
      return (
        <div className={cn("grid h-full grid-cols-4 overflow-hidden rounded-lg border bg-zinc-50", stroke)}>
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className={cn("flex flex-col items-center justify-center gap-0.5", i > 0 && "border-l border-zinc-200")}>
              <div className={cn("h-1.5 w-5 rounded-sm", accent)} />
              <div className={cn("h-0.5 w-6 rounded-sm", bar, "opacity-35")} />
            </div>
          ))}
        </div>
      );
    }
    if (layoutId === "split_highlight") {
      return (
        <div className={cn("grid h-full grid-cols-2 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-white")}>
          <div className={cn("flex flex-col justify-end rounded-md p-1.5", fill)}>
            <div className={cn("h-3 w-8 rounded-sm", accent)} />
            <div className={cn("mt-1 h-0.5 w-6 rounded-sm", bar, "opacity-30")} />
          </div>
          <div className={cn("flex flex-col justify-center gap-1 rounded-md px-1", fill)}>
            {[0, 1, 2].map((i) => (
              <div key={i} className="flex items-center justify-between gap-1">
                <div className={cn("h-0.5 w-6 rounded-sm", bar, "opacity-25")} />
                <div className={cn("h-1 w-3 rounded-sm", accent, "opacity-80")} />
              </div>
            ))}
          </div>
        </div>
      );
    }
    return (
      <div className={cn("grid h-full grid-cols-4 gap-1 overflow-hidden rounded-lg border p-1.5", stroke, "bg-zinc-50")}>
        {[0, 1, 2, 3].map((i) => (
          <div key={i} className="flex min-h-0 flex-col justify-between rounded-md bg-white p-1">
            <div className={cn("h-0.5 w-full rounded-sm", bar, "opacity-25")} />
            <div className={cn("h-1.5 w-4 rounded-sm", bar, "opacity-50")} />
          </div>
        ))}
      </div>
    );
  }

  return (
    <div className={cn("flex h-14 items-center justify-center rounded border", stroke, fill)}>
      <div className={cn("h-1 w-1/2 rounded-sm", bar)} />
    </div>
  );
}

export function LayoutTabPanel({
  section,
  onChangeProps,
}: {
  section: LandingSection;
  onChangeProps: (patch: Record<string, unknown>) => void;
}) {
  const activeLayout = resolveLayoutId(section.type, section.props);
  const layouts = getBlockLayouts(section.type, activeLayout);

  if (!layouts.length) {
    return (
      <p className="text-xs leading-relaxed text-zinc-500">
        Layout presets are not available for this block yet.
      </p>
    );
  }

  const useGrid = layouts.length <= 4;

  return (
    <div className="space-y-3">
      <ul
        className={cn(
          useGrid ? "grid grid-cols-2 gap-2.5" : "space-y-2",
        )}
      >
        {layouts.map((layout) => {
          const selected = layout.id === activeLayout;
          return (
            <li key={layout.id} className={cn("flex", !useGrid && "w-full")}>
              <button
                type="button"
                onClick={() => {
                  const patch = layoutChangePatch(section.type, layout.id);
                  if (
                    section.type === "hero" &&
                    isSplitHeroLayout(layout.id) &&
                    section.props?.sideImageUrl == null
                  ) {
                    patch.sideImageUrl = section.props?.backgroundImageUrl ?? "";
                  }
                  onChangeProps(patch);
                }}
                className={cn(
                  "group relative flex h-full w-full flex-col overflow-hidden rounded-xl border text-left transition-all duration-150",
                  selected
                    ? "border-orange-400 bg-white shadow-[0_1px_2px_rgba(234,88,12,0.12)] ring-1 ring-orange-400/30"
                    : "border-zinc-200 bg-white hover:border-zinc-300 hover:shadow-sm",
                )}
              >
                <div
                  className={cn(
                    "relative h-[88px] shrink-0 overflow-hidden border-b p-2",
                    selected
                      ? "border-orange-100 bg-gradient-to-b from-orange-50/80 to-white"
                      : "border-zinc-100 bg-zinc-50/80",
                  )}
                >
                  <LayoutWireframe
                    type={section.type}
                    layoutId={layout.id}
                    selected={selected}
                  />
                  {selected ? (
                    <span className="absolute right-2 top-2 flex h-5 w-5 items-center justify-center rounded-full bg-orange-500 text-white shadow-sm">
                      <Check className="h-3 w-3" strokeWidth={3} aria-hidden />
                    </span>
                  ) : null}
                </div>
                <div className="flex min-h-[52px] flex-1 flex-col justify-center gap-0.5 px-3 py-2.5">
                  <p
                    className={cn(
                      "text-[13px] font-semibold tracking-tight",
                      selected ? "text-orange-950" : "text-zinc-900",
                    )}
                  >
                    {layout.label}
                  </p>
                  {layout.description ? (
                    <p className="line-clamp-2 text-[11px] leading-snug text-zinc-500">
                      {layout.description}
                    </p>
                  ) : null}
                </div>
              </button>
            </li>
          );
        })}
      </ul>
    </div>
  );
}
