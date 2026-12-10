import { Panel, Viewer } from "./Panel";

export default function MediaPage() {
  return (
    <>
      <Panel title="Bins">Master</Panel>
      <Panel title="Media pool" extra={<span>0 clips</span>}>Drop files here or use Import.</Panel>
      <Viewer title="Clip viewer" timecode="00:00:00:00" />
    </>
  );
}
