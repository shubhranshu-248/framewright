import { flicksToSeconds, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { create } from "zustand";
import { integratedLoudness, samplePeak } from "../export/loudness";
import { playbackSource } from "./media-files";
import { useProject } from "./project";
import { useSelection } from "./selection";

/** Loudness targets a clip can be brought to, in LUFS. */
export const NORMALISE_TARGETS = [
  { lufs: -14, label: "-14 LUFS (YouTube, Spotify)" },
  { lufs: -16, label: "-16 LUFS (podcast, dialogue)" },
  { lufs: -23, label: "-23 LUFS (broadcast)" },
] as const;

/** Clip volume range in millibels, as the engine allows. */
const MB_MIN = -6000;
const MB_MAX = 1200;

/**
 * The clip volume (millibels) that brings sound measured at `lufs`
 * (with its loudest sample at `peakDb` dBFS) to `target`, never pushing that
 * peak over `ceilingDb`. Null when there is nothing to measure.
 */
export function normaliseMb(lufs: number, peakDb: number, target: number, ceilingDb = -1): number | null {
  if (!Number.isFinite(lufs)) return null;
  let gain = target - lufs;
  if (Number.isFinite(peakDb)) gain = Math.min(gain, ceilingDb - peakDb);
  return Math.max(MB_MIN, Math.min(MB_MAX, Math.round(gain * 100)));
}

/** A clip's sound between two media times: left and right, or the one channel of a mono file. */
async function channelsOf(fingerprint: string, from: number, to: number): Promise<{ channels: Float32Array[]; rate: number }> {
  const src = await playbackSource(fingerprint);
  if (!src) throw new Error("the file is offline");
  const { ALL_FORMATS, AudioBufferSink, BlobSource, Input } = await import("mediabunny");
  const input = new Input({ source: new BlobSource(src.blob), formats: ALL_FORMATS });
  const track = await input.getPrimaryAudioTrack();
  if (!track || !(await track.canDecode())) throw new Error("the sound cannot be decoded");
  const rate = track.sampleRate;
  const n = Math.max(1, Math.ceil((to - from) * rate));
  // Mono reaches each speaker 3 dB down (the track's equal-power panner),
  // which sums to the power of the one channel: measure it as one.
  const channels = Array.from({ length: (track.numberOfChannels || 1) > 1 ? 2 : 1 }, () => new Float32Array(n));
  for await (const b of new AudioBufferSink(track).buffers(from, to)) {
    const at = Math.round((b.timestamp - from) * rate);
    for (let ch = 0; ch < channels.length; ch++) {
      const d = b.buffer.getChannelData(Math.min(ch, b.buffer.numberOfChannels - 1));
      const out = channels[ch]!;
      for (let i = 0; i < d.length; i++) {
        const k = at + i;
        if (k >= 0 && k < n) out[k] = d[i]!;
      }
    }
  }
  return { channels, rate };
}

/** The selected clips that have sound to measure, in timeline order. */
export function soundClipsOf(view: ProjectView, ids: readonly string[]): ClipView[] {
  const pick = new Set(ids);
  const withSound = new Set(view.media.filter((m) => m.hasAudio).map((m) => m.id));
  return view.tracks.flatMap((t) => t.clips.filter((c) => pick.has(c.id) && withSound.has(c.media) && !c.title && !c.freeze && !c.silent));
}

export const useNormalise = create<{ busy: boolean }>(() => ({ busy: false }));

/** Measure each selected clip and set its volume so it plays at `target` LUFS; one undo step. Returns how many changed. */
export async function normaliseSelected(target: number): Promise<number> {
  const session = useProject.getState().session;
  if (!session || useNormalise.getState().busy) return 0;
  const view = session.view();
  const sel = useSelection.getState();
  const clips = soundClipsOf(view, sel.clips.length ? sel.clips : sel.clip ? [sel.clip] : []);
  if (!clips.length) {
    useProject.setState({ notice: "Select clips with sound to normalise" });
    return 0;
  }
  useNormalise.setState({ busy: true });
  useProject.setState({ notice: `Measuring loudness of ${clips.length} clip${clips.length === 1 ? "" : "s"}…` });
  try {
    const items: { clip: string; mb: number }[] = [];
    let keyed = 0;
    for (const c of clips) {
      if (c.volumeKeys?.length) {
        keyed++;
        continue;
      }
      const media = view.media.find((m) => m.id === c.media)!;
      const speed = (c.speed ?? 1000) / 1000;
      const span = flicksToSeconds(c.duration) * speed;
      const vFrom = flicksToSeconds(c.sourceIn);
      const from = c.reversed ? flicksToSeconds(media.duration) - vFrom - span : vFrom;
      const { channels, rate } = await channelsOf(media.fingerprint, from, from + span);
      const peak = 20 * Math.log10(samplePeak(channels));
      const mb = normaliseMb(integratedLoudness(channels, rate), peak, target);
      if (mb !== null && mb !== (c.volumeMb ?? 0)) items.push({ clip: c.id, mb });
    }
    session.setClipVolumes(items, "Normalise loudness");
    const skipped = keyed ? ` (${keyed} with volume keyframes left alone)` : "";
    useProject.setState({ notice: items.length ? `Normalised ${items.length} clip${items.length === 1 ? "" : "s"} to ${target} LUFS${skipped}` : `Already at ${target} LUFS${skipped}` });
    return items.length;
  } catch (e) {
    useProject.setState({ notice: `Could not measure: ${e instanceof Error ? e.message : String(e)}` });
    return 0;
  } finally {
    useNormalise.setState({ busy: false });
  }
}
