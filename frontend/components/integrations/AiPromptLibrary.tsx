import React, { useState, useMemo } from "react";
import { Copy } from "lucide-react";
import toast from "react-hot-toast";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  SettingsEntitySearch,
  SettingsPillTabs,
} from "@/components/settings/settings-entity-ui";
import { ChatGPTIcon, ClaudeIcon } from "./mcp-client-icons";

export type PromptCategory =
  | "All Use Cases"
  | "ROI & Pipeline"
  | "Lead Analysis & Routing"
  | "Pre-show Prospecting"
  | "Rep & Team Performance"
  | "Campaign Comparisons"
  | "Person & Company Enrichment";

export interface PromptItem {
  id: string;
  category: Exclude<PromptCategory, "All Use Cases">;
  title: string;
  description: string;
  promptText: string;
  placeholders?: string[];
  suggestedTools?: string[];
}

export const PROMPTS_DATA: PromptItem[] = [
  // 1. ROI & Pipeline
  {
    id: "roi-report-per-event",
    category: "ROI & Pipeline",
    title: "Create ROI report per event",
    description:
      "Ask Pana to calculate event ROI. It pulls event lead data, matches it against budgets and expenses, and builds an executive-ready ROI report that includes pipeline, win rates, cost per lead, and more all in one view.",
    promptText:
      "Analyze the full event ROI for [Event Name]. Retrieve all captured leads, scheduled demos, and total expenses recorded for this event. Calculate: 1) Total Spend vs Allocated Budget, 2) Cost per Lead (CPL) and Cost per Qualified Lead, 3) Total Pipeline Value Generated, 4) Projected or Closed Revenue, and 5) Net Event ROI percentage. Format the response as an executive-ready briefing with key takeaways and recommendations for next year.",
    placeholders: ["[Event Name]"],
    suggestedTools: ["get_event_detail", "list_event_expenses", "list_leads", "list_lead_demos"],
  },
  {
    id: "roi-across-time-range",
    category: "ROI & Pipeline",
    title: "Create ROI reports across a time range",
    description:
      "Ask Pana to calculate ROI across a specific time range. It pulls all relevant event lead data, matches it against your CRM and budgets, and builds an executive-ready report.",
    promptText:
      "Generate an aggregate ROI and performance report across all events between [Start Date] and [End Date]. Compare total event investment, total leads captured across booths, demo conversion rates, and average cost per qualified lead. Highlight our top 2 most profitable events and the bottom 2 that underperformed on pipeline ROI.",
    placeholders: ["[Start Date]", "[End Date]"],
    suggestedTools: ["list_events", "get_workspace_summary", "list_event_expenses"],
  },
  {
    id: "compare-roi-across-events",
    category: "ROI & Pipeline",
    title: "Compare ROI across events",
    description:
      "Ask Pana to compare ROI across your events. It matches Pana campaigns against your CRM to show which events drove the most pipeline, closed-won revenue, win rates, and overall GTM impact.",
    promptText:
      "Perform a side-by-side ROI comparison between [Event A] and [Event B]. Compare lead volume, average lead score, cost per lead, meeting booking rate, and pipeline velocity. Give a clear data-driven recommendation on whether we should renew our booth sponsorship next year.",
    placeholders: ["[Event A]", "[Event B]"],
    suggestedTools: ["get_event_detail", "list_leads", "list_event_expenses"],
  },
  {
    id: "pipeline-attribution",
    category: "ROI & Pipeline",
    title: "See pipeline attribution",
    description:
      "Ask Pana to show pipeline attribution across your events. It connects captured leads to CRM opportunities so you can see which events influenced pipeline, revenue, and deal progression.",
    promptText:
      "Trace pipeline attribution for leads captured at [Event Name]. Group leads by status (Qualified, Contacted, Demo Scheduled, Closed) and calculate total pipeline value generated. Detail the touchpoints from initial booth badge scan to current deal stage, highlighting multi-touch influence from event attendance.",
    placeholders: ["[Event Name]"],
    suggestedTools: ["list_leads", "list_lead_demos", "get_lead_detail"],
  },

  // 2. Lead Analysis & Routing
  {
    id: "prioritize-leads",
    category: "Lead Analysis & Routing",
    title: "Prioritize leads",
    description:
      "Ask Pana to read the notes, qualifying questions, and company data on every lead your reps captured on the show floor, then filters each lead so your team can prioritize the hottest opportunities first.",
    promptText:
      "Analyze and prioritize all leads captured at [Event Name]. Group leads into High (Hot), Medium (Warm), and Low (Cold) priority based on: 1) Job seniority and decision-making authority, 2) Buying intent recorded in booth notes, and 3) Immediate follow-up requests. For each Hot lead, provide a 1-sentence action summary for the assigned sales rep.",
    placeholders: ["[Event Name]"],
    suggestedTools: ["list_leads", "get_lead_detail", "list_lead_notes"],
  },
  {
    id: "icp-matching-analysis",
    category: "Lead Analysis & Routing",
    title: "ICP matching analysis",
    description:
      "Ask Pana to analyze how closely event leads match your ICP. It reviews captured lead and company data to show what percentage fit your ideal customer profile.",
    promptText:
      "Evaluate the ICP fit of all leads captured at [Event Name]. Segment leads into: 1) Tier-1 ICP (Target accounts and executive buyers), 2) Tier-2 ICP (Technical evaluators and managers), and 3) Non-ICP. Provide a breakdown percentage and suggest what qualification questions our booth staff should ask at future events to boost ICP ratio.",
    placeholders: ["[Event Name]"],
    suggestedTools: ["list_leads", "list_business_cards"],
  },
  {
    id: "lead-routing-territory",
    category: "Lead Analysis & Routing",
    title: "Automate lead routing by territory",
    description:
      "Review captured event contacts and group them by geographic region or industry vertical so sales leadership can route them to the right account executives immediately.",
    promptText:
      "Review the latest batch of leads from [Event Name] and generate routing assignments. Group them by geography (e.g. North America, EMEA, APAC) or company size (Enterprise vs Mid-Market), assign each group to their regional reps, and draft personalized follow-up email templates for each segment.",
    placeholders: ["[Event Name]"],
    suggestedTools: ["list_leads", "list_team_members"],
  },

  // 3. Pre-show Prospecting
  {
    id: "target-account-booth-invite",
    category: "Pre-show Prospecting",
    title: "Target account booth invitations",
    description:
      "Generate high-converting personalized invite emails and LinkedIn messages to drive target VIP accounts to your booth before the event opens.",
    promptText:
      "Draft personalized pre-show outreach emails for our target account list attending [Event Name]. Include: 1) Why visiting Booth #[Booth Number] solves their industry challenges, 2) A teaser of our live demo, and 3) A direct invitation to book a dedicated 15-minute executive briefing with our leadership team.",
    placeholders: ["[Event Name]", "[Booth Number]"],
    suggestedTools: ["get_event_detail", "list_lead_demos"],
  },
  {
    id: "pre-event-competitor-scan",
    category: "Pre-show Prospecting",
    title: "Pre-event competitor & partner scan",
    description:
      "Analyze registered sponsors, exhibitors, and speakers at an upcoming conference to identify partnership opportunities and prepare competitive battlecards.",
    promptText:
      "Review the event details and session agenda for [Event Name]. Identify potential technology partners exhibiting, competitor booths nearby, and high-value prospect speakers. Prepare a 1-page quick battlecard briefing for our booth staff to handle competitor comparisons gracefully.",
    placeholders: ["[Event Name]"],
    suggestedTools: ["get_event_detail", "list_event_sessions", "list_event_speakers"],
  },

  // 4. Rep & Team Performance
  {
    id: "booth-staff-leaderboard",
    category: "Rep & Team Performance",
    title: "Booth staff & rep performance leaderboard",
    description:
      "Track individual rep performance on the show floor, including total badges scanned, notes added, qualification completeness, and scheduled demos.",
    promptText:
      "Generate a booth staff performance audit for [Event Name]. For each team member, report: 1) Total leads captured, 2) Quality score based on notes completeness, 3) High-priority leads identified, and 4) Demos booked on-site. Present a leaderboard ranking with commendations and coaching points for future events.",
    placeholders: ["[Event Name]"],
    suggestedTools: ["list_team_members", "list_leads", "list_lead_demos"],
  },
  {
    id: "speed-to-lead-audit",
    category: "Rep & Team Performance",
    title: "Speed to lead & follow-up velocity audit",
    description:
      "Audit how quickly reps contacted leads after badge scan and flag uncontacted high-value leads before opportunities go cold.",
    promptText:
      "Audit our speed-to-lead for [Event Name]. Calculate the average time between badge scan and first outreach touchpoint. List all High-Priority leads that have not been contacted within 48 hours of capture, and draft an urgent notification for assigned account owners.",
    placeholders: ["[Event Name]"],
    suggestedTools: ["list_leads", "get_lead_detail", "list_lead_notes"],
  },

  // 5. Campaign Comparisons
  {
    id: "multi-event-campaign-benchmark",
    category: "Campaign Comparisons",
    title: "Multi-event campaign benchmark",
    description:
      "Benchmark key metrics across all your regional summits, field marketing dinners, and annual conferences to optimize next quarter's event budget.",
    promptText:
      "Compare our performance across all events in [Quarter / Year]. Benchmark averages for: Lead Capture Volume, Cost per Lead (CPL), Demo Booking Rate, and CRM Sync completion. Identify the highest-performing event format (Trade show vs VIP dinner vs Webinar) and suggest budget reallocations.",
    placeholders: ["[Quarter / Year]"],
    suggestedTools: ["list_events", "list_event_expenses", "get_workspace_summary"],
  },
  {
    id: "channel-comparison-tradeshow-vs-digital",
    category: "Campaign Comparisons",
    title: "Trade shows vs digital inbound comparison",
    description:
      "Compare event-sourced leads against other marketing channels to evaluate lead quality, conversion velocity, and customer lifetime value.",
    promptText:
      "Compare lead quality and conversion metrics between our recent events ([Event Name]) and digital inbound campaigns. Compare pipeline conversion rate, average deal size, and sales cycle length to determine which acquisition channel yields higher LTV and faster payback.",
    placeholders: ["[Event Name]"],
    suggestedTools: ["list_leads", "list_lead_demos", "get_event_detail"],
  },

  // 6. Person & Company Enrichment
  {
    id: "firmographic-profile-builder",
    category: "Person & Company Enrichment",
    title: "Firmographic & technographic profile builder",
    description:
      "Enrich captured badge scans with company revenue, employee count, LinkedIn URLs, tech stack, and key company news.",
    promptText:
      "Enrich the profile for lead [Lead Name / Company Name] captured at [Event Name]. Retrieve and summarize: 1) Company overview, revenue estimate, and headcount, 2) Key decision-makers in their organization, 3) Recent company announcements or funding, and 4) Tailored talking points highlighting how our event platform solves their exact pain points.",
    placeholders: ["[Lead Name / Company Name]", "[Event Name]"],
    suggestedTools: ["get_lead_detail", "list_business_cards"],
  },
  {
    id: "business-card-ocr-audit",
    category: "Person & Company Enrichment",
    title: "Business card OCR audit & contact completion",
    description:
      "Review transcribed business cards to identify missing phone numbers, titles, or company domains and suggest verified contact info.",
    promptText:
      "Review all business card scans from [Event Name] that have missing or low-confidence details (such as direct phone, LinkedIn handle, or exact title). Produce clean, standardized contact profiles formatted ready for one-click CRM import.",
    placeholders: ["[Event Name]"],
    suggestedTools: ["list_business_cards", "list_leads"],
  },
];

