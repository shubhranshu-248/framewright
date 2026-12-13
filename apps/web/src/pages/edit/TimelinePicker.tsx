import { useProjectView } from "../../state/project";
import { currentTimeline, deleteTimeline, newTimeline, openTimeline, timelinesOf } from "../../state/timelines";
import "../../styles/timelines.css";

/**
 * The timeline panel's title: which timeline is shown, a way to make
 * another (a vertical cut, a teaser, a second episode) and to delete one.
 */
export function TimelinePicker() {
  const view = useProjectView();
  if (!view) return <strong>Timeline 1</strong>;
  const list = timelinesOf(view);
  const current = currentTimeline(view);
  return (
    <span className="tlpick">
      {list.length ? (
        <select
          className="tlpick__select"
          aria-label="Timeline shown"
          value={current ?? ""}
          onChange={(e) => openTimeline(e.target.value || null)}
        >
          <option value="">Timeline 1</option>
          {list.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
      ) : (
        <strong>Timeline 1</strong>
      )}
      <button type="button" className="tlpick__btn" onClick={() => newTimeline()} title="Make another timeline in this project (a vertical cut, a teaser, another episode)">
        + Timeline
      </button>
      {current ? (
        <button type="button" className="tlpick__btn tlpick__btn--danger" onClick={() => deleteTimeline(current)} title="Delete this timeline and every copy of it used in other timelines (Ctrl+Z brings it back)">
          Delete
        </button>
      ) : null}
    </span>
  );
}
