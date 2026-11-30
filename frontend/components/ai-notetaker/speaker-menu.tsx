import { useEffect, useState, type ReactNode } from "react";
import toast from "react-hot-toast";
import { mutate } from "swr";
import { ArrowLeftRight, Check, Pencil } from "lucide-react";

import apiClient from "@/lib/apiClient";
import { cn } from "@/lib/utils";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { initials, speakerColour, type Conversation } from "@/lib/aiNotetaker/conversation";

/** PATCH speakers/ with {label: name}; the response is the whole conversation, so it replaces the cache. */
export function useRenameSpeakers(conversation: Conversation | null, workspaceId: string | undefined) {
  const [saving, setSaving] = useState(false);
  const names = conversation?.speaker_names || {};
  const canEdit = !!conversation && !!workspaceId && conversation.status === "ready" && Object.keys(names).length > 0;

  const save = async (speakerNames: Record<string, string>, done: string) => {
    if (!conversation || !workspaceId) return false;
    setSaving(true);
    try {
      const updated: Conversation = await apiClient.patch(
        `/v1/${workspaceId}/conversations/${conversation.id}/speakers/`,
        { speaker_names: speakerNames },
      );
      mutate(`/v1/${workspaceId}/conversations/${conversation.id}/`, updated, { revalidate: false });
      mutate((key) => typeof key === "string" && key.startsWith(`/v1/${workspaceId}/conversations/?`), undefined, { revalidate: true });
      toast.success(done);
      return true;
    } catch (error) {
      toast.error((error as Error)?.message || "Could not update the speakers.");
      return false;
    } finally {
      setSaving(false);
    }
  };

  const labelOf = (name: string) => Object.keys(names).find((label) => names[label] === name);

  const swap = (a: string, b: string) => {
    const labelA = labelOf(a);
    const labelB = labelOf(b);
    if (!labelA || !labelB) return Promise.resolve(false);
    return save({ [labelA]: b, [labelB]: a }, `Swapped ${a} and ${b}`);
  };

  const rename = (from: string, to: string) => {
    const label = labelOf(from);
    const name = to.trim();
    if (!label || !name || name === from) return Promise.resolve(false);
    if (Object.values(names).some((other) => other !== from && other.toLowerCase() === name.toLowerCase())) {
      toast.error(`${name} is already a speaker here. Swap them instead.`);
      return Promise.resolve(false);
    }
    return save({ [label]: name }, `Renamed to ${name}`);
  };

  return { canEdit, saving, swap, rename, names: Object.values(names) };
}

type SpeakerEditor = ReturnType<typeof useRenameSpeakers>;

/** Click a speaker's name to fix it: type the right name, or swap it with another voice. */
export function SpeakerMenu({
  speaker,
  editor,
  children,
}: {
  speaker: string;
  editor: SpeakerEditor;
  children: ReactNode;
}) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(speaker);
  useEffect(() => {
    if (open) setDraft(speaker);
  }, [open, speaker]);

  if (!editor.canEdit || !editor.names.includes(speaker)) return <>{children}</>;
  const others = editor.names.filter((name) => name !== speaker);

  const run = async (action: Promise<boolean>) => {
    if (await action) setOpen(false);
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <button
          type="button"
          title="Wrong name? Rename or swap"
          className="rounded-md decoration-dotted underline-offset-4 transition hover:text-foreground hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        >
          {children}
        </button>
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 rounded-xl p-2">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            run(editor.rename(speaker, draft));
          }}
          className="p-1"
        >
          <label className="mb-1.5 block text-[11px] font-medium text-muted-foreground">Who is this?</label>
          <div className="flex items-center gap-1.5">
            <input
              autoFocus
              value={draft}
              maxLength={64}
              onChange={(e) => setDraft(e.target.value)}
              className="h-8 min-w-0 flex-1 rounded-md border border-border bg-background px-2.5 text-[13px] outline-none focus:border-foreground/30"
            />
            <button
              type="submit"
              disabled={editor.saving || !draft.trim() || draft.trim() === speaker}
              className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md bg-foreground text-background transition hover:bg-foreground/90 disabled:opacity-40"
              aria-label="Save name"
            >
              <Check className="h-3.5 w-3.5" />
            </button>
          </div>
        </form>
        {others.length > 0 && (
          <div className="mt-1 border-t border-border/60 pt-1">
            {others.map((other) => (
              <button
                key={other}
                type="button"
                disabled={editor.saving}
                onClick={() => run(editor.swap(speaker, other))}
                className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left text-[13px] text-foreground/85 transition hover:bg-muted disabled:opacity-50"
              >
                <ArrowLeftRight className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                <span className="truncate">
                  Swap with <span className="font-medium text-foreground">{other}</span>
                </span>
              </button>
            ))}
          </div>
        )}
      </PopoverContent>
    </Popover>
  );
}

/** The speakers above the transcript: each one editable, with a one-tap swap when there are two. */
export function SpeakerBar({ speakers, editor }: { speakers: string[]; editor: SpeakerEditor }) {
  if (!editor.canEdit || speakers.length < 2) return null;
  return (
    <div className="mb-2 flex flex-wrap items-center gap-1.5">
      {speakers.map((speaker) => (
        <SpeakerMenu key={speaker} speaker={speaker} editor={editor}>
          <span className="inline-flex items-center gap-1.5 rounded-full border border-border/70 bg-background py-0.5 pl-0.5 pr-2.5 text-xs text-foreground/85">
            <span className={cn("flex h-5 w-5 items-center justify-center rounded-full text-[9px] font-semibold", speakerColour(speaker, speakers))}>
              {initials(speaker)}
            </span>
            {speaker}
            <Pencil className="h-2.5 w-2.5 text-muted-foreground/70" />
          </span>
        </SpeakerMenu>
      ))}
      {speakers.length === 2 && (
        <button
          type="button"
          disabled={editor.saving}
          onClick={() => editor.swap(speakers[0], speakers[1])}
          className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-medium text-muted-foreground transition hover:bg-muted hover:text-foreground disabled:opacity-50"
        >
          <ArrowLeftRight className="h-3 w-3" />
          Swap names
        </button>
      )}
    </div>
  );
}
