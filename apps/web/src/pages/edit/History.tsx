import { useProject, useProjectView } from "../../state/project";

/**
 * History panel: every undoable step, oldest first, with the steps that
 * can be redone greyed below the current one. Click a step to go back (or
 * forward) to just after it; "Start" goes back before every edit.
 */
export function History() {
  // Re-render on every edit, undo and redo.
  useProjectView();
  const session = useProject((s) => s.session);
  if (!session) return null;
  const past = session.history();
  const future = session.future();
  const go = (n: number) => {
    const steps = session.goTo(n);
    if (steps) useProject.setState({ notice: `Went ${n < past.length ? "back" : "forward"} ${steps} step${steps === 1 ? "" : "s"}` });
  };
  const rows = [
    { label: "Start", n: 0 },
    ...past.map((label, i) => ({ label, n: i + 1 })),
    ...future.map((label, i) => ({ label, n: past.length + i + 1 })),
  ];
  return (
    <ol className="history" aria-label="Edit history">
      {rows.map((r) => (
        <li key={r.n}>
          <button
            type="button"
            className="history__step"
            aria-current={r.n === past.length ? "step" : undefined}
            data-future={r.n > past.length || undefined}
            title={r.n === past.length ? "You are here" : r.n < past.length ? "Undo back to here" : "Redo up to here"}
            onClick={() => go(r.n)}
          >
            <span className="history__n">{r.n}</span>
            {r.label}
          </button>
        </li>
      ))}
    </ol>
  );
}