const CATEGORIES: PromptCategory[] = [
  "All Use Cases",
  "ROI & Pipeline",
  "Lead Analysis & Routing",
  "Pre-show Prospecting",
  "Rep & Team Performance",
  "Campaign Comparisons",
  "Person & Company Enrichment",
];

const formatForClaude = (prompt: PromptItem, text: string) =>
  `Human: Using your connected Pana Outbound MCP server tools (${(prompt.suggestedTools || []).join(
    ", "
  )}), please execute the following task:\n\n${text}`;

const formatForChatGPT = (text: string) =>
  `Using the Pana Outbound MCP integration, please execute the following request:\n\n${text}`;

async function copyText(text: string, message: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(message);
  } catch {
    toast.error("Failed to copy to clipboard");
  }
}

function IconAction({
  label,
  onClick,
  children,
}: {
  label: string;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={label}
      aria-label={label}
      className="inline-flex h-8 w-8 items-center justify-center rounded-md text-gray-500 hover:bg-gray-100 hover:text-gray-900"
    >
      {children}
    </button>
  );
}

export default function AiPromptLibrary({ onOpenSetup }: { onOpenSetup?: () => void }) {
  const [selectedCategory, setSelectedCategory] = useState<PromptCategory>("All Use Cases");
  const [searchQuery, setSearchQuery] = useState("");
  const [activeModalPrompt, setActiveModalPrompt] = useState<PromptItem | null>(null);

  const searched = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return PROMPTS_DATA;
    return PROMPTS_DATA.filter(
      (item) =>
        item.title.toLowerCase().includes(q) ||
        item.description.toLowerCase().includes(q) ||
        item.promptText.toLowerCase().includes(q)
    );
  }, [searchQuery]);

  const filteredPrompts = useMemo(
    () =>
      selectedCategory === "All Use Cases"
        ? searched
        : searched.filter((item) => item.category === selectedCategory),
    [searched, selectedCategory]
  );

  const tabs = CATEGORIES.map((cat) => ({
    id: cat,
    label: cat === "All Use Cases" ? "All" : cat,
    count:
      cat === "All Use Cases"
        ? searched.length
        : searched.filter((item) => item.category === cat).length,
  }));

  return (
    <div className="w-full">
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
        <SettingsEntitySearch
          value={searchQuery}
          onChange={setSearchQuery}
          placeholder="Search prompts..."
          className="mb-0 w-full sm:max-w-xs"
        />
        <p className="text-sm text-gray-500">
          Copy a prompt into Claude or ChatGPT once MCP is connected.
          {onOpenSetup ? (
            <>
              {" "}
              <button
                type="button"
                onClick={onOpenSetup}
                className="font-medium text-orange-600 hover:underline"
              >
                Set up MCP
              </button>
            </>
          ) : null}
        </p>
      </div>

      <SettingsPillTabs
        tabs={tabs}
        activeId={selectedCategory}
        onChange={setSelectedCategory}
        ariaLabel="Prompt categories"
      />

      {filteredPrompts.length === 0 ? (
        <div className="rounded-xl border border-dashed border-gray-200 bg-gray-50/50 px-6 py-12 text-center">
          <p className="text-sm text-gray-500">
            {searchQuery.trim() ? `No prompts match "${searchQuery}"` : "No prompts in this category"}
          </p>
          <Button
            type="button"
            variant="link"
            className="mt-1 h-auto p-0 text-sm text-orange-600"
            onClick={() => {
              setSelectedCategory("All Use Cases");
              setSearchQuery("");
            }}
          >
            Clear filters
          </Button>
        </div>
      ) : (
        <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
          {filteredPrompts.map((prompt) => (
            <div
              key={prompt.id}
              className="group flex flex-col rounded-xl border border-gray-200 bg-white p-5 transition-colors hover:border-gray-300"
            >
              <p className="text-xs font-medium text-gray-500">{prompt.category}</p>
              <h4 className="mt-1.5 text-sm font-semibold text-gray-900">{prompt.title}</h4>
              <p className="mt-2 line-clamp-3 flex-1 text-sm leading-relaxed text-gray-600">
                {prompt.description}
              </p>

              <div className="mt-4 flex items-center justify-between gap-2 border-t border-gray-100 pt-4">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  className="h-8 rounded-lg"
                  onClick={() => setActiveModalPrompt(prompt)}
                >
                  View prompt
                </Button>
                <div className="flex items-center gap-0.5">
                  <IconAction
                    label="Copy prompt"
                    onClick={() => copyText(prompt.promptText, "Prompt copied to clipboard")}
                  >
                    <Copy className="h-4 w-4" />
                  </IconAction>
                  <IconAction
                    label="Copy for Claude"
                    onClick={() =>
                      copyText(formatForClaude(prompt, prompt.promptText), "Claude prompt copied to clipboard")
                    }
                  >
                    <ClaudeIcon className="h-4 w-4" />
                  </IconAction>
                  <IconAction
                    label="Copy for ChatGPT"
                    onClick={() =>
                      copyText(formatForChatGPT(prompt.promptText), "ChatGPT prompt copied to clipboard")
                    }
                  >
                    <ChatGPTIcon className="h-4 w-4" />
                  </IconAction>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}

      <PromptDialog
        key={activeModalPrompt?.id}
        prompt={activeModalPrompt}
        onClose={() => setActiveModalPrompt(null)}
      />
    </div>
  );
}

function PromptDialog({ prompt, onClose }: { prompt: PromptItem | null; onClose: () => void }) {
  // Remounted per prompt (key), so variables start empty each time.
  const [replacements, setReplacements] = useState<Record<string, string>>({});

  const customizedText = useMemo(() => {
    let result = prompt?.promptText || "";
    for (const [key, val] of Object.entries(replacements)) {
      if (val.trim()) {
        result = result.split(key).join(val.trim());
      }
    }
    return result;
  }, [prompt?.promptText, replacements]);

  return (
    <Dialog open={Boolean(prompt)} onOpenChange={(open) => !open && onClose()}>
      <DialogContent className="max-h-[90vh] overflow-y-auto sm:max-w-2xl">
        {prompt ? (
          <>
            <DialogHeader>
              <p className="text-xs font-medium text-gray-500">{prompt.category}</p>
              <DialogTitle>{prompt.title}</DialogTitle>
              <DialogDescription>{prompt.description}</DialogDescription>
            </DialogHeader>

            {prompt.placeholders && prompt.placeholders.length > 0 ? (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                {prompt.placeholders.map((ph) => {
                  const name = ph.replace(/[[\]]/g, "");
                  return (
                    <div key={ph} className="space-y-1.5">
                      <Label htmlFor={`prompt-var-${ph}`} className="text-sm text-gray-700">
                        {name}
                      </Label>
                      <Input
                        id={`prompt-var-${ph}`}
                        placeholder={`Enter ${name.toLowerCase()}`}
                        value={replacements[ph] || ""}
                        onChange={(e) =>
                          setReplacements((prev) => ({ ...prev, [ph]: e.target.value }))
                        }
                        className="h-9 rounded-lg border-gray-200"
                      />
                    </div>
                  );
                })}
              </div>
            ) : null}

            <div className="space-y-1.5">
              <p className="text-sm font-medium text-gray-700">Prompt</p>
              <div className="whitespace-pre-wrap rounded-lg border border-gray-200 bg-gray-50 p-4 text-sm leading-relaxed text-gray-800">
                {customizedText}
              </div>
              {prompt.suggestedTools?.length ? (
                <p className="text-xs text-gray-500">
                  Uses MCP tools:{" "}
                  {prompt.suggestedTools.map((tool) => (
                    <code
                      key={tool}
                      className="mr-1 rounded-md bg-gray-100 px-1.5 py-0.5 font-mono text-xs text-gray-700"
                    >
                      {tool}
                    </code>
                  ))}
                </p>
              ) : null}
            </div>

            <DialogFooter className="gap-2 sm:gap-2">
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-lg"
                onClick={() =>
                  copyText(formatForChatGPT(customizedText), "ChatGPT prompt copied to clipboard")
                }
              >
                <ChatGPTIcon className="h-4 w-4" />
                Copy for ChatGPT
              </Button>
              <Button
                type="button"
                variant="outline"
                className="h-9 rounded-lg"
                onClick={() =>
                  copyText(formatForClaude(prompt, customizedText), "Claude prompt copied to clipboard")
                }
              >
                <ClaudeIcon className="h-4 w-4" />
                Copy for Claude
              </Button>
              <Button
                type="button"
                className="h-9 rounded-lg"
                onClick={() => copyText(customizedText, "Prompt copied to clipboard")}
              >
                <Copy className="h-4 w-4" />
                Copy prompt
              </Button>
            </DialogFooter>
          </>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
