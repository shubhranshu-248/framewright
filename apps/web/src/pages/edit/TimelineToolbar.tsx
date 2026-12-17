import {
  Bookmark,
  Captions,
  Copy,
  Expand,
  Gauge,
  LayoutGrid,
  Link2,
  Magnet,
  Rows3,
  Scissors,
  SeparatorVertical,
  Trash2,
  Type,
  ZoomIn,
  ZoomOut,
  type LucideIcon,
} from "lucide-react";
import { useGoToTime } from "../../state/go-to-time";
import { openAutoCaptions } from "../../shell/AutoCaptions";
import { useMagnetic } from "../../state/magnetic";
import { useLinkedSelection } from "../../state/link";
import { useSnapping } from "../../state/snapping";
import { useProjectView } from "../../state/project";
import { useStoryboard } from "../../state/storyboard";
import { useSelection } from "../../state/selection";
import { TRACK_SIZE_NAMES, useTrackSize } from "../../state/track-size";
import type { RowSize } from "../../timeline/layout";
import { LiveTimecode } from "../../player/live-time";
import { pressKey } from "../../shell/keymap";
import { TimelinePicker } from "./TimelinePicker";
import { TimelineZoom } from "./TimelineZoom";
import "../../styles/magnetic.css";
import "../../styles/timeline-toolbar.css";

/** Press a key as if on the timeline itself (Delete, zoom keys only work there). */
function timelineKey(combo: string): void {
  const canvas = document.querySelector<HTMLCanvasElement>(".tl__canvas");
  pressKey(combo, canvas ?? document.body);
}

function Tool(props: { icon: LucideIcon; label: string; keys?: string; disabled?: boolean; onClick: () => void; pressed?: boolean; danger?: boolean }) {
  const { icon: Icon, label, keys, disabled, onClick, pressed, danger } = props;
  return (
    <button
      type="button"
      className={`icon-btn${danger ? " icon-btn--danger" : ""}`}
      aria-label={label}
      aria-pressed={pressed}
      title={keys ? `${label} (${keys})` : label}
      disabled={disabled}
      onClick={onClick}
    >
      <Icon size={17} aria-hidden="true" />
    </button>
  );
}

/**
 * The bar over the timeline, laid out like other editors: which timeline
 * and the playhead time on the left, then the edit tools, the switches that
 * change how dragging behaves, and view controls on the right.
 */
export function TimelineToolbar() {
  const view = useProjectView();
  const magnetic = useMagnetic((s) => s.on);
  const snapping = useSnapping((s) => s.on);
  const linked = useLinkedSelection((s) => s.on);
  const trackSize = useTrackSize((s) => s.size);
  const picked = useSelection((s) => s.clips.length);
  const hasClips = !!view?.tracks.some((t) => t.clips.length > 0);
  return (
    <div className="tlbar" role="toolbar" aria-label="Timeline tools">
      <span className="tlbar__group tlbar__where">
        <TimelinePicker />
        <button type="button" className="tl__goto" title="Go to a time (Ctrl+G)" aria-label="Playhead time: go to a time" onClick={() => useGoToTime.getState().set(true)}>
          <LiveTimecode fpsNum={view?.fpsNum ?? 30} fpsDen={view?.fpsDen ?? 1} />
        </button>
      </span>
      <span className="toolbar__sep" aria-hidden="true" />
      <span className="tlbar__group">
        <Tool icon={Scissors} label="Split at the playhead" keys="S" disabled={!hasClips} onClick={() => pressKey("S")} />
        <Tool icon={Trash2} label={magnetic ? "Delete and close the gap" : "Delete, leaving a gap"} keys="Delete" disabled={picked === 0} onClick={() => timelineKey("Delete")} />
        <Tool icon={Copy} label="Duplicate the selected clip" keys="Ctrl+D" disabled={picked === 0} onClick={() => pressKey("Ctrl+D")} />
        <Tool icon={Gauge} label="Change the clip's duration or speed" keys="Ctrl+R" disabled={picked === 0} onClick={() => pressKey("Ctrl+R")} />
      </span>
      <span className="toolbar__sep" aria-hidden="true" />
      <span className="tlbar__group">
        <Tool icon={Bookmark} label="Add a marker at the playhead" keys="M" disabled={!view} onClick={() => pressKey("M")} />
        <Tool icon={Type} label="Add a title at the playhead" keys="T" disabled={!view} onClick={() => pressKey("T")} />
      </span>
      <span className="toolbar__sep" aria-hidden="true" />
      <span className="tlbar__group tlbar__modes">
        <button
          type="button"
          className="tlbar__mode"
          aria-pressed={magnetic}
          aria-label="Magnetic timeline"
          title={magnetic ? "Magnetic: dragged clips insert, Delete closes the gap, edges ripple. Alt does the other way (N)" : "Free: clips move anywhere and leave gaps (N)"}
          onClick={() => useMagnetic.getState().set(!magnetic)}
        >
          <Magnet size={15} aria-hidden="true" />
          <span>Magnetic</span>
        </button>
        <button
          type="button"
          className="tlbar__mode"
          aria-pressed={snapping}
          aria-label="Snapping"
          title={snapping ? "Snapping: clips and edges stick to the playhead, markers, beats and other clips (Alt+N)" : "Snapping off: clips land on any frame (Alt+N)"}
          onClick={() => useSnapping.getState().toggle()}
        >
          <SeparatorVertical size={15} aria-hidden="true" />
          <span>Snap</span>
        </button>
        <button
          type="button"
          className="tlbar__mode"
          aria-pressed={linked}
          aria-label="Linked selection"
          title={linked ? "Linked selection: a click picks a clip with its linked sound or picture, so they move together" : "Linked selection off: a click picks only that clip"}
          onClick={() => useLinkedSelection.getState().set(!linked)}
        >
          <Link2 size={15} aria-hidden="true" />
          <span>Linked</span>
        </button>
      </span>
      <span className="toolbar__spacer" />
      <span className="tlbar__group">
        <button type="button" className="btn btn-ghost tlbar__action" title="Auto captions: turn the speech into captions on a new track, on this device" onClick={() => openAutoCaptions("timeline")}>
          <Captions size={16} aria-hidden="true" />
          <span>Captions</span>
        </button>
        <button
          type="button"
          className="btn btn-ghost tlbar__action"
          title="Storyboard: the clips as cards, to change their order by dragging"
          onClick={() => useStoryboard.getState().set(true, useSelection.getState().track)}
        >
          <LayoutGrid size={16} aria-hidden="true" />
          <span>Storyboard</span>
        </button>
      </span>
      <span className="toolbar__sep" aria-hidden="true" />
      <span className="tlbar__group">
        <label className="tlbar__size" title="Track height: small rows fit more tracks, big ones show pictures and waveforms better">
          <Rows3 size={15} aria-hidden="true" />
          <select aria-label="Track size" value={trackSize} onChange={(e) => useTrackSize.getState().set(e.target.value as RowSize)}>
            {(Object.keys(TRACK_SIZE_NAMES) as RowSize[]).map((k) => (
              <option key={k} value={k}>
                {TRACK_SIZE_NAMES[k]}
              </option>
            ))}
          </select>
        </label>
        <Tool icon={ZoomOut} label="Zoom out" keys="-" onClick={() => timelineKey("-")} />
        <TimelineZoom />
        <Tool icon={ZoomIn} label="Zoom in" keys="=" onClick={() => timelineKey("=")} />
        <Tool icon={Expand} label="Fit the whole timeline" keys="\" onClick={() => timelineKey("\\")} />
      </span>
    </div>
  );
}
