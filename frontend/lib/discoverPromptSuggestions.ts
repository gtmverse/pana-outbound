export type DiscoverPromptSuggestion = {
  id: string;
  label: string;
  prompt: string;
};

export const DISCOVER_PROMPT_SUGGESTIONS: DiscoverPromptSuggestion[] = [
  {
    id: "saas-budget",
    label: "Find SaaS events under my budget",
    prompt: "Find SaaS conferences in Europe under a budget of €8,000.",
  },
  {
    id: "ai-ml-ctos",
    label: "Events where CISOs are attending",
    prompt:
      "Show AI & Machine Learning events where CTOs and Engineering Leaders attend.",
  },
  {
    id: "fintech-startups",
    label: "Best conferences for FinTech startups",
    prompt:
      "Recommend startup networking events in India for B2B FinTech companies.",
  },
  {
    id: "cybersecurity-us",
    label: "Marketing events in Singapore this year",
    prompt:
      "Find cybersecurity trade shows in the US happening between September and November.",
  },
  {
    id: "icp-hr-directors",
    label: "Events matching my ideal customer profile",
    prompt:
      "Suggest events where my ICP includes HR Directors at enterprises with 500+ employees.",
  },
];

export function getDiscoverPromptSuggestions(): DiscoverPromptSuggestion[] {
  return DISCOVER_PROMPT_SUGGESTIONS;
}
