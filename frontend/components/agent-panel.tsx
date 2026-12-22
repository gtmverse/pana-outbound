// The agent side panel: one conversation with the team, open beside any page.
import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { useRouter } from "next/router";
import { useSWRConfig } from "swr";
import { PanelRightClose, SquarePen } from "lucide-react";
import { cn } from "@/lib/utils";
import { useWorkspaceId } from "@/lib/useWorkspaceId";
import { AgentCommand, clearConversation } from "@/components/outbound/agent-console";

const OPEN_KEY = "pana_agent_panel_open";

type AgentPanelState = {
  open: boolean;
  /** True once the user opened it this visit (not restored from last time): only then does the input take focus. */
  openedByUser: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
};

const AgentPanelContext = createContext<AgentPanelState>({
  open: false,
  openedByUser: false,
  setOpen: () => {},
  toggle: () => {},
});

export function useAgentPanel() {
  return useContext(AgentPanelContext);
}

function isEditable(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return Boolean(el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName)));
}

export function AgentPanelProvider({ children }: { children: ReactNode }) {
  const [open, setOpenState] = useState(false);
  const [openedByUser, setOpenedByUser] = useState(false);

  useEffect(() => {
    try {
      // Open beside the page on wide screens unless the user closed it.
      // On narrow screens it would cover the page, so it never opens there by itself.
      if (localStorage.getItem(OPEN_KEY) !== "0" && window.matchMedia("(min-width: 1024px)").matches) {
        setOpenState(true);
      }
    } catch {
      /* storage unavailable */
    }
  }, []);

  const setOpen = useCallback((next: boolean) => {
    setOpenState(next);
    setOpenedByUser(next);
    try {
      localStorage.setItem(OPEN_KEY, next ? "1" : "0");
    } catch {
      /* storage unavailable */
    }
  }, []);

  const toggle = useCallback(() => setOpen(!open), [open, setOpen]);

  // ⌘J / Ctrl+J toggles the panel from anywhere (⌘K belongs to the search bar); Escape closes it when focus is inside it.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === "j") {
        e.preventDefault();
        toggle();
      } else if (e.key === "Escape" && open && (e.target as HTMLElement | null)?.closest?.("[data-agent-panel]")) {
        if (!isEditable(e.target) || !(e.target as HTMLTextAreaElement).value) setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, setOpen, toggle]);

  const value = useMemo(() => ({ open, openedByUser, setOpen, toggle }), [open, openedByUser, setOpen, toggle]);
  return <AgentPanelContext.Provider value={value}>{children}</AgentPanelContext.Provider>;
}

/**
 * Lives at the right of the app shell. On wide screens it is docked: the page
 * narrows to make room and nothing is covered. On narrow screens it slides
 * over the page and closes on a tap outside.
 */
export function AgentSidePanel() {
  const { open, openedByUser, setOpen } = useAgentPanel();
  const workspaceId = useWorkspaceId();
  const router = useRouter();
  const { mutate } = useSWRConfig();

  // Close the overlay (narrow screens only) when the user navigates.
  useEffect(() => {
    const onRoute = () => {
      if (window.matchMedia("(max-width: 1023px)").matches) setOpen(false);
    };
    router.events.on("routeChangeComplete", onRoute);
    return () => router.events.off("routeChangeComplete", onRoute);
  }, [router.events, setOpen]);

  if (!workspaceId) return null;

  // A command can add or pause segments: refresh everything this workspace shows.
  const refreshWorkspace = () =>
    mutate((key) => Array.isArray(key) && key.includes(workspaceId), undefined, { revalidate: true });

  return (
    <>
      {open ? (
        <div
          className="fixed inset-0 z-40 bg-black/30 lg:hidden"
          aria-hidden
          onClick={() => setOpen(false)}
        />
      ) : null}
      <aside
        data-agent-panel
        aria-label="Agent"
        aria-hidden={!open}
        className={cn(
          "flex flex-col bg-[linear-gradient(180deg,#faf9ff_0%,#ffffff_220px)] text-foreground dark:bg-background dark:bg-none",
          // Narrow screens: a sheet over the page.
          "fixed inset-y-0 right-0 z-40 w-[min(100vw,400px)] border-l border-black/[0.06] shadow-2xl transition-transform duration-200 dark:border-border",
          open ? "translate-x-0" : "translate-x-full",
          // Wide screens: docked in the layout, taking its own column.
          "lg:static lg:z-auto lg:shrink-0 lg:translate-x-0 lg:shadow-none lg:transition-[width] lg:overflow-hidden",
          open ? "lg:w-[380px]" : "lg:w-0 lg:border-l-0",
        )}
      >
        {open ? (
          <div className="flex h-full min-h-0 w-[min(100vw,400px)] flex-col lg:w-[380px]">
            <div className="flex h-14 shrink-0 items-center gap-3 px-4">
              <AgentMark />
              <div className="min-w-0 flex-1">
                <p className="flex items-center gap-1.5 text-sm font-semibold tracking-tight text-gray-950 dark:text-foreground">
                  Agent
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-500" />
                  </span>
                </p>
                <p className="truncate text-[11px] text-muted-foreground">Atlas, Scout, Quill, Relay and Echo</p>
              </div>
              <PanelIconButton label="New conversation" onClick={() => clearConversation(workspaceId)}>
                <SquarePen className="h-4 w-4" />
              </PanelIconButton>
              <PanelIconButton label="Close agent panel" onClick={() => setOpen(false)}>
                <PanelRightClose className="h-4 w-4" />
              </PanelIconButton>
            </div>
            <div className="min-h-0 flex-1">
              <AgentCommand
                workspaceId={workspaceId}
                onChanged={refreshWorkspace}
                autoFocus={openedByUser}
                visibleTurns={30}
                variant="panel"
              />
            </div>
          </div>
        ) : null}
      </aside>
    </>
  );
}

