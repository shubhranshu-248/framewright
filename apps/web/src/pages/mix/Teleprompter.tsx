import { useEffect, useRef, useState } from "react";
import "../../styles/teleprompter.css";
import { PROMPTER_SPEEDS, prompterOffset, prompterProgress, readingSecs, usePrompter } from "../../state/teleprompter";

/** A script to read while recording a voice-over; it scrolls at reading speed during a take. */
export function Teleprompter({ recording, elapsed }: { recording: boolean; elapsed: number }) {
  const { script, wpm } = usePrompter();
  const box = useRef<HTMLDivElement>(null);
  const text = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState({ box: 0, text: 0 });
  useEffect(() => {
    if (!recording || !box.current || !text.current) return;
    setSize({ box: box.current.clientHeight, text: text.current.scrollHeight });
  }, [recording, script]);
  const secs = readingSecs(script, wpm);
  if (recording && script.trim()) {
    const p = prompterProgress(script, wpm, elapsed);
    return (
      <div className="prompter" ref={box} aria-label="Teleprompter">
        <div className="prompter__line" />
        <div className="prompter__text" ref={text} style={{ transform: `translateY(${prompterOffset(size.box, size.text, p)}px)` }}>
          {script}
        </div>
      </div>
    );
  }
  return (
    <details className="prompter__setup">
      <summary>Teleprompter{script.trim() ? ` (${Math.round(secs)} s to read)` : ""}</summary>
      <textarea aria-label="Teleprompter script" rows={5} placeholder="Paste what you will say; it scrolls while you record." value={script} onChange={(e) => usePrompter.setState({ script: e.target.value })} />
      <label className="inspector__row">
        <span>Speed</span>
        <select aria-label="Reading speed" value={wpm} onChange={(e) => usePrompter.setState({ wpm: Number(e.target.value) })}>
          {PROMPTER_SPEEDS.map((w) => (
            <option key={w} value={w}>
              {w} words a minute{w === 150 ? " (natural)" : w < 150 ? " (slow)" : " (fast)"}
            </option>
          ))}
        </select>
      </label>
    </details>
  );
}
