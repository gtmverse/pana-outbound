// @ts-nocheck
import { useCallback, useEffect, useRef, type ReactNode } from "react";
import { ArrowUp, Loader2 } from "lucide-react";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { NavUser } from "@/components/nav-user";
import { Textarea } from "@/components/ui/textarea";
import { DiscoverSearchHistory } from "@/components/events/discover-search-history";
import { DiscoverPromptSuggestions } from "@/components/events/discover-prompt-suggestions";
import type { DiscoverPromptSuggestion } from "@/lib/discoverPromptSuggestions";
import { cn } from "@/lib/utils";

interface DiscoverHeroProps {
  className?: string;
  prompt?: string;
  placeholder?: string;
  onPromptChange?: (value: string) => void;
  onSearch?: () => void;
  searching?: boolean;
  disabled?: boolean;
  searchHistory?: Array<{
    prompt: string;
    searchedAt: number;
    resultCount?: number;
  }>;
  activeSearchPrompt?: string;
  onRestoreHistory?: (prompt: string) => void;
  onClearHistory?: () => void;
  promptSuggestions?: DiscoverPromptSuggestion[];
  onSelectSuggestion?: (prompt: string) => void;
  /** Rendered inside the prompt box, left of the submit button (e.g. ICP picker). */
  promptAccessory?: ReactNode;
}

const HERO_GRADIENT = [
  "radial-gradient(ellipse 90% 80% at 0% 0%, #FFEAB9 0%, rgba(255, 234, 185, 0.55) 28%, transparent 58%)",
  "radial-gradient(ellipse 90% 80% at 100% 100%, #FFE181 0%, rgba(255, 225, 129, 0.55) 28%, transparent 58%)",
  "radial-gradient(ellipse 80% 70% at 100% 0%, #F3F0FF 0%, rgba(243, 240, 255, 0.65) 32%, transparent 60%)",
  "radial-gradient(ellipse 80% 70% at 0% 100%, #F1EEFF 0%, rgba(241, 238, 255, 0.65) 32%, transparent 60%)",
  "linear-gradient(180deg, #FDFBFE 0%, #FDFBFE 100%)",
].join(", ");

/** Warm gold → soft violet, matched to the Discover hero palette. */
const PROMPT_BORDER_GRADIENT =
  "linear-gradient(135deg, #FFE181 0%, #F5C542 22%, #E8B4FF 62%, #A78BFA 100%)";

const PROMPT_SUBMIT_GRADIENT =
  "linear-gradient(135deg, #F5C542 0%, #C4B5FD 55%, #8B7CF6 100%)";

const PROMPT_MIN_HEIGHT_PX = 112;
const PROMPT_MAX_HEIGHT_PX = 220;
const PROMPT_MAX_ROWS = 6;

function DiscoverPromptTextarea({
  value,
  onChange,
  onSubmit,
  disabled,
  searching,
  placeholder,
  accessory,
}) {
  const textareaRef = useRef(null);
  const hasValue = Boolean(String(value || "").trim());
  const canSubmit = hasValue && !disabled;

  const resizePrompt = useCallback(() => {
    const el = textareaRef.current;
    if (!el) return;
    el.style.height = "auto";
    const nextHeight = Math.min(
      Math.max(el.scrollHeight, PROMPT_MIN_HEIGHT_PX),
      PROMPT_MAX_HEIGHT_PX,
    );
    el.style.height = `${nextHeight}px`;
    el.style.overflowY =
      el.scrollHeight > PROMPT_MAX_HEIGHT_PX ? "auto" : "hidden";
  }, []);

  useEffect(() => {
    resizePrompt();
  }, [value, resizePrompt]);

  const handleKeyDown = (e) => {
    if (e.key !== "Enter") return;
    if (e.shiftKey) return;
    e.preventDefault();
    if (canSubmit) onSubmit?.();
  };

  return (
    <div
      className={cn(
        "relative min-w-0 rounded-[22px] p-[2.5px]",
        "shadow-[0_2px_8px_rgba(15,23,42,0.05),0_12px_32px_rgba(139,124,246,0.12)]",
        "transition-[box-shadow] duration-150",
        "focus-within:shadow-[0_2px_8px_rgba(15,23,42,0.06),0_0_0_4px_rgba(167,139,250,0.22)]",
      )}
      style={{ backgroundImage: PROMPT_BORDER_GRADIENT }}
    >
      <div className="relative rounded-[19.5px] bg-white">
        <Textarea
          ref={textareaRef}
          rows={3}
          value={value}
          onChange={(e) => onChange?.(e.target.value)}
          onKeyDown={handleKeyDown}
          placeholder={placeholder || "e.g. Find AI & FinTech conferences in Europe where CTOs attend under $15k budget"}
          disabled={disabled}
          className={cn(
            "!min-h-[7rem] max-h-[13.75rem] w-full resize-none overflow-hidden rounded-[19.5px]",
            "border-0 bg-transparent px-5 pb-14 pt-4 text-[15px] leading-6 text-slate-900 shadow-none",
            "placeholder:text-slate-400 focus-visible:ring-0 focus-visible:ring-offset-0",
          )}
          aria-label="Search events by prompt"
          aria-rowcount={PROMPT_MAX_ROWS}
        />

        {accessory ? (
          <div className="absolute bottom-3.5 right-[4.25rem] flex items-center">
            {accessory}
          </div>
        ) : null}

        <button
          type="submit"
          disabled={!canSubmit}
          aria-label={searching ? "Searching events" : "Search events"}
          className={cn(
            "absolute bottom-3.5 right-3.5 flex h-10 w-10 items-center justify-center rounded-full transition-all duration-150",
            searching
              ? "cursor-default bg-slate-200 text-slate-500"
              : canSubmit
                ? "text-white shadow-md hover:opacity-90"
                : "cursor-not-allowed bg-slate-100 text-slate-400",
          )}
          style={
            canSubmit && !searching
              ? { backgroundImage: PROMPT_SUBMIT_GRADIENT }
              : undefined
          }
        >
          {searching ? (
            <Loader2 className="h-4 w-4 animate-spin" aria-hidden />
          ) : (
            <ArrowUp className="h-4 w-4" strokeWidth={2.5} aria-hidden />
          )}
        </button>
      </div>
    </div>
  );
}

