import { useEffect, useState } from "react";
import { restoreSnapshot, startFresh, useProject } from "../state/project";
import { SHAPE_NAMES, applyShape, useShapeHint } from "../state/shape";

/** How long a notice stays in the status line. */
export const NOTICE_MS = 6000;

/** Shown after a crash: the user chooses, nothing is thrown away silently. */
export function RecoveryBanner() {
  const status = useProject((s) => s.status);
  const count = useProject((s) => s.snapshots.length);
  if (status !== "recovery") return null;
  return (
    <div className="banner" role="alertdialog" aria-labelledby="recovery-title">
      <strong id="recovery-title">Framewright did not close properly last time.</strong>
      <span>Your work was autosaved ({count} saved {count === 1 ? "copy" : "copies"}).</span>
      <button type="button" className="btn-accent" onClick={() => restoreSnapshot(0)} autoFocus>
        Restore my work
      </button>
      <button type="button" className="btn" onClick={() => void startFresh()}>
        Start fresh
      </button>
    </div>
  );
}

export function StatusLine() {
  const status = useProject((s) => s.status);
  const error = useProject((s) => s.error);
  const notice = useProject((s) => s.notice);
  // A notice is news: it goes after a few seconds so an old one is never read as current.
  const [shown, setShown] = useState(notice);
  useEffect(() => {
    setShown(notice);
    if (!notice) return;
    const t = setTimeout(() => setShown(null), NOTICE_MS);
    return () => clearTimeout(t);
  }, [notice]);
  const text = status === "error" ? `Engine failed to start: ${error}` : shown;
  return (
    <div className="statusline" role="status" aria-live="polite">
      {text}
    </div>
  );
}

/** After the first video comes in another shape: offer to make the project match it. */
export function ShapeBanner() {
  const shape = useShapeHint((s) => s.shape);
  const status = useProject((s) => s.status);
  if (!shape || status === "recovery") return null;
  return (
    <div className="banner" role="region" aria-label="Frame shape">
      <span>
        Your video is <strong>{SHAPE_NAMES[shape]}</strong>. Make the project the same shape?
      </span>
      <button type="button" className="btn btn-accent" onClick={() => applyShape(shape)}>
        Make it {shape}
      </button>
      <button type="button" className="btn" onClick={() => useShapeHint.setState({ shape: null })}>
        Keep it as it is
      </button>
    </div>
  );
}
