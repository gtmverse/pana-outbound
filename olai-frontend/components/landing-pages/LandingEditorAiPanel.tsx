import { useEffect, useRef, useState } from "react";
import useSWR from "swr";
import { Bot, Loader2, Send, Sparkles, User } from "lucide-react";
import { apiClient } from "@/lib/apiClient";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

export type LandingAiChatMessage = {
  id: string;
  role: "user" | "assistant";
  content: string;
  created_at?: string;
};

type LandingEditorAiPanelProps = {
  workspaceId: string;
  landingPageId?: string;
  eventId?: string;
  aiAvailable: boolean;
  onLandingUpdated: (payload: { name?: string; schema: Record<string, unknown> }) => void;
  embedded?: boolean;
};

const SUGGESTIONS = [
  "Add a blue theme and hero with gradient",
  "Conference layout with speakers and timeline schedule",
  "Product launch with split hero and testimonials",
  "Add venue section with map and address",
  "Add registration block with contact form",
  "Change accent color to emerald green",
  "Add trusted-by logos and FAQ accordion",
  "Trade show booth page with giveaways section",
];

function formatMessageTime(iso?: string) {
  if (!iso) return null;
  try {
    return new Date(iso).toLocaleTimeString([], {
      hour: "numeric",
      minute: "2-digit",
    });
  } catch {
    return null;
  }
}