function PanelIconButton({ label, onClick, children }: { label: string; onClick: () => void; children: ReactNode }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={label}
      title={label}
      className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-gray-400 transition-colors hover:bg-black/[0.05] hover:text-gray-900 dark:hover:bg-white/10 dark:hover:text-white"
    >
      {children}
    </button>
  );
}

/** The agent's mark: a soft gradient tile with a spark. */
function AgentMark({ size = "md" }: { size?: "sm" | "md" }) {
  return (
    <span
      className={cn(
        "relative inline-flex shrink-0 items-center justify-center rounded-[10px] bg-[conic-gradient(from_200deg,#7c3aed,#3b82f6,#10b981,#f59e0b,#ec4899,#7c3aed)] text-white shadow-[0_2px_8px_-2px_rgba(124,58,237,0.5)]",
        size === "md" ? "h-8 w-8" : "h-5 w-5 rounded-md",
      )}
      aria-hidden
    >
      <span className={cn("absolute rounded-[8px] bg-gray-950/85", size === "md" ? "inset-[1.5px]" : "inset-[1px] rounded-[5px]")} />
      <Sparkle className={cn("relative", size === "md" ? "h-4 w-4" : "h-3 w-3")} />
    </span>
  );
}

function Sparkle({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" fill="currentColor" className={className} aria-hidden>
      <path d="M12 2.5c.4 4.6 2.9 7.1 7.5 7.5-4.6.4-7.1 2.9-7.5 7.5-.4-4.6-2.9-7.1-7.5-7.5 4.6-.4 7.1-2.9 7.5-7.5Z" />
      <path d="M19 15.5c.2 1.9 1.1 2.8 3 3-1.9.2-2.8 1.1-3 3-.2-1.9-1.1-2.8-3-3 1.9-.2 2.8-1.1 3-3Z" opacity=".7" />
    </svg>
  );
}

/** Top-right "Agent" button: opens and closes the side panel. */
export function AgentPanelButton() {
  const { open, toggle } = useAgentPanel();
  const workspaceId = useWorkspaceId();
  const [isMac, setIsMac] = useState(true);
  useEffect(() => setIsMac(/Mac|iPhone|iPad/.test(navigator.platform)), []);
  if (!workspaceId) return null;
  return (
    <button
      type="button"
      onClick={toggle}
      aria-pressed={open}
      title={`${open ? "Close" : "Open"} the agent (${isMac ? "⌘J" : "Ctrl J"})`}
      className={cn(
        "group inline-flex h-9 shrink-0 items-center gap-2 rounded-full border pl-1.5 pr-3.5 text-sm font-medium transition-all",
        open
          ? "border-gray-900 bg-gray-900 text-white shadow-sm dark:border-white dark:bg-white dark:text-gray-900"
          : "border-black/[0.08] bg-white text-gray-800 shadow-[0_1px_2px_rgba(0,0,0,0.04)] hover:border-black/[0.14] hover:shadow-sm dark:border-border dark:bg-card dark:text-foreground",
      )}
    >
      <AgentMark size="sm" />
      Agent
    </button>
  );
}
