import { useEffect, useState } from "react";
import { microphones, startVoiceover, stopVoiceover, useVoiceover } from "../../state/voiceover";
import { Teleprompter } from "./Teleprompter";

/** Record a voice-over against the picture (Audio page). */
export function VoiceoverPanel() {
  const { state, elapsed, level, device } = useVoiceover();
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  useEffect(() => {
    void microphones().then(setMics);
  }, [state]);
  const recording = state === "recording";
  return (
    <div className="voiceover">
      <h3 className="deliver__sub">Voice-over</h3>
      {mics.length > 1 ? (
        <label className="inspector__row">
          <span>Microphone</span>
          <select value={device} onChange={(e) => useVoiceover.setState({ device: e.target.value })} disabled={state !== "idle"}>
            <option value="">Default</option>
            {mics.map((m, i) => (
              <option key={m.deviceId || i} value={m.deviceId}>
                {m.label || `Microphone ${i + 1}`}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <div className="inspector__row">
        <span>Take</span>
        <button
          type="button"
          className={`btn ${recording ? "btn-record" : "btn-accent"}`}
          disabled={state === "starting" || state === "saving"}
          onClick={() => void (recording ? stopVoiceover() : startVoiceover())}
          title={recording ? "Stop and place the take on an audio track" : "Play from the playhead and record the microphone"}
        >
          {recording ? "■ Stop" : state === "saving" ? "Saving…" : "● Record"}
        </button>
        <span className="timecode" aria-live="polite">
          {recording ? `${elapsed.toFixed(1)} s` : ""}
        </span>
      </div>
      <Teleprompter recording={recording} elapsed={elapsed} />
      {recording ? (
        <div className="voiceover__meter" role="meter" aria-label="Microphone level" aria-valuemin={0} aria-valuemax={1} aria-valuenow={level}>
          <span style={{ width: `${Math.min(100, Math.round(level * 100))}%` }} />
        </div>
      ) : null}
      <p className="inspector__hint">The timeline plays from the playhead while you speak; the take lands on a free audio track where you started. Use headphones so the speakers are not recorded too.</p>
    </div>
  );
}
