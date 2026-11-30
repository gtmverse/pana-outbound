import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/router";
import useSWR, { mutate } from "swr";
import toast from "react-hot-toast";
import { CalendarDays, Check, ChevronLeft, Clock3, Loader2, Trash2, UserRound } from "lucide-react";

import MainLayout from "@/components/main-layout";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import apiClient from "@/lib/apiClient";
import { CapturePanel, type CaptureState } from "@/components/ai-notetaker/capture-panel";
import { HistoryList } from "@/components/ai-notetaker/history-list";
import { SpeakerTimeline } from "@/components/ai-notetaker/speaker-timeline";
import { TranscriptPanel, type NotetakerTab } from "@/components/ai-notetaker/transcript-panel";
import { VoiceRecorder, type LiveTurn } from "@/lib/aiNotetaker/recorder";
import {
  contactLine,
  linesFromSegments,
  shortDuration,
  type Conversation,
  type TranscriptLine,
} from "@/lib/aiNotetaker/conversation";

const ENABLED = process.env.NEXT_PUBLIC_AI_NOTETAKER === "1";
const POLL_MS = 5000;
// Processing normally ends within a minute or two. Past this, say so and poll less often:
// the usual cause is no Celery worker taking the post-session task.
const STALLED_MS = 3 * 60 * 1000;
const STALLED_POLL_MS = 30000;
const STALLED_MESSAGE =
  "Processing is taking longer than usual. The transcript is saved; the summary appears here once it's done.";

function processingSince(conversation: Conversation): number {
  return Date.parse(conversation.ended_at || conversation.started_at || "");
}
// Below about -50 dBFS for this long = the browser is getting no sound from the mic.
const SILENT_LEVEL = 0.003;
const SILENT_MS = 3000;
// Socket closes that end the session before "stopped" (docs/ai-notetaker.md).
const CLOSE_MESSAGES: Record<number, string> = {
  4001: "Your session expired. Log in again and retry.",
  4400: "The recording could not start.",
  4403: "You can't record in this workspace. Voice recording requires a team plan or an active individual subscription.",
  4408: "The voice server didn't get the start in time. Try again.",
  1011: "The recording could not be saved.",
};

function micErrorMessage(error: unknown): string {
  const name = (error as { name?: string })?.name;
  if (name === "NotAllowedError") return "Microphone access was blocked. Allow it in the browser and try again.";
  if (name === "NotFoundError") return "No microphone was found.";
  return (error as Error)?.message || "Could not start the recording.";
}

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  return new Date(iso).toLocaleDateString("en-US", { weekday: "short", month: "short", day: "numeric" });
}

