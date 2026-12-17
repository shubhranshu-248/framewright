import { useTimelineViewport } from "../../state/timeline-viewport";
import { usePlayback } from "../../player/playback-store";
import { ZOOM_STEPS, pxPerSecOf, sliderOf, zoomAnchor, zoomTo } from "../../timeline/zoom";
import "../../styles/timeline-zoom.css";

/** The timeline zoom slider: left shows more time, right closer; the playhead stays put when it is in view. */
export function TimelineZoom() {
  const pxPerSec = useTimelineViewport((s) => s.pxPerSec);
  return (
    <label className="tl__zoom" title="Zoom the timeline (also Ctrl+wheel, + and -, \\ to fit everything, Shift+\\ to fit the selected clips)">
      <span aria-hidden="true">−</span>
      <input
        type="range"
        min={0}
        max={ZOOM_STEPS}
        step={1}
        aria-label="Timeline zoom"
        value={sliderOf(pxPerSec)}
        onChange={(e) => {
          const vp = useTimelineViewport.getState();
          vp.set(zoomTo(vp, pxPerSecOf(Number(e.target.value)), zoomAnchor(vp, usePlayback.getState().t, vp.width)));
        }}
      />
      <span aria-hidden="true">+</span>
    </label>
  );
}
