import "../../styles/record.css";
import { MonitorDot } from "lucide-react";
import { startScreenRecord, stopScreenRecord, useScreenRecord, type RecordMode } from "../../state/screen-record";

const MODES: [RecordMode, string][] = [
  ["screen-camera", "Screen and camera"],
  ["screen", "Screen only"],
  ["camera", "Camera only"],
];

function clock(secs: number): string {
  const s = Math.floor(secs);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
}

/** Record the screen, the camera or both into the project (Media pool bar). */
export function ScreenRecord({ disabled }: { disabled: boolean }) {
  const { state, mode, mic, round, elapsed } = useScreenRecord();
  if (state === "recording" || state === "saving") {
    return (
      <button type="button" className="btn btn-accent record__stop" disabled={state === "saving"} onClick={() => void stopScreenRecord()}>
        {state === "saving" ? "Saving…" : `● ${clock(elapsed)} Stop`}
      </button>
    );
  }
  return (
    <details className="record">
      <summary className="btn btn-ghost pool__tool" aria-disabled={disabled} title="Record the screen, a window or the camera, with or without the microphone">
        <MonitorDot size={15} aria-hidden="true" />
        Record
      </summary>
      <div className="record__panel" role="group" aria-label="Record">
        <label>
          <span>What</span>
          <select value={mode} onChange={(e) => useScreenRecord.setState({ mode: e.target.value as RecordMode })}>
            {MODES.map(([m, label]) => (
              <option key={m} value={m}>
                {label}
              </option>
            ))}
          </select>
        </label>
        <label className="record__check">
          <input type="checkbox" checked={mic} onChange={(e) => useScreenRecord.setState({ mic: e.target.checked })} />
          <span>Microphone</span>
        </label>
        {mode === "screen-camera" ? (
          <label className="record__check">
            <input type="checkbox" checked={round} onChange={(e) => useScreenRecord.setState({ round: e.target.checked })} />
            <span>Round camera bubble</span>
          </label>
        ) : null}
        <button
          type="button"
          className="btn btn-accent"
          disabled={disabled || state !== "idle"}
          onClick={(e) => {
            (e.currentTarget.closest("details") as HTMLDetailsElement).open = false;
            void startScreenRecord();
          }}
        >
          {state === "starting" ? "Starting…" : "Start recording"}
        </button>
        <p className="muted">The take goes at the end of the timeline. The camera is kept as its own clip in the corner, so it can be moved or resized.</p>
      </div>
    </details>
  );
}
