import { Panel, Viewer } from "./Panel";
import { MediaPool } from "./edit/MediaPool";
import { Timeline } from "./edit/Timeline";
import { ProgramViewer, TimelineTimecode } from "./edit/ProgramViewer";
import { Inspector } from "./edit/Inspector";

export default function EditPage() {
  return (
    <>
      <Panel title="Media" extra={<span>Effects</span>}>
        <MediaPool />
      </Panel>
      <Viewer className="area-source" title="Source" timecode="00:00:00:00" />
      <ProgramViewer />
      <Panel title="Inspector">
        <Inspector />
      </Panel>
      <Panel className="area-timeline" title="Timeline 1" extra={<TimelineTimecode />}>
        <Timeline />
      </Panel>
    </>
  );
}
