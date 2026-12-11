import { Panel, Viewer } from "./Panel";
import { MediaPool } from "./edit/MediaPool";
import { Timeline } from "./edit/Timeline";

export default function EditPage() {
  return (
    <>
      <Panel title="Media" extra={<span>Effects</span>}>
        <MediaPool />
      </Panel>
      <Viewer className="area-source" title="Source" timecode="00:00:00:00" />
      <Viewer title="Program" timecode="00:00:00:00" />
      <Panel title="Inspector">Select a clip to see its settings.</Panel>
      <Panel className="area-timeline" title="Timeline 1" extra={<span className="timecode">00:00:00:00</span>}>
        <Timeline />
      </Panel>
    </>
  );
}
