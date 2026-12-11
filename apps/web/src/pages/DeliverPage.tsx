import { Panel, Viewer } from "./Panel";

export default function DeliverPage() {
  return (
    <>
      <Panel title="Render settings">YouTube 1080p, H.264, hardware encoder.</Panel>
      <Viewer title="Preview" timecode="00:00:00:00" />
      <Panel title="Render queue">No jobs yet.</Panel>
    </>
  );
}
