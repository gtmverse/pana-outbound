// @ts-nocheck
import { useState } from "react";
import { Play, Settings, Sparkles, Radio, MessageSquare, Users2, Building2, Check } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";
import { describeScrapeFailure, isConfigured, monitoringLabel } from "./utils";

export function EmptyState({
  config,
  totalCount,
  eventName,
  suggestedHashtags = [],
  onConfigure,
  onQuickStart,
  onRunScrape,
  scraping,
  starting,
  onToggleSampleData,
  isSampleData = false,
}) {
  const configured = isConfigured(config);
  const neverScraped = !config?.last_scraped_at;
  const monitoring = monitoringLabel(config);
  const hasSuggestions = suggestedHashtags.length > 0;

  const [selectedTags, setSelectedTags] = useState(() => new Set(suggestedHashtags.slice(0, 3)));

  const toggleTag = (tag) => {
    setSelectedTags((prev) => {
      const next = new Set(prev);
      if (next.has(tag)) next.delete(tag);
      else next.add(tag);
      return next;
    });
  };

  if (!configured) {
    return (
      <div className="space-y-6">
        {/* Hero Card */}
        <div className="relative overflow-hidden rounded-2xl border border-gray-200/90 bg-gradient-to-b from-white via-white to-gray-50/60 dark:border-border dark:from-card dark:via-card dark:to-card/60 p-8 shadow-sm text-center">
          {/* Subtle radar aura */}
          <div className="pointer-events-none absolute -top-24 left-1/2 h-64 w-96 -translate-x-1/2 rounded-full bg-gradient-to-br from-primary/10 via-amber-500/5 to-transparent blur-3xl" />

          {/* Animated radar badge */}
          <div className="inline-flex items-center gap-2 rounded-full border border-primary/20 bg-primary/5 px-3.5 py-1 text-xs font-semibold text-primary mb-4">
            <span className="relative flex h-2 w-2">
              <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-primary opacity-75" />
              <span className="relative inline-flex rounded-full h-2 w-2 bg-primary" />
            </span>
            Social &amp; Web Signal Radar
          </div>

          <h3 className="text-xl font-bold tracking-tight text-gray-900 dark:text-gray-100 sm:text-2xl">
            Detect attendees &amp; buyers before the event begins
          </h3>
          <p className="mx-auto mt-2 max-w-xl text-sm leading-relaxed text-gray-500 dark:text-gray-400">
            Monitor public posts, hashtags, and directory signals on X/Twitter and LinkedIn.
            Surface high-intent speakers, exhibitors, and registered visitors to book meetings first.
          </p>

          {/* Interactive Hashtag Selector */}
          {hasSuggestions && (
            <div className="mx-auto mt-6 max-w-lg rounded-xl border border-gray-200/80 bg-white/80 dark:border-border dark:bg-card/80 p-3.5 backdrop-blur-sm">
              <p className="text-xs font-medium text-gray-500 dark:text-gray-400 mb-2">
                Click to include suggested event hashtags:
              </p>
              <div className="flex flex-wrap justify-center gap-1.5">
                {suggestedHashtags.map((tag) => {
                  const isSelected = selectedTags.has(tag);
                  return (
                    <button
                      key={tag}
                      type="button"
                      onClick={() => toggleTag(tag)}
                      className={cn(
                        "inline-flex items-center gap-1.5 rounded-full px-3 py-1 text-xs font-medium transition-all",
                        isSelected
                          ? "bg-primary text-primary-foreground shadow-sm"
                          : "bg-gray-100 text-gray-600 hover:bg-gray-200/70 dark:bg-accent dark:text-gray-300 dark:hover:bg-accent/80",
                      )}
                    >
                      {isSelected ? <Check className="h-3 w-3" /> : <span>#</span>}
                      {tag.replace(/^#/, "")}
                    </button>
                  );
                })}
              </div>
            </div>
          )}

          {/* Action Buttons */}
          <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
            <Button
              size="default"
              onClick={onQuickStart}
              disabled={starting || scraping}
              className="gap-2 shadow-sm font-semibold"
            >
              <Play className={cn("h-4 w-4", (starting || scraping) && "animate-spin")} />
              {starting ? "Starting radar…" : "Start monitoring"}
            </Button>
            <Button
              size="default"
              variant="outline"
              onClick={onConfigure}
              className="gap-2 border-gray-300 hover:bg-gray-50 dark:border-border dark:hover:bg-accent dark:text-gray-200"
            >
              <Settings className="h-4 w-4 text-gray-500 dark:text-gray-400" />
              Configure sources
            </Button>
            {onToggleSampleData && (
              <Button
                size="default"
                variant="ghost"
                onClick={onToggleSampleData}
                className="gap-2 text-primary hover:text-primary hover:bg-primary/5 dark:hover:bg-primary/10"
              >
                <Sparkles className="h-4 w-4" />
                {isSampleData ? "Hide preview" : "Preview sample signals"}
              </Button>
            )}
          </div>
        </div>

        {/* 3 Value Pillars Preview */}
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
          <div className="rounded-xl border border-gray-200/80 bg-white dark:border-border dark:bg-card p-4 shadow-sm hover:border-gray-300 dark:hover:border-border/80 transition-colors">
            <div className="flex items-center justify-between mb-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-emerald-50 text-emerald-600 dark:bg-emerald-950/40 dark:text-emerald-400">
                <Radio className="h-4 w-4" />
              </span>
              <Badge variant="secondary" className="bg-emerald-50 text-[10px] text-emerald-700 dark:bg-emerald-950/40 dark:text-emerald-300 font-medium">
                Confirmed participation
              </Badge>
            </div>
            <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Speaker &amp; Panelist Signals</h4>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
              Catches speakers announcing their sessions and workshops so you can secure 1:1 meetings.
            </p>
          </div>

          <div className="rounded-xl border border-gray-200/80 bg-white dark:border-border dark:bg-card p-4 shadow-sm hover:border-gray-300 dark:hover:border-border/80 transition-colors">
            <div className="flex items-center justify-between mb-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600 dark:bg-blue-950/40 dark:text-blue-400">
                <Users2 className="h-4 w-4" />
              </span>
              <Badge variant="secondary" className="bg-blue-50 text-[10px] text-blue-700 dark:bg-blue-950/40 dark:text-blue-300 font-medium">
                Buyer Intent
              </Badge>
            </div>
            <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Registered Attendees</h4>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
              Detects decision-makers posting about travel, registration, and sessions they plan to visit.
            </p>
          </div>

          <div className="rounded-xl border border-gray-200/80 bg-white dark:border-border dark:bg-card p-4 shadow-sm hover:border-gray-300 dark:hover:border-border/80 transition-colors">
            <div className="flex items-center justify-between mb-2">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-purple-50 text-purple-600 dark:bg-purple-950/40 dark:text-purple-400">
                <Building2 className="h-4 w-4" />
              </span>
              <Badge variant="secondary" className="bg-purple-50 text-[10px] text-purple-700 dark:bg-purple-950/40 dark:text-purple-300 font-medium">
                Exhibitor Intelligence
              </Badge>
            </div>
            <h4 className="text-sm font-semibold text-gray-900 dark:text-gray-100">Exhibitor &amp; Booth Activity</h4>
            <p className="mt-1 text-xs text-gray-500 dark:text-gray-400 leading-relaxed">
              Identifies companies showcasing products and team members present on the show floor.
            </p>
          </div>
        </div>
      </div>
    );
  }

  if (configured && neverScraped) {
    return (
      <div className="rounded-2xl border border-gray-200/90 bg-white dark:border-border dark:bg-card p-8 text-center shadow-sm">
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-primary/10 text-primary mb-3">
          <Play className="h-5 w-5" />
        </div>
        <h3 className="text-lg font-bold text-gray-900 dark:text-gray-100">Ready to scan for signals</h3>
        <p className="mx-auto mt-1 max-w-md text-sm text-gray-500 dark:text-gray-400">
          {monitoring || "Hashtags and keywords are configured. Run your first scrape to find attendees."}
        </p>
        <div className="mt-5 flex justify-center gap-3">
          <Button size="default" onClick={onRunScrape} disabled={scraping} className="gap-2">
            <Play className={cn("h-4 w-4", scraping && "animate-spin")} />
            {scraping ? "Scanning in progress…" : "Run first scrape"}
          </Button>
          <Button size="default" variant="outline" onClick={onConfigure} className="dark:border-border dark:hover:bg-accent dark:text-gray-200">
            Edit sources
          </Button>
        </div>
      </div>
    );
  }

  if (totalCount === 0) {
    const failure = describeScrapeFailure(config?.last_scrape_result);
    return (
      <div className="rounded-2xl border border-dashed border-gray-300 dark:border-border/80 bg-gray-50/50 dark:bg-card/40 p-8 text-center">
        <h3 className="text-base font-semibold text-gray-900 dark:text-gray-100">
          {failure ? "Last scan didn't run" : "No signals found yet"}
        </h3>
        <p className="mx-auto mt-1 max-w-sm text-sm text-gray-500 dark:text-gray-400">
          {failure || "Try expanding your hashtags, adding speaker handles, or running another scan."}
        </p>
        <div className="mt-5 flex justify-center gap-2">
          <Button size="sm" variant="outline" onClick={onConfigure} className="dark:border-border dark:hover:bg-accent dark:text-gray-200">
            Edit sources
          </Button>
          <Button size="sm" onClick={onRunScrape} disabled={scraping}>
            {scraping ? "Running…" : "Run scan again"}
          </Button>
        </div>
      </div>
    );
  }

  return null;
}
