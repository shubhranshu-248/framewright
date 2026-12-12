import { useRef } from "react";
import { GRADE_RANGE, NEUTRAL_GRADE, type Grade } from "@framewright/engine-wasm";
import { WHEELS, nudge, puckFromPointer, puckHue, wheelImage, type WheelDef } from "./wheels";
import "../styles/wheels.css";

interface Props {
  draft: Grade;
  /** Live preview while dragging. */
  change: (g: Grade) => void;
  /** One undo step when the drag ends. */
  commit: (g: Grade) => void;
}

/** Lift, gamma, gain and offset colour wheels, each with its master slider. */
export function ColorWheels({ draft, change, commit }: Props) {
  return (
    <div className="wheels" role="group" aria-label="Colour wheels">
      {WHEELS.map((w) => (
        <Wheel key={w.id} def={w} draft={draft} change={change} commit={commit} />
      ))}
    </div>
  );
}

const KEY_STEP = 25;

function Wheel({ def, draft, change, commit }: { def: WheelDef } & Props) {
  const disc = useRef<HTMLDivElement>(null);
  const latest = useRef(draft);
  latest.current = draft;
  const x = draft[def.x];
  const y = draft[def.y];
  const { hue, amount } = puckHue(x, y);

  const at = (e: React.PointerEvent): Grade => {
    const r = disc.current!.getBoundingClientRect();
    const [px, py] = puckFromPointer(e.clientX - r.left - r.width / 2, e.clientY - r.top - r.height / 2, r.width / 2);
    return { ...latest.current, [def.x]: px, [def.y]: py };
  };
  const reset = (): Grade => ({ ...draft, [def.x]: 0, [def.y]: 0, [def.master]: NEUTRAL_GRADE[def.master] });
  const [lo, hi] = GRADE_RANGE[def.master];
  const master = draft[def.master];

  return (
    <div className="wheel">
      <div
        ref={disc}
        className="wheel__disc"
        style={{ backgroundImage: `url(${wheelImage()})` }}
        role="slider"
        tabIndex={0}
        aria-label={`${def.label} colour`}
        aria-valuetext={amount === 0 ? "Neutral" : `Hue ${Math.round(hue)} degrees, ${Math.round(amount * 100)}%`}
        title="Drag to tint; double-click to reset"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          change(at(e));
        }}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) change(at(e));
        }}
        onPointerUp={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          e.currentTarget.releasePointerCapture(e.pointerId);
          commit(at(e));
        }}
        onDoubleClick={() => {
          const g = reset();
          change(g);
          commit(g);
        }}
        onKeyDown={(e) => {
          const d = { ArrowLeft: [-KEY_STEP, 0], ArrowRight: [KEY_STEP, 0], ArrowUp: [0, KEY_STEP], ArrowDown: [0, -KEY_STEP] }[e.key];
          if (!d) return;
          e.preventDefault();
          const [nx, ny] = nudge(x, y, d[0]!, d[1]!);
          change({ ...draft, [def.x]: nx, [def.y]: ny });
        }}
        onKeyUp={(e) => {
          if (e.key.startsWith("Arrow")) commit(latest.current);
        }}
      >
        <div className="wheel__puck" style={{ left: `${50 + (x / 1000) * 50}%`, top: `${50 - (y / 1000) * 50}%` }} />
      </div>
      <div className="wheel__master">
        <span className="wheel__label">
          <span>{def.label}</span>
          <output className="timecode">{(master / 1000).toFixed(2)}</output>
        </span>
        <input
          type="range"
          min={lo}
          max={hi}
          step={def.step}
          value={master}
          aria-label={`${def.label} level`}
          onChange={(e) => change({ ...draft, [def.master]: Number(e.target.value) })}
          onPointerUp={() => commit(latest.current)}
          onKeyUp={() => commit(latest.current)}
          onDoubleClick={() => {
            const g = { ...draft, [def.master]: NEUTRAL_GRADE[def.master] };
            change(g);
            commit(g);
          }}
          title="Double-click to reset"
        />
      </div>
    </div>
  );
}
