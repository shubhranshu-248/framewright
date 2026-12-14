import { useState } from "react";
import { formatBytes, TTS_MODEL, TTS_VOICES, type TtsVoice } from "../../ai/models";
import { usePlayback } from "../../player/playback-store";
import { cancelVoiceover, createVoiceover, useTts } from "../../state/tts";
import "../../styles/enhance.css";

const VOICE_KEY = "fw.ttsVoice";

/** Type a script and have an AI voice read it onto the timeline at the playhead (Audio page). */
export function TextVoiceoverPanel() {
  const stage = useTts((s) => s.stage);
  const [text, setText] = useState("");
  const [voice, setVoice] = useState<TtsVoice>(() => (localStorage.getItem(VOICE_KEY) as TtsVoice | null) ?? "af_heart");
  const [speed, setSpeed] = useState(1);
  const busy = stage.kind === "working";
  return (
    <div className="voiceover">
      <h3 className="deliver__sub">AI voice-over</h3>
      <textarea
        className="tts__text"
        aria-label="Voice-over script"
        placeholder="Type or paste the script to read (English)"
        rows={4}
        value={text}
        disabled={busy}
        onChange={(e) => setText(e.target.value)}
      />
      <label className="inspector__row">
        <span>Voice</span>
        <select
          value={voice}
          disabled={busy}
          onChange={(e) => {
            const v = e.target.value as TtsVoice;
            setVoice(v);
            localStorage.setItem(VOICE_KEY, v);
          }}
        >
          {TTS_VOICES.map((v) => (
            <option key={v.id} value={v.id}>
              {v.label}
            </option>
          ))}
        </select>
      </label>
      <label className="inspector__row">
        <span>Pace</span>
        <select aria-label="Pace" value={speed} disabled={busy} onChange={(e) => setSpeed(Number(e.target.value))}>
          <option value={0.85}>Slower</option>
          <option value={1}>Normal</option>
          <option value={1.15}>Faster</option>
        </select>
      </label>
      <div className="inspector__row">
        <span />
        {busy ? (
          <span className="inspector__inline">
            <span className="enhance__progress" role="status">
              {stage.note}… {Math.round(stage.progress * 100)}%
            </span>
            <button type="button" className="btn btn--small" onClick={cancelVoiceover}>
              Stop
            </button>
          </span>
        ) : (
          <button type="button" className="btn btn-accent" disabled={!text.trim()} onClick={() => void createVoiceover(text, voice, speed, usePlayback.getState().t)}>
            Create voice-over
          </button>
        )}
      </div>
      {stage.kind === "error" ? (
        <p className="enhance__error" role="alert">
          {stage.message}
        </p>
      ) : null}
      <p className="inspector__hint">
        Made on this device with {TTS_MODEL.name} ({TTS_MODEL.licence}); the first use downloads about {formatBytes(TTS_MODEL.bytes + TTS_MODEL.g2p.bytes)}. The speech lands on a free audio track at the playhead.
      </p>
    </div>
  );
}
