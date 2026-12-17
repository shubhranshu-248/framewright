import { useState } from "react";
import { Panel } from "./Panel";
import { ProgramViewer } from "./edit/ProgramViewer";
import { CurveGraph, PropertyList } from "./motion/Curves";
import type { CurveProp } from "./motion/curve-math";
import "../styles/motion-polish.css";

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
        extra={
          <span className="motion__hint">
            <span>Drag a key to move it</span>
            <span><kbd className="kbd">Shift</kbd> value only</span>
            <span>Double-click to add</span>
            <span><kbd className="kbd">Delete</kbd> removes</span>
          </span>
        }
      >
        <CurveGraph prop={prop} />
      </Panel>
    </>
  );
}
