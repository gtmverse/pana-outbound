// Top-bar "Ask your team" (⌘K): opens the agent command box from any page.
import { useEffect, useState } from "react";
import Link from "next/link";
import useSWR, { useSWRConfig } from "swr";
import { CalendarClock, MessageSquareReply, Settings, Target, UserStar } from "lucide-react";
import { Dialog, DialogContent, DialogTitle } from "@/components/ui/dialog";
import apiClient from "@/lib/apiClient";
import { workspacePath } from "@/lib/workspacePath";
import { AgentCommand } from "@/components/outbound/agent-console";
import { AgentStack } from "@/components/outbound/agents";

const JUMP_TO = [
  { label: "Replies", icon: MessageSquareReply, path: "/replies" },
  { label: "Meetings", icon: CalendarClock, path: "/demo-bookings" },
  { label: "Prospects", icon: UserStar, path: "/leads" },
  { label: "Segments", icon: Target, path: "/autopilot" },
  { label: "Settings", icon: Settings, path: "/settings" },
];


export function AskAgentBar() {
  const [open, setOpen] = useState(false);
  const { data: me } = useSWR("user-profile", () => apiClient.getMe());
  const workspaceId: string | undefined = me?.active_workspace?.id;
  const { mutate } = useSWRConfig();
  const [isMac, setIsMac] = useState(true);

  useEffect(() => {
    setIsMac(/Mac|iPhone|iPad/.test(navigator.platform));
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((v) => !v);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  // A command can add or pause segments: refresh everything this workspace shows.
  const refreshWorkspace = () =>
    mutate((key) => Array.isArray(key) && key.includes(workspaceId), undefined, { revalidate: true });

  if (!workspaceId) return null;

  return (
    <>
      <button
        type="button"
        onClick={() => setOpen(true)}
        className="group flex h-9 w-full items-center gap-2.5 rounded-xl border border-gray-200 bg-gray-50/80 pl-2 pr-2 text-left text-sm text-gray-500 transition-all hover:border-primary/30 hover:bg-white hover:shadow-sm dark:border-border dark:bg-muted/40 dark:hover:bg-card"
      >
        <AgentStack ids={["atlas", "scout", "echo"]} />
        <span className="min-w-0 flex-1 truncate">Ask your team anything, or tell them what to change…</span>
        <kbd className="hidden shrink-0 rounded-md border border-gray-200 bg-white px-1.5 py-0.5 text-[10px] font-medium text-gray-400 sm:inline dark:border-border dark:bg-card">
          {isMac ? "⌘K" : "Ctrl K"}
        </kbd>
      </button>

      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="top-[18%] max-w-2xl translate-y-0 gap-0 overflow-hidden rounded-2xl p-0 sm:rounded-2xl">
          <DialogTitle className="sr-only">Ask your team</DialogTitle>
          <div className="relative border-b border-gray-100 px-5 py-4 dark:border-border">
            <div className="pointer-events-none absolute -right-16 -top-20 h-40 w-40 rounded-full bg-gradient-to-br from-primary/15 via-fuchsia-400/10 to-transparent blur-2xl" />
            <div className="relative flex items-center gap-3">
              <AgentStack size="sm" />
              <div>
                <p className="text-sm font-semibold text-gray-950 dark:text-foreground">Ask your team</p>
                <p className="text-xs text-muted-foreground">
                  Atlas reads your message and hands the work to Scout, Quill, Relay or Echo.
                </p>
              </div>
            </div>
          </div>
          <div className="max-h-[60vh] overflow-y-auto px-5 py-4">
            <AgentCommand workspaceId={workspaceId} onChanged={refreshWorkspace} autoFocus={open} />
          </div>
          <div className="flex flex-wrap items-center gap-1.5 border-t border-gray-100 bg-gray-50/60 px-5 py-2.5 dark:border-border dark:bg-muted/20">
            <span className="mr-1 text-[11px] font-medium uppercase tracking-[0.06em] text-gray-400">Jump to</span>
            {JUMP_TO.map((j) => (
              <Link
                key={j.path}
                href={workspacePath(workspaceId, j.path)}
                onClick={() => setOpen(false)}
                className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium text-gray-600 transition-colors hover:bg-white hover:text-gray-950 hover:shadow-sm dark:text-muted-foreground dark:hover:bg-card"
              >
                <j.icon className="h-3.5 w-3.5" />
                {j.label}
              </Link>
            ))}
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
