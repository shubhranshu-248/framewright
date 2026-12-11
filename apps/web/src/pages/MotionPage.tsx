import { useState } from "react";
import { Panel } from "./Panel";
import { ProgramViewer } from "./edit/ProgramViewer";
import { CurveGraph, PropertyList } from "./motion/Curves";
import type { CurveProp } from "./motion/curve-math";

export default function MotionPage() {
  const [prop, setProp] = useState<CurveProp["id"]>("opacity");
  return (
    <>
      <ProgramViewer page="motion" />
      <Panel title="Properties">
        <PropertyList prop={prop} onProp={setProp} />
      </Panel>
      <Panel
        className="area-curves"
        title="Curves"
        extra={<span>Drag a ◆ to move it (Shift: value only) · double-click to add · Delete removes</span>}
      >
        <CurveGraph prop={prop} />
      </Panel>
    </>
  );
}
