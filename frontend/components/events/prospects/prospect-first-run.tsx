import { useState } from "react";
import { BadgeCheck, Download, Loader2, Mail, Plus, Radio, Target, X } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import type { SignalSources } from "./use-signal-sources";

function Step({ n, title, hint, children }: { n: number; title: string; hint: string; children: React.ReactNode }) {
  return (
    <li className="grid grid-cols-[28px_1fr] gap-3.5 py-4 first:pt-0 last:pb-0">
      <span className="flex h-7 w-7 items-center justify-center rounded-full bg-primary/10 text-[13px] font-semibold text-primary">
        {n}
      </span>
      <div className="min-w-0">
        <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">{title}</h3>
        <p className="mb-2.5 mt-0.5 text-xs text-gray-500">{hint}</p>
        {children}
      </div>
    </li>
  );
}

/**
 * Shown before an event has any prospects: pick hashtags, pull in the event
 * directory, choose a schedule, and start the first scan in one place.
 */
export function ProspectFirstRun({
  eventName,
  sources,
  canEdit,
}: {
  eventName: string;
  sources: SignalSources;
  canEdit: boolean;
}) {
  const { configForm, setConfigForm } = sources;
  const [draft, setDraft] = useState("");
  const hashtags = configForm.hashtags;
  const frequency = configForm.scrape_frequency_hours || 24;

  const addHashtag = () => {
    let value = draft.trim().replace(/\s+/g, "");
    if (!value) return;
    if (!value.startsWith("#")) value = `#${value}`;
    if (!hashtags.some((h) => h.toLowerCase() === value.toLowerCase())) {
      setConfigForm((f) => ({ ...f, hashtags: [...f.hashtags, value] }));
    }
    setDraft("");
  };

  return (
    <div className="grid gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
      <section className="rounded-xl border border-gray-200/90 bg-white p-5 shadow-2xs dark:border-gray-800 dark:bg-gray-950 sm:p-6">
        <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">
          Find out who&apos;s going to {eventName || "this event"} before the doors open
        </h2>
        <p className="mt-1 text-sm text-gray-500">
          We watch public posts, the event page and the event&apos;s published lists, then score every person against your ICP.
        </p>

        {canEdit ? (
          <>
            <ol className="mt-5 divide-y divide-gray-100 dark:divide-gray-800">
              <Step n={1} title="Hashtags to watch" hint="We suggested these from the event name. Add any others people use.">
                <div className="flex flex-wrap gap-1.5">
                  {hashtags.map((h) => (
                    <span
                      key={h}
                      className="inline-flex items-center gap-1 rounded-full border border-gray-200 bg-gray-50 py-0.5 pl-2.5 pr-1 text-xs text-gray-800 dark:border-gray-800 dark:bg-gray-900 dark:text-gray-200"
                    >
                      {h}
                      <button
                        type="button"
                        aria-label={`Remove ${h}`}
                        onClick={() => setConfigForm((f) => ({ ...f, hashtags: f.hashtags.filter((x) => x !== h) }))}
                        className="rounded-full p-0.5 text-gray-400 hover:bg-gray-200 hover:text-gray-700 dark:hover:bg-gray-800"
                      >
                        <X className="h-3 w-3" />
                      </button>
                    </span>
                  ))}
                  {hashtags.length === 0 ? <span className="text-xs text-gray-400">No hashtags yet</span> : null}
                </div>
                <form
                  className="mt-2 flex max-w-sm gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    addHashtag();
                  }}
                >
                  <Input
                    id="first-run-hashtag"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder="#AddHashtag"
                    aria-label="Add a hashtag"
                    className="h-8 text-sm"
                  />
                  <Button type="submit" variant="outline" size="sm" className="h-8 gap-1">
                    <Plus className="h-3.5 w-3.5" /> Add
                  </Button>
                </form>
              </Step>

              <Step
                n={2}
                title="Speakers, exhibitors and sponsors"
                hint="Bring in the lists from the event website. We also watch who engages with the speakers."
              >
                <Button
                  variant="outline"
                  size="sm"
                  className="h-8 gap-1.5"
                  onClick={sources.importDirectory}
                  disabled={sources.importing}
                >
                  {sources.importing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Download className="h-3.5 w-3.5" />}
                  {sources.importing ? "Importing…" : "Import event directory"}
                </Button>
              </Step>

              <Step n={3} title="Keep checking" hint="People post more as the event gets closer, so new names keep turning up.">
                <div className="flex max-w-sm items-center justify-between gap-3 rounded-lg border border-gray-200 px-3 py-2.5 dark:border-gray-800">
                  <label htmlFor="first-run-schedule" className="cursor-pointer text-sm text-gray-700 dark:text-gray-200">
                    Check every {frequency === 24 ? "day" : `${frequency} hours`} until the event
                  </label>
                  <Switch
                    id="first-run-schedule"
                    checked={configForm.is_active}
                    onCheckedChange={(on) => setConfigForm((f) => ({ ...f, is_active: on }))}
                  />
                </div>
              </Step>
            </ol>

            <div className="mt-6 flex flex-wrap gap-2">
              <Button
                className="gap-1.5"
                onClick={() => void sources.startWatching(configForm.is_active)}
                disabled={sources.scanning || hashtags.length === 0}
              >
                {sources.scanning ? <Loader2 className="h-4 w-4 animate-spin" /> : <Radio className="h-4 w-4" />}
                {sources.scanning ? "Scanning…" : "Start watching"}
              </Button>
            </div>
          </>
        ) : (
          <p className="mt-5 rounded-lg border border-dashed border-gray-200 p-4 text-sm text-gray-600 dark:border-gray-800 dark:text-gray-300">
            No one has set up prospecting for this event yet. Ask someone who can edit the event to start watching it.
          </p>
        )}
      </section>

      <section className="flex flex-col gap-5 rounded-xl border border-gray-200/90 bg-gray-50/60 p-5 dark:border-gray-800 dark:bg-gray-900/40 sm:p-6">
        <div>
          <h3 className="text-sm font-semibold text-gray-900 dark:text-gray-100">What you&apos;ll get</h3>
          <p className="mt-0.5 text-xs text-gray-500">
            One list of people and companies linked to this event, sorted by who fits your ICP best.
          </p>
        </div>
        <ul className="space-y-4">
          {[
            {
              icon: BadgeCheck,
              title: "Why they're on the list",
              body: "An RSVP, a speaker slot, a listing on the event site, or a public post you can open.",
            },
            {
              icon: Target,
              title: "How well they fit",
              body: "A 0–100 score against this event's ICP, so the best people are at the top.",
            },
            {
              icon: Mail,
              title: "One click to follow up",
              body: "Reveal an email for 2 credits, then add them as a lead or draft an email.",
            },
          ].map(({ icon: Icon, title, body }) => (
            <li key={title} className="flex gap-3">
              <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-white text-primary shadow-2xs dark:bg-gray-950">
                <Icon className="h-4 w-4" />
              </span>
              <div>
                <p className="text-sm font-medium text-gray-900 dark:text-gray-100">{title}</p>
                <p className="mt-0.5 text-[13px] leading-relaxed text-gray-600 dark:text-gray-400">{body}</p>
              </div>
            </li>
          ))}
        </ul>
        <p className="mt-auto border-t border-gray-200/80 pt-4 text-xs text-gray-500 dark:border-gray-800">
          The first scan usually takes a minute or two. New names keep arriving as the event gets closer.
        </p>
      </section>
    </div>
  );
}
