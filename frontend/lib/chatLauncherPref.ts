import { useSyncExternalStore } from "react";

/**
 * How the support-chat launcher shows, remembered per browser:
 * - expanded: the round button in the bottom-right corner
 * - collapsed: a slim tab on the right edge that brings the button back
 * - hidden: no launcher; it reappears only for unread replies. Chat stays reachable from the user menu.
 */
export type ChatLauncherMode = "expanded" | "collapsed" | "hidden";

const STORAGE_KEY = "pana.chat.launcher";
const CHANGE_EVENT = "pana:chat-launcher-change";
const OPEN_EVENT = "pana:chat-open";
const MODES: ChatLauncherMode[] = ["expanded", "collapsed", "hidden"];

/** Support chat is off unless NEXT_PUBLIC_FRESHCHAT_ENABLED is "true" (the agent panel replaces it). */
export function isFreshchatEnabled() {
  const flag = (process.env.NEXT_PUBLIC_FRESHCHAT_ENABLED || "").trim().toLowerCase();
  return flag === "true" || flag === "1" || flag === "yes";
}

function readMode(): ChatLauncherMode {
  try {
    const value = window.localStorage.getItem(STORAGE_KEY) as ChatLauncherMode | null;
    return value && MODES.includes(value) ? value : "expanded";
  } catch {
    return "expanded";
  }
}

export function setChatLauncherMode(mode: ChatLauncherMode) {
  try {
    window.localStorage.setItem(STORAGE_KEY, mode);
  } catch {
    // Storage blocked (private window etc.): the choice still applies until reload.
  }
  memoryMode = mode;
  window.dispatchEvent(new Event(CHANGE_EVENT));
}

// Fallback when storage is unavailable, so a choice still sticks for this page load.
let memoryMode: ChatLauncherMode | null = null;

function subscribe(onChange: () => void) {
  const onStorage = (e: StorageEvent) => {
    if (e.key === STORAGE_KEY) {
      memoryMode = null;
      onChange();
    }
  };
  window.addEventListener(CHANGE_EVENT, onChange);
  window.addEventListener("storage", onStorage);
  return () => {
    window.removeEventListener(CHANGE_EVENT, onChange);
    window.removeEventListener("storage", onStorage);
  };
}

function getSnapshot(): ChatLauncherMode {
  return memoryMode ?? readMode();
}

export function useChatLauncherMode(): ChatLauncherMode {
  return useSyncExternalStore(subscribe, getSnapshot, () => "expanded");
}

/** Ask the launcher to open the chat window (it waits for Freshchat to finish loading). */
export function openSupportChat() {
  window.dispatchEvent(new Event(OPEN_EVENT));
}

export function onSupportChatOpenRequest(handler: () => void) {
  window.addEventListener(OPEN_EVENT, handler);
  return () => window.removeEventListener(OPEN_EVENT, handler);
}