export function LandingEditorAiPanel({
  workspaceId,
  landingPageId,
  eventId,
  aiAvailable,
  onLandingUpdated,
  embedded = false,
}: LandingEditorAiPanelProps) {
  const isEventMode = Boolean(eventId);
  const [input, setInput] = useState("");
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const scrollRef = useRef<HTMLDivElement>(null);

  const chatKey =
    aiAvailable && workspaceId && (landingPageId || eventId)
      ? isEventMode
        ? ["event-landing-ai-chat", workspaceId, eventId]
        : ["landing-ai-chat", workspaceId, landingPageId]
      : null;

  const { data: chatData, isLoading: chatLoading, mutate: mutateChat } = useSWR(
    chatKey,
    () =>
      isEventMode
        ? apiClient.getEventLandingAiChat(workspaceId, eventId!)
        : apiClient.getLandingAiChat(workspaceId, landingPageId!),
  );

  const messages: LandingAiChatMessage[] = chatData?.messages ?? [];
  const hasUserMessages = messages.some((m) => m.role === "user");

  useEffect(() => {
    scrollRef.current?.scrollTo({
      top: scrollRef.current.scrollHeight,
      behavior: "smooth",
    });
  }, [messages, sending, chatLoading]);

  const sendPrompt = async (prompt: string) => {
    const trimmed = prompt.trim();
    if (!trimmed || sending || !aiAvailable) return;

    setSending(true);
    setError("");
    setInput("");

    try {
      const result = isEventMode
        ? await apiClient.refineEventLandingFromPrompt(workspaceId, eventId!, {
            prompt: trimmed,
          })
        : await apiClient.refineLandingFromPrompt(workspaceId, landingPageId!, {
            prompt: trimmed,
          });

      if (result?.messages) {
        await mutateChat({ messages: result.messages }, { revalidate: false });
      } else {
        await mutateChat();
      }

      if (isEventMode && result?.landing_document) {
        onLandingUpdated({ schema: result.landing_document });
      } else if (result?.landing_page) {
        onLandingUpdated({
          name: result.landing_page.name,
          schema: result.landing_page.schema,
        });
      }
    } catch (err: unknown) {
      const apiErr = err as {
        message?: string;
        details?: { messages?: LandingAiChatMessage[] };
      };
      const message = apiErr?.message || "Could not apply changes. Please try again.";
      setError(message);
      if (apiErr?.details?.messages?.length) {
        await mutateChat({ messages: apiErr.details.messages }, { revalidate: false });
      } else {
        await mutateChat();
      }
    } finally {
      setSending(false);
    }
  };

  return (
    <div
      className={cn(
        "flex h-full min-h-0 flex-col bg-white",
        !embedded && "w-72 shrink-0 border-r border-gray-200",
      )}
    >
      {!embedded ? (
        <div className="flex items-center gap-2 border-b border-gray-100 px-4 py-3">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-primary/10 text-primary">
            <Sparkles className="h-4 w-4" />
          </span>
          <div className="min-w-0">
            <p className="text-sm font-semibold text-gray-900">AI assistant</p>
            <p className="text-[11px] text-gray-500">Edit this page with chat</p>
          </div>
        </div>
      ) : null}

      {!aiAvailable ? (
        <div className="m-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          AI editing is not configured. Add <code className="text-xs">OPENAI_API_KEY</code> on the
          server to enable chat.
        </div>
      ) : (
        <>
          <div
            ref={scrollRef}
            className="flex-1 min-h-0 overflow-y-auto px-3 py-3 space-y-3"
          >
            {chatLoading ? (
              <div className="flex items-center justify-center py-8 text-sm text-gray-400">
                <Loader2 className="mr-2 h-4 w-4 animate-spin" />
                Loading chat…
              </div>
            ) : (
              messages.map((msg) => {
                const isUser = msg.role === "user";
                const time = formatMessageTime(msg.created_at);
                return (
                  <div
                    key={msg.id}
                    className={cn("flex gap-2", isUser ? "flex-row-reverse" : "flex-row")}
                  >
                    <span
                      className={cn(
                        "mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full",
                        isUser ? "bg-primary/15 text-primary" : "bg-gray-100 text-gray-600",
                      )}
                    >
                      {isUser ? (
                        <User className="h-3.5 w-3.5" />
                      ) : (
                        <Bot className="h-3.5 w-3.5" />
                      )}
                    </span>
                    <div
                      className={cn(
                        "min-w-0 max-w-[85%] rounded-2xl px-3 py-2 text-sm leading-relaxed",
                        isUser
                          ? "bg-primary text-primary-foreground rounded-br-md"
                          : "bg-gray-50 text-gray-700 border border-gray-100 rounded-bl-md",
                      )}
                    >
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                      {time ? (
                        <p
                          className={cn(
                            "mt-1 text-[10px]",
                            isUser ? "text-primary-foreground/70" : "text-gray-400",
                          )}
                        >
                          {time}
                        </p>
                      ) : null}
                    </div>
                  </div>
                );
              })
            )}

            {sending ? (
              <div className="flex gap-2">
                <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gray-100 text-gray-600">
                  <Bot className="h-3.5 w-3.5" />
                </span>
                <div className="flex items-center gap-2 rounded-2xl rounded-bl-md border border-gray-100 bg-gray-50 px-3 py-2 text-sm text-gray-500">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  Updating page…
                </div>
              </div>
            ) : null}
          </div>

          <div className="shrink-0 border-t border-gray-200 bg-gray-50/80 p-3 space-y-2">
            {!hasUserMessages && !chatLoading ? (
              <div className="space-y-1.5">
                <p className="text-[10px] font-semibold uppercase tracking-wide text-gray-400">
                  Try asking
                </p>
                <div className="flex flex-col gap-1.5">
                  {SUGGESTIONS.map((s) => (
                    <button
                      key={s}
                      type="button"
                      disabled={sending}
                      onClick={() => sendPrompt(s)}
                      className="rounded-lg border border-gray-200 bg-white px-2.5 py-2 text-left text-[11px] font-medium text-gray-600 transition-colors hover:border-primary/30 hover:bg-primary/5 disabled:opacity-50"
                    >
                      {s}
                    </button>
                  ))}
                </div>
              </div>
            ) : null}

            <Textarea
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Describe a change to this landing page…"
              rows={3}
              className="resize-none border-gray-200 bg-white text-sm min-h-[72px] focus-visible:ring-primary/30"
              disabled={sending}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  void sendPrompt(input);
                }
              }}
            />
            {error ? <p className="text-xs text-destructive">{error}</p> : null}
            <Button
              type="button"
              size="sm"
              className="w-full gap-2"
              disabled={!input.trim() || sending}
              onClick={() => sendPrompt(input)}
            >
              {sending ? (
                <Loader2 className="h-4 w-4 animate-spin" />
              ) : (
                <Send className="h-4 w-4" />
              )}
              Apply changes
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
