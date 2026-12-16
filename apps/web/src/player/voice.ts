/**
 * Voice effects for a clip's sound: pitch shifts (played through the
 * time-stretcher so the timing stays put) and character filters built from
 * plain Web Audio nodes, so playback and export sound the same.
 */
export interface VoicePreset {
  id: string;
  label: string;
  hint: string;
  /** Pitch shift in semitones (0 = none). */
  semitones: number;
}

export const VOICES: readonly VoicePreset[] = [
  { id: "deep", label: "Deep", hint: "Four semitones lower", semitones: -4 },
  { id: "high", label: "High", hint: "Four semitones higher", semitones: 4 },
  { id: "chipmunk", label: "Chipmunk", hint: "Nine semitones higher", semitones: 9 },
  { id: "robot", label: "Robot", hint: "Metallic and buzzing", semitones: 0 },
  { id: "telephone", label: "Telephone", hint: "Thin, as if on a phone call", semitones: 0 },
  { id: "radio", label: "Radio", hint: "Narrow and a little gritty", semitones: 0 },
  { id: "megaphone", label: "Megaphone", hint: "Loud, narrow and distorted", semitones: 0 },
  { id: "underwater", label: "Underwater", hint: "Muffled and dull", semitones: 0 },
  { id: "monster", label: "Monster", hint: "Eight semitones lower and growling", semitones: -8 },
  { id: "echo", label: "Echo", hint: "Each word repeats, fading away", semitones: 0 },
  { id: "cave", label: "Cave", hint: "Dark, booming echoes", semitones: 0 },
];

/** Playback-rate factor of a voice's pitch shift (1 = none). */
export function voiceRatio(id: string | undefined): number {
  const v = VOICES.find((p) => p.id === id);
  return v?.semitones ? 2 ** (v.semitones / 12) : 1;
}

/**
 * How to play a clip: the rate each buffer plays at and the speed to
 * time-stretch by first so that, together, timing follows `speed` and pitch
 * follows the voice (and the speed too when the clip plays like tape).
 */
export function playPlan(speed: number, keepPitch: boolean, voice: string | undefined): { rate: number; stretch: number } {
  const rate = voiceRatio(voice) * (keepPitch ? 1 : speed);
  return { rate, stretch: speed / rate };
}

/** A soft-clip curve; `k` sets how hard it bites. */
function drive(k: number): Float32Array<ArrayBuffer> {
  const n = 1024;
  const c = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    c[i] = Math.tanh(k * x) / Math.tanh(k);
  }
  return c;
}

function band(ctx: BaseAudioContext, type: BiquadFilterType, hz: number, q = 0.7): BiquadFilterNode {
  const f = ctx.createBiquadFilter();
  f.type = type;
  f.frequency.value = hz;
  f.Q.value = q;
  return f;
}

/** Echo times and levels of a voice, in seconds and 0..1. */
export interface EchoPlan {
  delay: number;
  feedback: number;
  wet: number;
}

/** How loud the nth repeat (1 = first) of an echo is, as a share of the dry sound. */
export function echoRepeat(e: EchoPlan, n: number): number {
  return e.wet * e.feedback ** (n - 1);
}

/** A dry path plus a delay that feeds back through a low-pass, both into `to`. */
function echo(ctx: BaseAudioContext, to: AudioNode, delay: number, feedback: number, wet: number, tone: number): { input: AudioNode; nodes: AudioNode[] } {
  const input = ctx.createGain();
  const d = ctx.createDelay(1);
  d.delayTime.value = delay;
  const fb = ctx.createGain();
  fb.gain.value = feedback;
  const lp = band(ctx, "lowpass", tone);
  const w = ctx.createGain();
  w.gain.value = wet;
  input.connect(to);
  input.connect(d);
  d.connect(lp);
  lp.connect(fb);
  fb.connect(d);
  lp.connect(w);
  w.connect(to);
  return { input, nodes: [input, d, fb, lp, w] };
}

/**
 * The character filter of a voice, feeding `to`; null when the voice has
 * none (pitch-only voices or off). Returns its input and every node made.
 */
export function voiceChain(ctx: BaseAudioContext, voice: string | undefined, to: AudioNode): { input: AudioNode; nodes: AudioNode[] } | null {
  const chain = (nodes: AudioNode[]) => {
    for (let i = 0; i < nodes.length - 1; i++) nodes[i]!.connect(nodes[i + 1]!);
    nodes[nodes.length - 1]!.connect(to);
    return { input: nodes[0]!, nodes };
  };
  const shaper = (k: number, gain: number) => {
    const s = ctx.createWaveShaper();
    s.curve = drive(k);
    s.oversample = "2x";
    const g = ctx.createGain();
    g.gain.value = gain;
    s.connect(g);
    return [s, g] as const;
  };
  switch (voice) {
    case "telephone":
      return chain([band(ctx, "highpass", 400), band(ctx, "highpass", 400), band(ctx, "lowpass", 3200), band(ctx, "lowpass", 3200), ...shaper(1.5, 1.1)]);
    case "radio":
      return chain([band(ctx, "highpass", 500), band(ctx, "lowpass", 4500), band(ctx, "peaking", 1800, 1.2), ...shaper(2.5, 0.9)]);
    case "megaphone": {
      const peak = band(ctx, "peaking", 1500, 1.5);
      peak.gain.value = 8;
      return chain([band(ctx, "highpass", 600), band(ctx, "lowpass", 3500), peak, ...shaper(6, 0.55)]);
    }
    case "monster": {
      const shelf = band(ctx, "lowshelf", 180);
      shelf.gain.value = 6;
      return chain([shelf, ...shaper(2, 0.8)]);
    }
    case "echo":
      return echo(ctx, to, 0.28, 0.42, 0.55, 12000);
    case "cave":
      return echo(ctx, to, 0.16, 0.62, 0.6, 1800);
    case "underwater":
      return chain([band(ctx, "lowpass", 450, 3), band(ctx, "lowpass", 900)]);
    case "robot": {
      // Ring modulation at 50 Hz, then a short metallic comb.
      const input = ctx.createGain();
      const ring = ctx.createGain();
      ring.gain.value = 0;
      const osc = ctx.createOscillator();
      osc.frequency.value = 50;
      osc.connect(ring.gain);
      osc.start();
      input.connect(ring);
      const comb = ctx.createDelay(0.05);
      comb.delayTime.value = 0.012;
      const fb = ctx.createGain();
      fb.gain.value = 0.55;
      const out = ctx.createGain();
      out.gain.value = 1.4;
      ring.connect(out);
      ring.connect(comb);
      comb.connect(fb);
      fb.connect(comb);
      comb.connect(out);
      out.connect(to);
      return { input, nodes: [input, ring, osc, comb, fb, out] };
    }
    default:
      return null;
  }
}
