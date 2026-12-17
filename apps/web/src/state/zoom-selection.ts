import { useProject } from "./project";
import { useSelection } from "./selection";
import { useTimelineViewport } from "./timeline-viewport";
import { selectionSpan } from "../export/range-points";
import { markedRange, useTimelineRange } from "./timeline-range";
import { fitSpan } from "../timeline/zoom";

/**
 * Shift+\\: zoom the timeline so the selected clips fill it; with nothing
 * selected, the In..Out range. Returns whether it zoomed.
 */
export function zoomToSelection(): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const view = session.view();
  const span = selectionSpan(view, useSelection.getState().clips) ?? markedRange(useTimelineRange.getState());
  const vp = useTimelineViewport.getState();
  const next = span ? fitSpan(span[0], span[1], vp.width) : null;
  if (!next) {
    useProject.setState({ notice: "Select clips (or mark an In and an Out) to zoom to them" });
    return false;
  }
  vp.set(next);
  return true;
}
