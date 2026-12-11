import { Panel } from "./Panel";

export default function AudioPage() {
  return (
    <>
      <Panel title="Tracks">A1 Dialogue, A2 Music, A3 Effects</Panel>
      <Panel title="Mixer" extra={<span>-14 LUFS target</span>}>Meters, EQ and dynamics (P13).</Panel>
    </>
  );
}
