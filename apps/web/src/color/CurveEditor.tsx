import { useEffect, useRef, useState } from "react";
import { STRAIGHT_CURVES, type ClipCurves, type ClipView, type CurvePoint } from "@framewright/engine-wasm";
import { RotateCcw } from "lucide-react";
import { useProject } from "../state/project";
import { curveFn, FLAT_HUE, hueCurveFn, STRAIGHT } from "./curves";

type Channel = keyof ClipCurves;
const CHANNELS: [Channel, string, string][] = [
  ["master", "Master", "var(--fw-text)"],
  ["red", "Red", "#e5484d"],
  ["green", "Green", "#46a758"],
  ["blue", "Blue", "#3e8ee6"],
  ["hueHue", "Hue vs Hue", "var(--fw-text)"],
  ["hueSat", "Hue vs Sat", "var(--fw-text)"],
  ["hueLum", "Hue vs Lum", "var(--fw-text)"],
];
const isHue = (ch: Channel) => ch === "hueHue" || ch === "hueSat" || ch === "hueLum";
const HINT: Partial<Record<Channel, string>> = {
  hueHue: "Pick a colour along the bottom and drag up or down to turn it towards its neighbours.",
  hueSat: "Drag a colour up for richer, down for greyer.",
  hueLum: "Drag a colour up to brighten it, down to darken it.",
};
const SIZE = 200;
const HIT = 10;

const toPx = ([x, y]: CurvePoint): [number, number] => [(x / 1000) * SIZE, SIZE - (y / 1000) * SIZE];
const toPt = (px: number, py: number): CurvePoint => [
  Math.round(Math.min(1000, Math.max(0, (px / SIZE) * 1000))),
  Math.round(Math.min(1000, Math.max(0, ((SIZE - py) / SIZE) * 1000))),
];

/**
 * Master and red, green, blue tone curves for a clip (8.4), and hue-vs curves (8.12). Click to add a
 * point, drag to move it, double-click a point to take it out. Each drag
 * is one undo step.
 */