export default function AiNotetakerPage() {
  const router = useRouter();
  const workspaceId = router.query.workspaceId as string | undefined;
  const conversationId = router.query.id as string | undefined;

  const { data: conversation } = useSWR<Conversation>(
    workspaceId && conversationId ? `/v1/${workspaceId}/conversations/${conversationId}/` : null,
    (url: string) => apiClient.get(url),
    {
      refreshInterval: (latest) => {
        if (!latest || latest.status === "live") return POLL_MS;
        if (latest.status !== "processing") return 0;
        return Date.now() - processingSince(latest) > STALLED_MS ? STALLED_POLL_MS : POLL_MS;
      },
    },
  );

  // Processing that has run past STALLED_MS: tell the user instead of a spinner with no end.
  const [stalled, setStalled] = useState(false);
  useEffect(() => {
    setStalled(false);
    if (conversation?.status !== "processing") return;
    const since = processingSince(conversation);
    if (Number.isNaN(since)) return;
    const timer = window.setTimeout(() => setStalled(true), Math.max(0, since + STALLED_MS - Date.now()));
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [conversation?.id, conversation?.status, conversation?.ended_at]);

  const recorderRef = useRef<VoiceRecorder | null>(null);
  const levelRef = useRef(0);
  const [recState, setRecState] = useState<"idle" | "connecting" | "recording" | "finishing">("idle");
  const [seconds, setSeconds] = useState(0);
  const [turns, setTurns] = useState<Map<number, LiveTurn>>(new Map());
  const [message, setMessage] = useState("");
  const [micLabel, setMicLabel] = useState("");
  const [silent, setSilent] = useState(false);
  const lastSoundAtRef = useRef(0);
  // The conversation just recorded on this page: celebrate when its summary lands.
  const awaitingIdRef = useRef("");
  const [summaryReadyKey, setSummaryReadyKey] = useState(0);
  // A recording made here that the user has not kept or discarded yet; leaving asks first.
  const [pendingId, setPendingId] = useState("");
  // `live`: asked while still recording, so Save / Discard first stop the recording.
  const [leave, setLeave] = useState<{ run: () => void; live?: boolean } | null>(null);
  const [discarding, setDiscarding] = useState(false);
  const bypassGuardRef = useRef(false);
  // What to do once the server confirms the stop asked for from the Save / Discard dialog.
  const afterStopRef = useRef<{ kind: "save" | "discard"; run: () => void } | null>(null);
  // Detail view tab; the recordings list is its own landing screen.
  const [tab, setTab] = useState<NotetakerTab>("transcript");

  const isLive = recState !== "idle";

  const guard = (run: () => void) => {
    if (isLive) setLeave({ run, live: true });
    else if (pendingId) setLeave({ run });
    else run();
  };

  // Leaving through the sidebar or any link: pause the navigation and ask Save / Discard.
  useEffect(() => {
    if (!pendingId && !isLive) return;
    const onRouteChange = (url: string) => {
      if (bypassGuardRef.current || url.split("?")[0] === window.location.pathname) return;
      setLeave({ run: () => router.push(url), live: isLive });
      router.events.emit("routeChangeError");
      throw "Navigation paused: save or discard the recording first.";
    };
    router.events.on("routeChangeStart", onRouteChange);
    // The browser's own back / forward (and mouse back buttons): the address has already
    // changed, so put this page's address back and ask first. Leaving mid-recording would
    // otherwise close the socket, and the server would summarise it unasked.
    router.beforePopState(({ as }) => {
      if (bypassGuardRef.current) return true;
      window.history.pushState(window.history.state, "", router.asPath);
      setLeave({ run: () => router.push(as), live: isLive });
      return false;
    });
    return () => {
      router.events.off("routeChangeStart", onRouteChange);
      router.beforePopState(() => true);
    };
  }, [pendingId, isLive, router]);

  const runLeaving = (run?: () => void) => {
    bypassGuardRef.current = true;
    run?.();
    window.setTimeout(() => {
      bypassGuardRef.current = false;
    }, 0);
  };

  const finishLeaving = () => {
    const run = leave?.run;
    setLeave(null);
    setPendingId("");
    runLeaving(run);
  };

  // Right after Stop the server may still be closing the recording (409 "live"): try again shortly.
  const deleteConversation = async (id: string) => {
    for (let attempt = 0; ; attempt++) {
      try {
        await apiClient.delete(`/v1/${workspaceId}/conversations/${id}/`);
        break;
      } catch (error) {
        if ((error as { code?: string }).code !== "live" || attempt >= 4) throw error;
        await new Promise((resolve) => window.setTimeout(resolve, 1000));
      }
    }
    toast.success("Recording discarded");
    mutate((key) => typeof key === "string" && key.includes("/conversations/"), undefined, { revalidate: true });
  };

  const discard = async () => {
    if (!workspaceId || !pendingId) return;
    setDiscarding(true);
    try {
      await deleteConversation(pendingId);
      finishLeaving();
    } catch (error) {
      toast.error((error as Error)?.message || "Could not discard the recording.");
    } finally {
      setDiscarding(false);
    }
  };

  // Still recording: stop first; the choice runs once the server confirms the stop.
  const stopThenLeave = (kind: "save" | "discard") => {
    afterStopRef.current = { kind, run: leave?.run || (() => undefined) };
    setLeave(null);
    stop();
  };

  const afterStop = async (id: string) => {
    const after = afterStopRef.current;
    afterStopRef.current = null;
    if (!after) return false;
    if (after.kind === "discard") {
      try {
        await deleteConversation(id);
      } catch (error) {
        toast.error((error as Error)?.message || "Could not discard the recording. It's in Notes.");
      }
    } else {
      toast.success("Recording saved. The summary will be ready in Notes.");
    }
    runLeaving(after.run);
    return true;
  };

  useEffect(() => {
    if (!conversation || conversation.id !== awaitingIdRef.current) return;
    if (conversation.status === "ready") {
      awaitingIdRef.current = "";
      setSummaryReadyKey((key) => key + 1);
      toast.success(
        conversation.analysis?.nothing_to_summarise ? "Done. Too little clear speech to summarise." : "Summary ready",
        { icon: "✨" },
      );
    } else if (conversation.status === "failed") {
      awaitingIdRef.current = "";
    }
  }, [conversation]);

  const openConversation = useCallback(
    (id: string) => {
      router.replace({ pathname: router.pathname, query: { workspaceId, id } }, undefined, { shallow: true });
    },
    [router, workspaceId],
  );

  const start = async () => {
    if (!workspaceId) return;
    setMessage("");
    setTurns(new Map());
    setSeconds(0);
    setRecState("connecting");
    let startedId = "";
    let stopped = false;
    const recorder = new VoiceRecorder({
      onStarted: (id) => {
        startedId = id;
        lastSoundAtRef.current = performance.now();
        setRecState("recording");
      },
      onProgress: setSeconds,
      onMic: setMicLabel,
      onLevel: (level) => {
        levelRef.current = Math.max(levelRef.current, level);
        if (level > SILENT_LEVEL) lastSoundAtRef.current = performance.now();
      },
      onTurn: (turn) =>
        setTurns((prev) => {
          const next = new Map(prev);
          const before = prev.get(turn.turnOrder);
          next.set(turn.turnOrder, { ...turn, atSeconds: before?.atSeconds ?? turn.atSeconds });
          return next;
        }),
      onError: (code, text) => {
        if (code === "transcription_unavailable") setMessage("Live text paused. The recording continues and is transcribed after you stop.");
        else if (code !== "gap") setMessage(text);
      },
      onStopped: async (id) => {
        stopped = true;
        recorderRef.current = null;
        setRecState("idle");
        if (await afterStop(id)) return; // stopped from the Save / Discard dialog
        awaitingIdRef.current = id;
        setPendingId(id);
        openConversation(id);
      },
      onClosed: async (code) => {
        if (stopped) return;
        recorderRef.current = null;
        setRecState("idle");
        if (startedId && (await afterStop(startedId))) return;
        if (startedId) {
          // A server close code means it ended the session on purpose (1011: saving failed); anything
          // else is a dropped connection, and the server still saves everything it got.
          setMessage(CLOSE_MESSAGES[code] || "The connection dropped. What was recorded is being processed.");
          awaitingIdRef.current = startedId;
          setPendingId(startedId);
          openConversation(startedId);
        } else {
          setMessage(CLOSE_MESSAGES[code] || "Could not connect to the voice server.");
        }
      },
    });
    recorderRef.current = recorder;
    try {
      await recorder.start({ workspaceId });
    } catch (error) {
      recorder.abort();
      recorderRef.current = null;
      setRecState("idle");
      setMessage(micErrorMessage(error));
    }
  };

  const stop = () => {
    setRecState("finishing");
    recorderRef.current?.stop();
  };

  const startNew = () => {
    setTurns(new Map());
    setSeconds(0);
    setMessage("");
    router.replace({ pathname: router.pathname, query: { workspaceId } }, undefined, { shallow: true });
  };

  // Don't lose a recording to a closed tab or a route change.
  useEffect(() => {
    if (!isLive) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [isLive]);

  useEffect(() => () => recorderRef.current?.abort(), []);

  useEffect(() => {
    if (recState !== "recording") {
      setSilent(false);
      return;
    }
    const timer = window.setInterval(() => {
      setSilent(performance.now() - lastSoundAtRef.current > SILENT_MS);
    }, 500);
    return () => window.clearInterval(timer);
  }, [recState]);

  const silenceWarning = silent
    ? `No sound from ${micLabel ? `"${micLabel}"` : "the microphone"}. Check it isn't muted, or pick another mic (lock icon in the address bar → Microphone), then start again.`
    : "";

  const liveLines: TranscriptLine[] = useMemo(
    () =>
      [...turns.values()]
        .sort((a, b) => a.turnOrder - b.turnOrder)
        .map((turn) => ({
          key: `live-${turn.turnOrder}`,
          speaker: turn.speaker || "…",
          text: turn.text,
          atSeconds: turn.atSeconds,
          final: turn.final,
        })),
    [turns],
  );

  const savedLines = useMemo(() => linesFromSegments(conversation?.segments || []), [conversation?.segments]);
  const lines = isLive || (!savedLines.length && liveLines.length) ? liveLines : savedLines;

  let captureState: CaptureState = recState;
  if (!isLive && conversationId) {
    if (!conversation || conversation.status === "live" || conversation.status === "processing") captureState = "processing";
    else captureState = conversation.status;
  }
  const shownSeconds = isLive ? seconds : conversation?.duration_seconds || 0;

  if (!ENABLED) {
    return <p className="p-10 text-center text-sm text-muted-foreground">AI Notetaker is not enabled.</p>;
  }

  const title = isLive
    ? "New conversation"
    : conversation?.title || (conversationId ? (conversation?.status === "ready" ? "Untitled conversation" : "Processing…") : "New conversation");

  const busy = recState === "connecting" || recState === "finishing";
  const contact = !isLive && conversation ? contactLine(conversation) : "";
  const showTimeline = !isLive && conversation?.status === "ready" && !!conversation.segments?.length;

  const leaveDialog = (
      <AlertDialog open={!!leave} onOpenChange={(open) => !open && !discarding && setLeave(null)}>
        <AlertDialogContent className="rounded-xl">
          <AlertDialogHeader>
            <AlertDialogTitle>{leave?.live ? "Stop and save this recording?" : "Save this recording?"}</AlertDialogTitle>
            <AlertDialogDescription>
              {leave?.live
                ? "You're still recording. Save stops it and keeps the transcript and summary in your recordings. Discard stops it and deletes it for good."
                : "Save keeps the transcript and summary in your recordings. Discard deletes them for good."}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="gap-2 sm:gap-2">
            <button
              type="button"
              onClick={() => (leave?.live ? stopThenLeave("discard") : discard())}
              disabled={discarding}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium text-red-600 transition hover:bg-red-500/10 disabled:cursor-not-allowed disabled:opacity-40"
            >
              {discarding ? <Loader2 className="h-4 w-4 animate-spin" /> : <Trash2 className="h-4 w-4" />}
              Discard
            </button>
            <button
              type="button"
              onClick={() => {
                if (leave?.live) {
                  stopThenLeave("save");
                  return;
                }
                toast.success("Recording saved");
                finishLeaving();
              }}
              disabled={discarding}
              className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90 disabled:opacity-50"
            >
              <Check className="h-4 w-4" />
              Save
            </button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
  );

  // Landing: every recording in the workspace, with one obvious way to start a new one.
  if (!isLive && !conversationId) {
    const recordButton = (
      <button
        type="button"
        onClick={start}
        className="inline-flex h-9 items-center justify-center gap-2 rounded-lg bg-foreground px-4 text-sm font-medium text-background transition hover:bg-foreground/90"
      >
        <span className="h-2.5 w-2.5 rounded-full bg-red-500" />
        Record conversation
      </button>
    );
    return (
      <div className="flex flex-col px-4 py-5 sm:px-8 sm:py-6 lg:h-[calc(100vh-4rem)]">
        <header className="flex flex-wrap items-center justify-between gap-4 pb-5">
          <div className="min-w-0">
            <h1 className="text-lg font-semibold tracking-tight text-foreground">Conversations</h1>
            <p className="text-xs text-muted-foreground">
              Record booth chats and meetings. You get the transcript, a summary and the lead.
            </p>
          </div>
          {recordButton}
        </header>
        {message && (
          <p className="mb-4 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs text-red-700 dark:border-red-900 dark:bg-red-950/40 dark:text-red-300">
            {message}
          </p>
        )}
        <div className="flex min-h-[420px] flex-1 flex-col overflow-hidden rounded-xl border border-border/60 bg-background px-6 pt-4 lg:min-h-0">
          <HistoryList
            workspaceId={workspaceId}
            activeId={undefined}
            onOpen={(id) => {
              setMessage("");
              setTab("summary");
              openConversation(id);
            }}
            onDeleted={(id) => {
              if (id === pendingId) setPendingId("");
            }}
            emptyAction={recordButton}
          />
        </div>
        {leaveDialog}
      </div>
    );
  }

  return (
    <div className="flex flex-col px-4 py-5 sm:px-8 sm:py-6 lg:h-[calc(100vh-4rem)]">
      {/* Header */}
      <header className="flex items-center gap-3 pb-5">
        <button
          type="button"
          onClick={() => {
            if (busy) return;
            // Back returns to the recordings list; while recording, guard() asks Save / Discard first.
            guard(() => {
              startNew();
              setTab("transcript");
            });
          }}
          disabled={busy}
          className="-ml-2 flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-muted hover:text-foreground disabled:opacity-40"
          aria-label="Back"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>
        <div className="min-w-0">
          <h1 className="truncate text-lg font-semibold tracking-tight text-foreground">{title}</h1>
          <div className="flex flex-wrap items-center gap-x-1.5 text-xs text-muted-foreground">
            {contact && (
              <>
                <span className="flex items-center gap-1">
                  <UserRound className="h-3 w-3" />
                  {contact}
                </span>
                <span className="opacity-40">·</span>
              </>
            )}
            <span className="flex items-center gap-1" suppressHydrationWarning>
              <CalendarDays className="h-3 w-3" />
              {formatDate(conversation?.recorded_at || conversation?.started_at) || formatDate(new Date().toISOString())}
            </span>
            <span className="opacity-40">·</span>
            <span className="flex items-center gap-1 tabular-nums">
              <Clock3 className="h-3 w-3" />
              {shortDuration(shownSeconds)}
            </span>
          </div>
        </div>
      </header>

      {/* Body */}
      <div className="grid min-h-0 flex-1 overflow-hidden rounded-xl border border-border/60 bg-background lg:grid-cols-[minmax(0,1fr)_minmax(0,0.85fr)]">
        <div className="flex min-h-[420px] flex-col border-b border-border/60 px-6 pt-4 lg:min-h-0 lg:border-b-0 lg:border-r">
          <TranscriptPanel
            conversation={conversation || null}
            lines={lines}
            workspaceId={workspaceId}
            stage={captureState === "processing" || captureState === "finishing" ? captureState : null}
            summaryReadyKey={summaryReadyKey}
            recording={isLive}
            tab={tab}
            onTabChange={setTab}
            emptyText={
              isLive
                ? "Listening… what people say appears here."
                : conversationId
                  ? "The transcript appears once the recording is processed."
                  : "Start a recording to see the live transcript here."
            }
          />
        </div>
        <div className="flex min-h-0 flex-col overflow-y-auto">
          <CapturePanel
            state={captureState}
            seconds={shownSeconds}
            levelRef={levelRef}
            onStart={start}
            onStop={stop}
            onNew={() =>
              guard(() => {
                startNew();
                start();
              })
            }
            micLabel={isLive ? micLabel : ""}
            message={
              captureState === "failed"
                ? conversation?.error_message
                : silenceWarning || message || (stalled && !isLive ? STALLED_MESSAGE : "")
            }
          />
          {showTimeline && (
            <div className="border-t border-border/60 px-6 pt-4 pb-6">
              <SpeakerTimeline conversation={conversation || null} />
            </div>
          )}
        </div>
      </div>

      {leaveDialog}
    </div>
  );
}

AiNotetakerPage.getLayout = function getLayout(page) {
  return <MainLayout>{page}</MainLayout>;
};
