import { useProjectView } from "../../state/project";
import { gettingStartedSteps, useGettingStarted } from "../../state/getting-started";
import "../../styles/getting-started.css";

/** First steps for someone new, ticking off as they go. */
export function GettingStarted() {
  const view = useProjectView();
  const { hidden, exported, hide } = useGettingStarted();
  const steps = gettingStartedSteps(view, exported);
  if (hidden || steps.every((s) => s.done)) return null;
  const done = steps.filter((s) => s.done).length;
  return (
    <section className="start" aria-label="Getting started">
      <div className="start__head">
        <strong>Getting started</strong>
        <span className="start__count">
          {done} of {steps.length}
        </span>
        <button type="button" className="start__close" aria-label="Hide getting started" title="Hide this list" onClick={hide}>
          ×
        </button>
      </div>
      <ol className="start__steps">
        {steps.map((s) => (
          <li key={s.id} className={s.done ? "start__step start__step--done" : "start__step"}>
            <span className="start__tick" aria-hidden="true">
              {s.done ? "✓" : ""}
            </span>
            <span>
              <span className="start__label">{s.label}</span>
              {s.done ? <span className="sr-only"> (done)</span> : <small>{s.hint}</small>}
            </span>
          </li>
        ))}
      </ol>
    </section>
  );
}
