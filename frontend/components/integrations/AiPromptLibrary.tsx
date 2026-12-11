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
  | "Pipeline"
  | "Prospect Analysis"
  | "Team Performance"
  | "Enrichment";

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
  {
    id: "pipeline-summary",
    category: "Pipeline",
    title: "Outbound pipeline summary",
    description:
      "Ask Pana for a snapshot of your outbound pipeline: prospects contacted, replies, meetings booked and where deals stall.",
    promptText:
      "Summarise our outbound pipeline between [Start Date] and [End Date]. Report prospects contacted, reply rate, positive replies, meetings booked and meetings held. Highlight the biggest drop-off between stages and suggest one change to improve it.",
    placeholders: ["[Start Date]", "[End Date]"],
    suggestedTools: ["get_workspace_summary", "list_leads", "list_lead_demos"],
  },
  {
    id: "meetings-review",
    category: "Pipeline",
    title: "Upcoming meetings brief",
    description:
      "Get a short brief for every meeting booked this week so reps walk in prepared.",
    promptText:
      "List all meetings booked for [Week]. For each one, give the prospect's name, company, role, how they replied to our outreach, and two talking points tailored to their company.",
    placeholders: ["[Week]"],
    suggestedTools: ["list_lead_demos", "get_lead_detail"],
  },
  {
    id: "prioritize-prospects",
    category: "Prospect Analysis",
    title: "Prioritise prospects",
    description:
      "Rank prospects by fit and engagement so reps follow up with the hottest ones first.",
    promptText:
      "Analyse prospects in [Segment]. Group them into Hot, Warm and Cold based on: 1) seniority and buying authority, 2) engagement with our emails, and 3) fit with our ideal customer profile. For each Hot prospect, give a one-sentence next step.",
    placeholders: ["[Segment]"],
    suggestedTools: ["list_leads", "get_lead_detail"],
  },
  {
    id: "icp-fit-analysis",
    category: "Prospect Analysis",
    title: "ICP fit analysis",
    description:
      "See what share of your prospects actually match your ideal customer profile, and how to tighten targeting.",
    promptText:
      "Evaluate the ICP fit of prospects added in [Time Range]. Split them into Tier 1 (target accounts and decision makers), Tier 2 (evaluators and managers) and Non-ICP. Give the percentage in each tier and suggest targeting changes to raise the Tier 1 share.",
    placeholders: ["[Time Range]"],
    suggestedTools: ["list_leads"],
  },
  {
    id: "rep-performance",
    category: "Team Performance",
    title: "Rep performance leaderboard",
    description:
      "Compare reps on replies handled, meetings booked and speed of follow-up.",
    promptText:
      "Build a rep leaderboard for [Time Range]. For each team member report prospects owned, replies handled, meetings booked and average time to follow up on a positive reply. Add one coaching point per rep.",
    placeholders: ["[Time Range]"],
    suggestedTools: ["list_leads", "list_lead_demos", "get_workspace_summary"],
  },
  {
    id: "company-profile-builder",
    category: "Enrichment",
    title: "Company & contact profile builder",
    description:
      "Enrich a prospect with company size, revenue, decision makers and recent news before outreach.",
    promptText:
      "Enrich the profile for [Prospect Name / Company Name]. Summarise: 1) company overview, revenue estimate and headcount, 2) key decision makers, 3) recent announcements or funding, and 4) tailored talking points for our outreach.",
    placeholders: ["[Prospect Name / Company Name]"],
    suggestedTools: ["get_lead_detail"],
  },
];

const CATEGORIES: PromptCategory[] = [
  "All Use Cases",
  "Pipeline",
  "Prospect Analysis",
  "Team Performance",
  "Enrichment",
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