export function DiscoverHero({
  className,
  prompt = "",
  placeholder,
  onPromptChange,
  onSearch,
  searching = false,
  disabled = false,
  searchHistory = [],
  activeSearchPrompt = "",
  onRestoreHistory,
  onClearHistory,
  promptSuggestions = [],
  onSelectSuggestion,
  promptAccessory,
}: DiscoverHeroProps) {
  const runSearch = () => {
    if (!String(prompt || "").trim() || disabled) return;
    onSearch?.();
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    runSearch();
  };

  return (
    <section
      className={cn(
        "relative m-4 overflow-hidden rounded-[28px] sm:m-6 sm:rounded-[32px]",
        onSearch ? "min-h-[320px] sm:min-h-[340px]" : "h-[220px]",
        (searchHistory.length > 0 || promptSuggestions.length > 0) && onSearch
          ? "pb-4"
          : "",
        className,
      )}
      style={{ backgroundImage: HERO_GRADIENT }}
    >
      <div className="absolute left-4 top-3 z-10 sm:left-6">
        <SidebarTrigger className="h-8 w-8 rounded-lg border border-white/60 bg-white/90 text-gray-700 shadow-sm backdrop-blur-sm hover:bg-white" />
      </div>
      {/* This page has no top bar, so the profile menu sits in the hero's top-right corner */}
      <div className="absolute right-4 top-3 z-10 sm:right-6">
        <NavUser variant="topbar" />
      </div>

      <div className="relative z-[1] flex h-full w-full flex-col items-center justify-center px-6 py-8 sm:px-8">
        <div className="w-full max-w-5xl text-center">
          <div className="mx-auto max-w-2xl">
            <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500">
              Discover
            </p>
            <h1 className="mt-2 text-[2rem] font-semibold tracking-[-0.03em] text-slate-900 sm:text-[2.5rem] sm:leading-[1.15] lg:text-[2.75rem]">
              Event Discovery
            </h1>
            <p className="mx-auto mt-3 max-w-xl text-[15px] leading-relaxed text-slate-600 sm:mt-3.5 sm:text-base">
              Search our curated directory and ask AI in one prompt. Describe
              the events you want by topic, region, audience, or budget.
            </p>
          </div>

          {onSearch && (
            <form
              onSubmit={handleSubmit}
              className="mx-auto mt-7 w-full max-w-4xl sm:mt-8"
            >
              <DiscoverPromptTextarea
                value={prompt}
                placeholder={placeholder}
                onChange={onPromptChange}
                onSubmit={runSearch}
                disabled={disabled}
                searching={searching}
                accessory={promptAccessory}
              />
            </form>
          )}

          {/* {onSearch && promptSuggestions.length > 0 && (
            <DiscoverPromptSuggestions
              className="mt-4"
              items={promptSuggestions}
              activePrompt={prompt}
              onSelect={onSelectSuggestion}
            />
          )} */}

          {onSearch && searchHistory.length > 0 && (
            <DiscoverSearchHistory
              className="mt-4"
              items={searchHistory}
              activePrompt={activeSearchPrompt}
              onRestore={onRestoreHistory}
              onClearHistory={onClearHistory}
            />
          )}
        </div>
      </div>
    </section>
  );
}