export function CurveEditor({ clip }: { clip: ClipView }) {
  const saved = clip.curves ?? STRAIGHT_CURVES;
  const [channel, setChannel] = useState<Channel>("master");
  const [draft, setDraft] = useState<ClipCurves>(saved);
  const drag = useRef<number | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => setDraft(saved), [clip.id, JSON.stringify(saved)]); // eslint-disable-line react-hooks/exhaustive-deps

  const hue = isHue(channel);
  const pts = (ch: Channel) => draft[ch] ?? [];
  const points: CurvePoint[] = pts(channel).length ? pts(channel) : hue ? FLAT_HUE : STRAIGHT;
  const save = (c: ClipCurves) => {
    try {
      useProject.getState().session?.setClipCurves(clip.id, c);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
      setDraft(saved);
    }
  };
  /** A curve that is the straight (or, for hue, flat) line again is stored as no points. */
  const tidy = (p: CurvePoint[]): CurvePoint[] =>
    hue
      ? p.every((q) => q[1] === 500)
        ? []
        : p
      : p.length === 2 && p[0]![0] === 0 && p[0]![1] === 0 && p[1]![0] === 1000 && p[1]![1] === 1000
        ? []
        : p;
  const setPoints = (pts: CurvePoint[]) => setDraft({ ...draft, [channel]: pts });
  const local = (e: React.PointerEvent | React.MouseEvent): [number, number] => {
    const r = svg.current!.getBoundingClientRect();
    return [((e.clientX - r.left) / r.width) * SIZE, ((e.clientY - r.top) / r.height) * SIZE];
  };
  const near = (px: number, py: number) => points.findIndex((p) => Math.hypot(toPx(p)[0] - px, toPx(p)[1] - py) <= HIT);

  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const [px, py] = local(e);
    let i = near(px, py);
    if (i < 0) {
      if (points.length >= 16) return;
      const pt = toPt(px, py);
      if (points.some((p) => p[0] === pt[0])) return;
      const next = [...points, pt].sort((a, b) => a[0] - b[0]);
      i = next.indexOf(pt);
      setPoints(next);
    }
    drag.current = i;
    e.currentTarget.setPointerCapture(e.pointerId);
  };
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    const i = drag.current;
    if (i === null) return;
    const [px, py] = local(e);
    const pt = toPt(px, py);
    // A point stays between its neighbours.
    const lo = i > 0 ? points[i - 1]![0] + 1 : 0;
    const hi = i < points.length - 1 ? points[i + 1]![0] - 1 : 1000;
    const next = points.slice();
    next[i] = [Math.min(hi, Math.max(lo, pt[0])), pt[1]];
    setPoints(next);
  };
  const onUp = () => {
    if (drag.current === null) return;
    drag.current = null;
    const c = { ...draft, [channel]: tidy(points) };
    if (JSON.stringify(c) !== JSON.stringify(saved)) save(c);
  };
  const onDouble = (e: React.MouseEvent<SVGSVGElement>) => {
    const [px, py] = local(e);
    const i = near(px, py);
    if (i < 0 || points.length <= 2) return;
    const c = { ...draft, [channel]: tidy(points.filter((_, k) => k !== i)) };
    setDraft(c);
    save(c);
  };

  const f = hue ? hueCurveFn(points) : curveFn(points);
  const path = Array.from({ length: 65 }, (_, k) => {
    const x = k / 64;
    return `${k ? "L" : "M"}${(x * SIZE).toFixed(1)} ${(SIZE - f(x) * SIZE).toFixed(1)}`;
  }).join("");
  const colour = CHANNELS.find((c) => c[0] === channel)![2];
  const bent = CHANNELS.filter(([ch]) => pts(ch).length > 0).map(([, name]) => name);

  return (
    <div className="curves">
      <h3 className="deliver__sub">Curves</h3>
      <div className="curves__bar">
        <div className="seg curves__tabs" role="group" aria-label="Curve channel">
          {CHANNELS.map(([ch, name, swatch]) => (
            <button
              key={ch}
              type="button"
              className="seg__btn curves__tab"
              aria-pressed={channel === ch}
              title={pts(ch).length ? `${name} (changed)` : name}
              onClick={() => setChannel(ch)}
            >
              <i className={`curves__swatch${isHue(ch) ? " curves__swatch--hue" : ""}`} style={isHue(ch) ? undefined : { background: swatch }} aria-hidden="true" />
              {name.replace("Hue vs ", "vs ")}
              {pts(ch).length ? <b className="curves__changed" aria-label="changed"> •</b> : null}
            </button>
          ))}
        </div>
        <button
          type="button"
          className="icon-btn"
          disabled={!bent.length}
          title="Straighten every curve"
          aria-label="Reset curves"
          onClick={() => {
            setDraft({ ...STRAIGHT_CURVES });
            save({ ...STRAIGHT_CURVES });
          }}
        >
          <RotateCcw size={15} aria-hidden="true" />
        </button>
      </div>
      <svg
        ref={svg}
        className="curves__graph"
        viewBox={`0 0 ${SIZE} ${SIZE}`}
        role="img"
        aria-label={`${channel} curve with ${points.length} points`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
        onDoubleClick={onDouble}
      >
        {[0.25, 0.5, 0.75].map((g) => (
          <g key={g} className="curves__grid">
            <line x1={g * SIZE} y1={0} x2={g * SIZE} y2={SIZE} />
            <line x1={0} y1={g * SIZE} x2={SIZE} y2={g * SIZE} />
          </g>
        ))}
        {hue ? (
          <>
            <defs>
              <linearGradient id="curves-hue" x1="0" x2="1" y1="0" y2="0">
                {[0, 60, 120, 180, 240, 300, 360].map((h) => (
                  <stop key={h} offset={h / 360} stopColor={`hsl(${h} 70% 50%)`} />
                ))}
              </linearGradient>
            </defs>
            <rect x={0} y={SIZE - 10} width={SIZE} height={10} fill="url(#curves-hue)" />
            <line className="curves__grid" x1={0} y1={SIZE / 2} x2={SIZE} y2={SIZE / 2} strokeDasharray="3 3" />
          </>
        ) : (
          <line className="curves__grid" x1={0} y1={SIZE} x2={SIZE} y2={0} strokeDasharray="3 3" />
        )}
        <path d={path} fill="none" stroke={colour} strokeWidth={2} />
        {points.map((p, k) => {
          const [x, y] = toPx(p);
          return <circle key={k} cx={x} cy={y} r={4.5} className="curves__point" stroke={colour} />;
        })}
      </svg>
      {HINT[channel] && <p className="inspector__hint">{HINT[channel]}</p>}
      <p className="inspector__hint">Click to add a point, drag to shape the curve, double-click a point to remove it. Curves work on the picture's display values, after Primaries and before the LUT.</p>
    </div>
  );
}
