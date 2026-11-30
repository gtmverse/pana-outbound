/**
 * Browser side of ws/voice/ (docs/ai-notetaker.md): opens the microphone, streams
 * 100 ms PCM frames with a big-endian sequence header, and reports server updates.
 */
import apiClient from "@/lib/apiClient";

export type LiveTurn = {
  turnOrder: number;
  speaker: string | null;
  text: string;
  final: boolean;
  atSeconds: number;
};

export type RecorderEvents = {
  onStarted?: (conversationId: string) => void;
  onTurn?: (turn: LiveTurn) => void;
  onProgress?: (seconds: number) => void;
  onLevel?: (level: number) => void; // 0..1, about 30 times a second
  onMic?: (label: string) => void; // the input device the browser picked
  onError?: (code: string, message: string) => void;
  onStopped?: (conversationId: string) => void;
  onClosed?: (code: number) => void;
};

const FRAME_SECONDS = 0.1;

export function voiceSocketUrl(): string {
  const explicit = process.env.NEXT_PUBLIC_VOICE_WS_URL;
  if (explicit) return explicit;
  const api = process.env.NEXT_PUBLIC_API_URL || "http://localhost:8000/api";
  const url = new URL(api);
  url.protocol = url.protocol === "https:" ? "wss:" : "ws:";
  url.pathname = "/ws/voice/";
  return url.toString();
}

// Same-origin static file, not a blob: URL — the enforced CSP checks worklets against script-src.
const WORKLET_URL = "/ai-notetaker/pcm-framer.js";

export class VoiceRecorder {
  private socket: WebSocket | null = null;
  private context: AudioContext | null = null;
  private stream: MediaStream | null = null;
  private node: AudioWorkletNode | null = null;
  private seq = 0;
  private startedAt = 0;
  private conversationId = "";
  private pending: ArrayBuffer[] = [];

  constructor(private events: RecorderEvents) {}

  async start(opts: { workspaceId: string; leadId?: string }): Promise<void> {
    // Ask for the microphone first: the server closes the socket if "start" takes over 5 s.
    this.stream = await navigator.mediaDevices.getUserMedia({
      audio: { channelCount: 1, echoCancellation: false, noiseSuppression: false, autoGainControl: false },
    });
    this.events.onMic?.(this.stream.getAudioTracks()[0]?.label || "");
    this.context = new AudioContext();
    const targetRate = this.context.sampleRate === 48000 ? 48000 : 16000;
    await this.context.audioWorklet.addModule(WORKLET_URL);

    const token = await apiClient.getAccessToken();
    const socket = new WebSocket(voiceSocketUrl());
    socket.binaryType = "arraybuffer";
    this.socket = socket;

    await new Promise<void>((resolve, reject) => {
      socket.onopen = () => resolve();
      socket.onerror = () => reject(new Error("Could not connect to the voice server."));
    });

    socket.onmessage = (event) => this.handleMessage(event.data);
    socket.onclose = (event) => {
      this.releaseAudio();
      this.events.onClosed?.(event.code);
    };
    socket.send(
      JSON.stringify({
        type: "start",
        token,
        workspace_id: opts.workspaceId,
        ...(opts.leadId ? { lead_id: opts.leadId } : {}),
        consent: true,
        sample_rate: targetRate,
        encoding: "pcm_s16le",
        channels: 1,
        timezone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      }),
    );

    const source = this.context.createMediaStreamSource(this.stream);
    this.node = new AudioWorkletNode(this.context, "pcm-framer", {
      processorOptions: { targetRate, frameSeconds: FRAME_SECONDS },
    });
    this.node.port.onmessage = ({ data }) => {
      if (typeof data.level === "number") this.events.onLevel?.(data.level);
      if (data.frame) this.sendFrame(data.frame as ArrayBuffer);
    };
    source.connect(this.node);
    this.startedAt = performance.now();
  }

  stop(): void {
    if (this.socket?.readyState === WebSocket.OPEN) {
      this.socket.send(JSON.stringify({ type: "stop", mic: { noise_mode: "off", noise_suppression: false } }));
    }
    // Stop sending audio now; the server finishes the transcript and closes the socket.
    this.releaseAudio();
  }

  abort(): void {
    this.releaseAudio();
    this.socket?.close();
  }

  private sendFrame(pcm: ArrayBuffer): void {
    if (this.socket?.readyState !== WebSocket.OPEN) return;
    if (!this.conversationId) {
      this.pending.push(pcm); // the opening words, until "started" arrives
      return;
    }
    const message = new Uint8Array(4 + pcm.byteLength);
    new DataView(message.buffer).setUint32(0, this.seq++, false);
    message.set(new Uint8Array(pcm), 4);
    this.socket.send(message.buffer);
  }

  private handleMessage(raw: unknown): void {
    if (typeof raw !== "string") return;
    let update: any;
    try {
      update = JSON.parse(raw);
    } catch {
      return;
    }
    switch (update.kind) {
      case "started":
        this.conversationId = update.conversation_id;
        this.pending.splice(0).forEach((pcm) => this.sendFrame(pcm));
        this.events.onStarted?.(update.conversation_id);
        break;
      case "transcript":
        this.events.onTurn?.({
          turnOrder: update.turn_order,
          speaker: update.speaker,
          text: update.text,
          final: update.final,
          atSeconds: (performance.now() - this.startedAt) / 1000,
        });
        break;
      case "progress":
        this.events.onProgress?.(update.seconds);
        break;
      case "error":
        this.events.onError?.(update.code, update.message);
        break;
      case "stopped":
        this.events.onStopped?.(update.conversation_id);
        break;
    }
  }

  private releaseAudio(): void {
    this.node?.disconnect();
    this.node = null;
    this.stream?.getTracks().forEach((track) => track.stop());
    this.stream = null;
    this.context?.close().catch(() => undefined);
    this.context = null;
  }
}
