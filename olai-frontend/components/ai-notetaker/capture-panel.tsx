import { useEffect, useRef, type MutableRefObject } from "react";
import { Loader2, Square, TriangleAlert } from "lucide-react";

export type CaptureState = "idle" | "connecting" | "recording" | "finishing" | "processing" | "ready" | "failed";

const POINTS = 48;

function longClock(seconds: number): string {
  const total = Math.max(0, Math.floor(seconds || 0));
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(Math.floor(total / 3600))}:${pad(Math.floor((total % 3600) / 60))}:${pad(total % 60)}`;
}

/**
 * Two smooth wave lines (dark + light) whose height follows the live mic level (0..1).
 * Calm and low when not recording.
 */
function VoiceWave({ levelRef, active }: { levelRef: MutableRefObject<number>; active: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const history: number[] = Array(POINTS).fill(0);
    let frame = 0;
    let tick = 0;
    let phase = 0;

    const line = (ctx: CanvasRenderingContext2D, width: number, height: number, shift: number, scale: number, colour: string, lineWidth: number) => {
      const mid = height / 2;
      const step = width / (POINTS - 1);
      const y = (i: number) => {
        const idle = active ? 0.06 : 0.03;
        const amp = Math.max(idle, history[i]) * scale * (height / 2 - 4);
        return mid + Math.sin(i * 0.9 + phase + shift) * amp;
      };
      ctx.beginPath();
      ctx.moveTo(0, y(0));
      for (let i = 1; i < POINTS; i++) {
        const xMid = (i - 0.5) * step;
        ctx.quadraticCurveTo((i - 1) * step, y(i - 1), xMid, (y(i - 1) + y(i)) / 2);
      }
      ctx.lineTo(width, y(POINTS - 1));
      ctx.strokeStyle = colour;
      ctx.lineWidth = lineWidth;
      ctx.lineJoin = "round";
      ctx.lineCap = "round";
      ctx.stroke();
    };

    const draw = () => {
      const ctx = canvas.getContext("2d");
      if (!ctx) return;
      const { width, height } = canvas.getBoundingClientRect();
      const ratio = window.devicePixelRatio || 1;
      if (canvas.width !== Math.round(width * ratio)) {
        canvas.width = Math.round(width * ratio);
        canvas.height = Math.round(height * ratio);
      }
      if (active && tick++ % 3 === 0) {
        history.push(Math.min(1, Math.sqrt(levelRef.current) * 1.5));
        history.shift();
        levelRef.current *= 0.6;
      }
      phase += active ? 0.06 : 0.015;
      ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
      ctx.clearRect(0, 0, width, height);
      const colour = getComputedStyle(canvas).color;
      ctx.globalAlpha = 0.2;
      line(ctx, width, height, 1.7, 0.75, colour, 1.25);
      ctx.globalAlpha = 0.85;
      line(ctx, width, height, 0, 1, colour, 1.5);
      ctx.globalAlpha = 1;
      frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    return () => cancelAnimationFrame(frame);
  }, [active, levelRef]);

  return <canvas ref={canvasRef} className="h-20 w-full text-foreground" />;
}

export function CapturePanel({
  state,
  seconds,
  levelRef,
  onStart,
  onStop,
  onNew,
  message,
  micLabel,
}: {
  state: CaptureState;
  seconds: number;
  levelRef: MutableRefObject<number>;
  onStart: () => void;
  onStop: () => void;
  onNew: () => void;
  message?: string;
  micLabel?: string;
}) {
  const recording = state === "recording";
  const showWave = state !== "idle" && state !== "failed";

  const label =
    state === "recording"
      ? "Recording…"
      : state === "connecting"
        ? "Connecting…"
        : state === "finishing"
          ? "Saving…"
          : state === "processing"
            ? "Processing…"
            : state === "ready"
              ? "Recorded"
              : state === "failed"
                ? "Failed"
                : "Ready to record";

  const canRecord = state === "idle" || state === "ready" || state === "failed";

  return (
    <div className="flex min-h-[320px] w-full flex-col px-6 py-6">
      <div className="flex items-center justify-center gap-2 text-[11px] font-medium uppercase tracking-[0.12em] text-muted-foreground">
        {recording && <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />}
        {state === "failed" && <TriangleAlert className="h-3.5 w-3.5 text-amber-500" />}
        {label}
      </div>
      {micLabel && <p className="mx-auto mt-1 max-w-xs truncate text-[11px] text-muted-foreground/70">{micLabel}</p>}

      <div className="flex flex-1 flex-col items-center justify-center gap-6 py-4">
        {showWave && (
          <div className="w-full max-w-sm">
            <VoiceWave levelRef={levelRef} active={recording} />
          </div>
        )}

        <p className="text-5xl font-extralight tabular-nums tracking-tight text-foreground">{longClock(seconds)}</p>

        {canRecord && (
          <div className="flex flex-col items-center gap-2.5">
            <button
              type="button"
              onClick={state === "idle" ? onStart : onNew}
              className="group flex h-14 w-14 items-center justify-center rounded-full border border-border bg-background transition hover:border-foreground/30"
              aria-label={state === "idle" ? "Start recording" : "New recording"}
            >
              <span className="h-5 w-5 rounded-full bg-red-500 transition-transform group-hover:scale-110" />
            </button>
            <span className="text-xs text-muted-foreground">{state === "idle" ? "Start recording" : "New recording"}</span>
          </div>
        )}

        {(recording || state === "connecting") && (
          <button
            type="button"
            onClick={onStop}
            disabled={!recording}
            className="flex h-9 items-center gap-2 rounded-full border border-border bg-background px-4 text-[13px] font-medium text-foreground transition hover:bg-muted disabled:opacity-60"
          >
            {recording ? <Square className="h-3 w-3 fill-red-500 text-red-500" /> : <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            {recording ? "Stop and summarise" : "Connecting…"}
          </button>
        )}

        {(state === "finishing" || state === "processing") && (
          <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />
        )}
      </div>

      {message && <p className="mx-auto max-w-sm text-center text-xs leading-relaxed text-amber-600 dark:text-amber-500">{message}</p>}
    </div>
  );
}
