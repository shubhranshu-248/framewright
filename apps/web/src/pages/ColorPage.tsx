import { Panel, Viewer } from "./Panel";

export default function ColorPage() {
  return (
    <>
      <Viewer title="Viewer" timecode="00:00:00:00" />
      <Panel title="Nodes">Corrector 1</Panel>
      <Panel className="area-wheels" title="Primaries" extra={<span>Scopes</span>}>Lift, gamma, gain, offset (P12).</Panel>
    </>
  );
}
