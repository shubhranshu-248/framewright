import { useState } from "react";
import { flicksToSeconds, type ProjectView, type TrackView } from "@framewright/engine-wasm";
import { DUCK_DEFAULTS, clipSpans, duckKeys, mergeSpans, type Span } from "../../player/duck";
import { loadPeaks } from "../../state/timeline-media";
import { useProject } from "../../state/project";

/** Waveform peaks per second (PEAKS_PER_SECOND in media-web). */
const PEAKS_RATE = 100;

const DEPTHS = [6, 9, 12, 18, 24];

/** Where anyone speaks on `voice`, timeline seconds. */
async function speechOn(view: ProjectView, voice: TrackView): Promise<Span[]> {
  const spans: Span[] = [];
  for (const c of voice.clips) {
    const m = view.media.find((x) => x.id === c.media);
    if (!m?.hasAudio || c.silent || c.muted || c.freeze) continue;
    const peaks = await loadPeaks(m.fingerprint, flicksToSeconds(m.duration));
    if (peaks) spans.push(...clipSpans(c, peaks, PEAKS_RATE, DUCK_DEFAULTS));
  }
  return mergeSpans(spans, DUCK_DEFAULTS.bridge);
}

/** Lower one track (music) under another (voice) with volume keyframes, in one undo step. */
export function Ducking({ view, tracks }: { view: ProjectView; tracks: TrackView[] }) {
  const [music, setMusic] = useState(tracks.find((t) => t.kind === "audio")?.id ?? tracks[0]?.id ?? "");
  const [voice, setVoice] = useState(tracks.find((t) => t.id !== music)?.id ?? "");
  const [depth, setDepth] = useState(12);
  const [busy, setBusy] = useState(false);
  if (tracks.length < 2) return null;
  const say = (notice: string) => useProject.setState({ notice });

  async function duck() {
    const session = useProject.getState().session;
    const m = view.tracks.find((t) => t.id === music);
    const v = view.tracks.find((t) => t.id === voice);
    if (!session || !m || !v || m.id === v.id) return;
    setBusy(true);
    try {
      const speech = await speechOn(view, v);
      const o = { ...DUCK_DEFAULTS, depthMb: depth * 100 };
      const edits = m.clips.filter((c) => !c.title).map((c) => ({ clip: c.id, keys: duckKeys(c, speech, o) }));
      session.setLevelKeys("volume", edits, "Auto duck");
      const dips = speech.length;
      say(dips === 0 ? `No speech found on ${v.name}` : `Ducked ${m.name} by ${depth} dB under ${dips} part${dips === 1 ? "" : "s"} of ${v.name}`);
    } catch (e) {
      say(`Could not duck: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  }

  function clear() {
    const m = view.tracks.find((t) => t.id === music);
    if (!m) return;
    try {
      useProject.getState().session?.setLevelKeys("volume", m.clips.map((c) => ({ clip: c.id, keys: [] })), "Clear volume keyframes");
    } catch (e) {
      say(e instanceof Error ? e.message : String(e));
    }
  }

  const pick = (value: string, set: (v: string) => void, label: string) => (
    <select aria-label={label} value={value} onChange={(e) => set(e.target.value)} disabled={busy}>
      {tracks.map((t) => (
        <option key={t.id} value={t.id}>
          {t.name}
        </option>
      ))}
    </select>
  );

  return (
    <div className="duck" role="group" aria-label="Auto ducking">
      <span>Lower</span>
      {pick(music, setMusic, "Music track")}
      <span>under</span>
      {pick(voice, setVoice, "Voice track")}
      <span>by</span>
      <select aria-label="Duck depth" value={depth} onChange={(e) => setDepth(Number(e.target.value))} disabled={busy}>
        {DEPTHS.map((d) => (
          <option key={d} value={d}>
            {d} dB
          </option>
        ))}
      </select>
      <button type="button" className="btn" onClick={() => void duck()} disabled={busy || music === voice} title="Add volume keyframes to the first track that dip it wherever the second track has speech">
        {busy ? "Listening…" : "Auto duck"}
      </button>
      <button type="button" className="btn" onClick={clear} disabled={busy} title="Remove every volume keyframe from the first track">
        Clear keys
      </button>
    </div>
  );
}
