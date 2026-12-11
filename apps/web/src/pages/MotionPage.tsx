import { Panel, Viewer } from "./Panel";

export default function MotionPage() {
  return (
    <>
      <Viewer title="Viewer" timecode="00:00:00:00" />
      <Panel title="Curves">Keyframe curves (P5).</Panel>
      <Panel title="Inspector">Node settings.</Panel>
      <Panel className="area-nodes" title="Nodes">Text, shape, particles, merge (P14).</Panel>
    </>
  );
}
