import { SiClaude, SiOpenai } from "react-icons/si";
import { cn } from "@/lib/utils";

/** Official Claude mark in Claude's brand orange. */
export function ClaudeIcon({ className = "h-8 w-8" }: { className?: string }) {
  return <SiClaude className={cn("text-[#D97757]", className)} aria-hidden />;
}

/** OpenAI mark, which ChatGPT uses as its logo. */
export function ChatGPTIcon({ className = "h-8 w-8" }: { className?: string }) {
  return <SiOpenai className={cn("text-gray-900", className)} aria-hidden />;
}
