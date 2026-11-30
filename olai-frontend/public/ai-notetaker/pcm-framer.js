// AudioWorklet for lib/aiNotetaker/recorder.ts. Served as a same-origin file because the
// production CSP checks worklets against script-src, which does not allow blob: URLs.
// Converts the context's float samples to PCM16 at the target rate and posts one frame at a time.
class PcmFramer extends AudioWorkletProcessor {
  constructor(options) {
    super();
    const { targetRate, frameSeconds } = options.processorOptions;
    this.ratio = sampleRate / targetRate;
    this.frameSize = Math.round(targetRate * frameSeconds);
    this.frame = new Int16Array(this.frameSize);
    this.filled = 0;
    this.pos = 0;
    this.prev = 0;
  }
  process(inputs) {
    const input = inputs[0] && inputs[0][0];
    if (!input) return true;
    let peak = 0;
    for (let i = 0; i < input.length; i++) peak = Math.max(peak, Math.abs(input[i]));
    this.port.postMessage({ level: peak });
    while (this.pos < input.length) {
      const i = Math.floor(this.pos);
      const frac = this.pos - i;
      const a = i === 0 ? this.prev : input[i - 1];
      const b = input[i];
      const s = Math.max(-1, Math.min(1, a + (b - a) * frac));
      this.frame[this.filled++] = s < 0 ? s * 0x8000 : s * 0x7fff;
      if (this.filled === this.frameSize) {
        this.port.postMessage({ frame: this.frame.buffer }, [this.frame.buffer]);
        this.frame = new Int16Array(this.frameSize);
        this.filled = 0;
      }
      this.pos += this.ratio;
    }
    this.pos -= input.length;
    this.prev = input[input.length - 1];
    return true;
  }
}
registerProcessor("pcm-framer", PcmFramer);
