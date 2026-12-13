import { restoreSnapshot, startFresh, useProject } from "../state/project";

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
  const text = status === "error" ? `Engine failed to start: ${error}` : notice;
  return (
    <div className="statusline" role="status" aria-live="polite">
      {text}
    </div>
  );
}
