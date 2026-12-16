import { useState } from "react";
import { useProjectView } from "../state/project";
import { SHAPE_NAMES } from "../state/shape";
import { copyInShape, otherShapes, useShapeCopy, type ShapeFill } from "../state/shape-copy";
import "../styles/shape-copy.css";

/** Projects dialog: copy this project in another shape, each picture refitted. */
export function ShapeCopySection(props: { disabled: boolean; onStart: (job: () => Promise<void>) => void }) {
  const view = useProjectView();
  const busy = useShapeCopy((s) => s.busy);
  const done = useShapeCopy((s) => s.done);
  const total = useShapeCopy((s) => s.total);
  const [fill, setFill] = useState<ShapeFill>("follow");
  if (!view) return null;
  return (
    <section className="shape-copy" aria-labelledby="shape-copy-title">
      <h3 id="shape-copy-title">Copy in another shape</h3>
      <p className="muted shape-copy__hint">A new project in the shape you pick, each picture refitted, to keep editing for that platform (move captions, trim for Shorts). This project stays as it is. For a quick extra file instead, use "Also make" on Deliver.</p>
      <div className="shape-copy__row">
        <select value={fill} aria-label="How pictures fill the new shape" onChange={(e) => setFill(e.target.value as ShapeFill)} disabled={busy}>
          <option value="follow">Crop to fill, following the action</option>
          <option value="blur">Whole picture over a blurred fill</option>
        </select>
        {otherShapes(view).map((s) => (
          <button key={s} type="button" className="btn" disabled={props.disabled || busy} title={`Make a ${SHAPE_NAMES[s]} copy of this project`} onClick={() => props.onStart(async () => void (await copyInShape(s, fill)))}>
            {s} copy
          </button>
        ))}
        {busy ? (
          <span className="muted timecode" role="status">
            {done} of {total}
          </span>
        ) : null}
      </div>
    </section>
  );
}
