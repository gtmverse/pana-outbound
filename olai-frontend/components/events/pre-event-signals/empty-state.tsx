// @ts-nocheck
import { Play, Settings } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EventTabEmptyState } from "@/components/events/event-tab-ui";
import { isConfigured, monitoringLabel } from "./utils";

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
}) {
  const configured = isConfigured(config);
  const neverScraped = !config?.last_scraped_at;
  const monitoring = monitoringLabel(config);
  const hasSuggestions = suggestedHashtags.length > 0;

  if (!configured) {
    return (
      <EventTabEmptyState
        title="Find attendees before the event"
        description={
          hasSuggestions
            ? `Suggested: ${suggestedHashtags.slice(0, 3).join(", ")}`
            : "Configure hashtags to start monitoring social activity."
        }
        action={
          <div className="flex flex-wrap justify-center gap-2">
            {hasSuggestions ? (
              <Button size="sm" onClick={onQuickStart} disabled={starting || scraping}>
                <Play className="mr-2 h-4 w-4" />
                {starting ? "Starting…" : "Start monitoring"}
              </Button>
            ) : null}
            <Button
              size="sm"
              variant={hasSuggestions ? "outline" : "default"}
              onClick={onConfigure}
            >
              <Settings className="mr-2 h-4 w-4" />
              Configure
            </Button>
          </div>
        }
      />
    );
  }

  if (configured && neverScraped) {
    return (
      <EventTabEmptyState
        title="Ready to scan"
        description={monitoring || "Hashtags configured — run your first scrape."}
        action={
            <Button size="sm" onClick={onRunScrape} disabled={scraping}>
              <Play className="mr-2 h-4 w-4" />
              {scraping ? "Running…" : "Run first scrape"}
            </Button>
        }
      />
    );
  }

  if (totalCount === 0) {
    return (
      <EventTabEmptyState
        title="No signals found yet"
        description="Try different hashtags or run another scrape."
        action={
          <div className="flex flex-wrap justify-center gap-2">
            <Button size="sm" variant="outline" onClick={onConfigure}>
              Edit sources
            </Button>
              <Button size="sm" variant="outline" onClick={onRunScrape} disabled={scraping}>
                {scraping ? "Running…" : "Run again"}
              </Button>
          </div>
        }
      />
    );
  }

  return null;
}
