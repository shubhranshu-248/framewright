import { Panel } from "./Panel";
import { MediaPool } from "./edit/MediaPool";
import { SourceViewer } from "./edit/SourceViewer";
import { MediaInfo } from "./media/MediaInfo";

export default function MediaPage() {
  return (
    <>
      <Panel title="Media pool">
        <MediaPool />
      </Panel>
      <SourceViewer />
      <Panel title="Clip info">
        <MediaInfo />
      </Panel>
    </>
  );
}
