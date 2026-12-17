import { useEffect, useRef, useState } from "react";
import { Diamond } from "lucide-react";
import { IDENTITY_TRANSFORM, KEY_EASES, flicksToSeconds, type ClipView, type KeyEase, type Level, type ProjectView, type Transform } from "@framewright/engine-wasm";
import { EASE_LABELS } from "../../player/easing";
import "../../styles/easing.css";
import { player } from "../../player/playback-store";
import { sourceAt, timelineAt } from "../../player/keyframes";
import { timecode } from "../../player/resolve";
import { useProject, useProjectView } from "../../state/project";
import { useSelection } from "../../state/selection";
import { useUiTime } from "../../player/live-time";
import {
  easedSegment,
  EFFECT_PROPS,
  PAN_PROP,
  OPACITY_PROP,
  TRANSFORM_PROPS,
  VOLUME_PROP,
  isTransformProp,
  keysOf,
  rangeFor,
  snapToFrame,
  tOf,
  vOf,
  valueAt,
  xOf,
  yOf,
  type CurveProp,
  type Frame,
} from "./curve-math";

const FIELDS = Object.keys(IDENTITY_TRANSFORM) as (keyof Transform)[];
const PAD = 14;
const HIT = 8;
const EASE_BAR = 36;

interface Found {
  clip: ClipView;
  trackKind: "video" | "audio";
  trackName: string;
  name: string;
}

function findClip(view: ProjectView | null, id: string | null): Found | null {
  if (!view || !id) return null;
  for (const t of view.tracks) {
    const clip = t.clips.find((c) => c.id === id);
    if (clip) {
      const name = clip.title ? `Title: ${clip.title.text}` : clip.adjustment ? "Adjustment layer" : (view.media.find((m) => m.id === clip.media)?.name ?? "Clip");
      return { clip, trackKind: t.kind, trackName: t.name, name };
    }
  }
  return null;
}

/** The properties a clip can animate: picture ones on video tracks, volume when it has sound. */
export function propsFor(view: ProjectView | null, found: Found | null): CurveProp[] {
  if (!found) return [];
  const sound = !found.clip.title && !found.clip.silent && !!view?.media.find((m) => m.id === found.clip.media)?.hasAudio;
  const picture = found.trackKind === "video" ? [OPACITY_PROP, ...TRANSFORM_PROPS, ...EFFECT_PROPS] : [];
  return [...picture, ...(sound ? [VOLUME_PROP, PAN_PROP] : [])];
}

function useEdit() {
  return (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
}

/** Clip picker and the list of animatable properties with their value at the playhead. */
export function PropertyList({ prop, onProp }: { prop: CurveProp["id"]; onProp: (id: CurveProp["id"]) => void }) {
  const view = useProjectView();
  const selected = useSelection((s) => s.clip);
  const t = useUiTime();
  const found = findClip(view, selected);
  const props = propsFor(view, found);
  useEffect(() => {
    if (props.length && !props.some((p) => p.id === prop)) onProp(props[0]!.id);
  }, [found?.clip.id, props.length]);
  const all = (view?.tracks ?? []).flatMap((tr) => tr.clips.map((c) => ({ c, tr })));
  all.sort((a, b) => a.c.start - b.c.start);
  const tc = (s: number) => (view ? timecode(s, view.fpsNum, view.fpsDen) : "");
  return (
    <div className="motion-props">
      <label className="inspector__row">
        <span>Clip</span>
        <select value={found?.clip.id ?? ""} onChange={(e) => useSelection.getState().select(e.target.value || null)}>
          <option value="">Choose a clip</option>
          {all.map(({ c, tr }) => {
            const f = findClip(view, c.id)!;
            return (
              <option key={c.id} value={c.id}>
                {tr.name} · {f.name} at {tc(flicksToSeconds(c.start))}
              </option>
            );
          })}
        </select>
      </label>
      {!found ? (
        <div className="empty-state">
          <p className="empty-state__title">No clip chosen</p>
          <p className="empty-state__text">Pick a clip above, or click one on the Edit timeline, to shape its keyframe curves.</p>
        </div>
      ) : (
        <div className="motion-props__groups">
          {groupProps(props).map(([group, list]) => (
            <section key={group} className="motion-props__group" aria-label={group}>
              <h3 className="motion-props__head">{group}</h3>
              <ul className="motion-props__list">
                {list.map((p) => {
                  const keys = keysOf(found.clip, p.id);
                  const at = sourceAt(found.clip, Math.min(Math.max(t, flicksToSeconds(found.clip.start)), flicksToSeconds(found.clip.start + found.clip.duration)));
                  return (
                    <li key={p.id}>
                      <button type="button" className="motion-props__item" aria-pressed={p.id === prop} onClick={() => onProp(p.id)}>
                        <span>{p.label}</span>
                        <span className="timecode">{p.show(Math.round(valueAt(found.clip, p.id, at)))}</span>
                        <span className="motion-props__keys" title={keys.length ? `${keys.length} keyframe${keys.length === 1 ? "" : "s"}` : "No keyframes"}>
                          <Diamond size={11} aria-hidden="true" className={keys.length ? "motion-props__diamond--on" : "motion-props__diamond"} />
                          {keys.length ? keys.length : ""}
                        </span>
                      </button>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}

/** Sections of the property list, as in the Inspector: level, transform, crop, effects. */
const GROUP_OF: Record<string, string> = {
  opacity: "Level",
  volume: "Level",
  pan: "Level",
  x: "Transform",
  y: "Transform",
  scale: "Transform",
  rotation: "Transform",
  cropLeft: "Crop",
  cropRight: "Crop",
  cropTop: "Crop",
  cropBottom: "Crop",
};
export function groupProps<P extends { id: string }>(props: P[]): [string, P[]][] {
  const out = new Map<string, P[]>();
  for (const p of props) {
    const g = GROUP_OF[p.id] ?? "Effects";
    out.set(g, [...(out.get(g) ?? []), p]);
  }
  return [...out];
}

interface Drag {
  from: number;
  t: number;
  v: number;
  t0: number;
  v0: number;
  moved: boolean;
}

/**
 * The curve of one property over the selected clip. Drag a keyframe to change
 * its time and value (Shift: value only), double-click to add one, Delete to
 * remove the selected one, click elsewhere to move the playhead.
 */
export function CurveGraph({ prop }: { prop: CurveProp["id"] }) {
  const view = useProjectView();
  const selected = useSelection((s) => s.clip);
  const playhead = useUiTime();
  const found = findClip(view, selected);
  const props = propsFor(view, found);
  const p = props.find((x) => x.id === prop) ?? null;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [size, setSize] = useState({ w: 600, h: 200 });
  const [drag, setDrag] = useState<Drag | null>(null);
  const [picked, setPicked] = useState<number | null>(null);
  const edit = useEdit();
  const fps = view ? view.fpsNum / view.fpsDen : 30;

  useEffect(() => {
    const el = wrap.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(() => setSize({ w: Math.max(200, el.clientWidth), h: Math.max(120, el.clientHeight) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => setPicked(null), [selected, prop]);

  const clip = found?.clip ?? null;
  const keys = clip && p ? keysOf(clip, p.id) : [];
  const fixed = clip && p ? valueAt(clip, p.id, clip.sourceIn) : 0;
  const [min, max] = p ? rangeFor(p, keys, fixed) : [0, 1];
  // The easing bar sits above the graph once there is a pair of keys to ease between.
  const graphH = keys.length > 1 ? Math.max(80, size.h - EASE_BAR) : size.h;
  const frame: Frame | null = clip
    ? { width: size.w, height: graphH, pad: PAD, t0: flicksToSeconds(clip.start), t1: flicksToSeconds(clip.start + clip.duration), min, max }
    : null;
  // Keys as drawn: timeline time and value, with the dragged one where the pointer has it.
  const shown = clip
    ? keys
        .map((k) =>
          drag && k.at === drag.from ? { at: k.at, t: drag.t, value: drag.v, ease: k.ease } : { at: k.at, t: timelineAt(clip, k.at), value: k.value, ease: k.ease },
        )
        .sort((a, b) => a.t - b.t)
    : [];

  useEffect(() => {
    const c = canvas.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.round(size.w * dpr);
    c.height = Math.round(graphH * dpr);
    const g = c.getContext("2d");
    if (!g) return;
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, size.w, graphH);
    if (!frame || !p) return;
    g.font = "11px 'JetBrains Mono', monospace";
    // Grid: top, middle and bottom of the range, labelled.
    for (const v of [frame.max, (frame.min + frame.max) / 2, frame.min]) {
      const y = yOf(frame, v);
      g.strokeStyle = "rgba(230,232,235,0.08)";
      g.beginPath();
      g.moveTo(frame.pad, y);
      g.lineTo(size.w - frame.pad, y);
      g.stroke();
      g.fillStyle = "rgba(230,232,235,0.45)";
      g.fillText(p.show(v), frame.pad + 4, Math.min(graphH - 4, Math.max(12, y - 4)));
    }
    // The curve: each key's easing to the next, held flat before the first and after the last.
    g.strokeStyle = "#5FB4D6";
    g.lineWidth = 2;
    g.setLineDash(shown.length ? [] : [6, 4]);
    g.beginPath();
    if (shown.length === 0) {
      g.moveTo(frame.pad, yOf(frame, fixed));
      g.lineTo(size.w - frame.pad, yOf(frame, fixed));
    } else {
      g.moveTo(frame.pad, yOf(frame, shown[0]!.value));
      g.lineTo(xOf(frame, shown[0]!.t), yOf(frame, shown[0]!.value));
      const steps = Math.max(8, Math.round(size.w / 12));
      for (let i = 1; i < shown.length; i++) {
        for (const [t, v] of easedSegment(shown[i - 1]!, shown[i]!, steps, isTransformProp(p.id))) g.lineTo(xOf(frame, t), yOf(frame, v));
      }
      g.lineTo(size.w - frame.pad, yOf(frame, shown[shown.length - 1]!.value));
    }
    g.stroke();
    g.setLineDash([]);
    // Keys.
    for (const k of shown) {
      const x = xOf(frame, k.t);
      const y = yOf(frame, k.value);
      const on = k.at === picked || k.at === drag?.from;
      g.fillStyle = on ? "#F0A63A" : "#E6E8EB";
      g.beginPath();
      g.moveTo(x, y - 6);
      g.lineTo(x + 6, y);
      g.lineTo(x, y + 6);
      g.lineTo(x - 6, y);
      g.closePath();
      g.fill();
    }
    // Playhead.
    if (playhead >= frame.t0 && playhead <= frame.t1) {
      const x = xOf(frame, playhead);
      g.strokeStyle = "#F0A63A";
      g.lineWidth = 1;
      g.beginPath();
      g.moveTo(x, 0);
      g.lineTo(x, graphH);
      g.stroke();
    }
    if (drag) {
      g.fillStyle = "#E6E8EB";
      const label = `${view ? timecode(drag.t, view.fpsNum, view.fpsDen) : drag.t.toFixed(2)}  ${p.show(drag.v)}`;
      g.fillText(label, Math.min(size.w - 150, xOf(frame, drag.t) + 10), Math.max(14, yOf(frame, drag.v) - 10));
    }
  });

  if (!clip || !p || !frame) return <div ref={wrap} className="curves"><p className="pool__empty curves__empty">Pick a clip and a property to see its curve.</p><canvas ref={canvas} hidden /></div>;

  const session = () => useProject.getState().session;
  const local = (e: React.PointerEvent | React.MouseEvent) => {
    const r = canvas.current!.getBoundingClientRect();
    return { x: e.clientX - r.left, y: e.clientY - r.top };
  };
  const hit = (x: number, y: number) =>
    shown.find((k) => Math.abs(xOf(frame, k.t) - x) <= HIT && Math.abs(yOf(frame, k.value) - y) <= HIT) ?? null;
  const lastFrame = frame.t1 - 1 / fps;
  const clampT = (t: number) => Math.min(Math.max(snapToFrame(t, fps), frame.t0), Math.max(frame.t0, lastFrame));
  const clampV = (v: number) => Math.round(Math.min(Math.max(v, frame.min), frame.max));
  const keyTransform = (at: number): Transform | null => clip.transformKeys?.find((k) => k.at === at)?.transform ?? null;
  const setValue = (at: number, v: number) => {
    if (isTransformProp(p.id)) {
      const base = keyTransform(at);
      if (base) session()?.setTransformKey(clip.id, at, { ...base, [p.id]: v });
    } else session()?.setLevelKey(clip.id, p.id, at, v);
  };
  const addAt = (t: number) => {
    const at = sourceAt(clip, clampT(t));
    if (isTransformProp(p.id)) {
      const values = Object.fromEntries(FIELDS.map((k) => [k, Math.round(valueAt(clip, k, at))])) as unknown as Transform;
      edit(() => session()?.setTransformKey(clip.id, at, values));
    } else edit(() => session()?.setLevelKey(clip.id, p.id as Level, at, Math.round(valueAt(clip, p.id, at))));
    setPicked(at);
  };

  const pickedKey = picked === null ? null : (keys.find((k) => k.at === picked) ?? null);
  const kind = isTransformProp(p.id) ? "transform" : p.id;
  const setEase = (ease: KeyEase, at?: number) => edit(() => session()?.setKeyEase(clip.id, kind as "transform" | Level, ease, at));

  return (
    <div ref={wrap} className="curves">
      {keys.length > 1 ? (
        <div className="curves__ease" role="group" aria-label="Easing">
          <label>
            <span>Easing</span>
            <select
              aria-label="Keyframe easing"
              disabled={!pickedKey}
              title={pickedKey ? "How the value moves from this keyframe to the next" : "Click a keyframe to choose its easing"}
              value={pickedKey?.ease ?? ""}
              onChange={(e) => pickedKey && setEase(e.target.value as KeyEase, pickedKey.at)}
            >
              {pickedKey ? null : <option value="">Pick a keyframe</option>}
              {KEY_EASES.map((e) => (
                <option key={e} value={e}>
                  {EASE_LABELS[e]}
                </option>
              ))}
            </select>
          </label>
          <span className="curves__ease-all">
            All keys:
            {(["linear", "in-out", "back", "hold"] as const).map((e) => (
              <button key={e} type="button" className="btn" onClick={() => setEase(e)} title={`Set every ${kind === "transform" ? "transform" : p.label.toLowerCase()} keyframe to ${EASE_LABELS[e].toLowerCase()}`}>
                {EASE_LABELS[e]}
              </button>
            ))}
          </span>
          {kind === "transform" ? <span className="curves__ease-note">Applies to position, size, rotation and crop together.</span> : null}
        </div>
      ) : null}
      <canvas
        ref={canvas}
        className="curves__canvas"
        style={{ width: size.w, height: graphH, cursor: drag ? "grabbing" : undefined }}
        tabIndex={0}
        aria-label={`${p.label} curve`}
        onPointerDown={(e) => {
          const { x, y } = local(e);
          const k = hit(x, y);
          if (k) {
            (e.target as HTMLCanvasElement).setPointerCapture(e.pointerId);
            setPicked(k.at);
            setDrag({ from: k.at, t: k.t, v: k.value, t0: k.t, v0: k.value, moved: false });
          } else {
            setPicked(null);
            void player()?.seek(clampT(tOf(frame, x)));
          }
        }}
        onPointerMove={(e) => {
          const { x, y } = local(e);
          if (!drag) {
            (e.target as HTMLCanvasElement).style.cursor = hit(x, y) ? "grab" : "crosshair";
            return;
          }
          const t = e.shiftKey ? drag.t0 : clampT(tOf(frame, x));
          setDrag({ ...drag, t, v: clampV(vOf(frame, y)), moved: true });
        }}
        onPointerUp={() => {
          if (!drag) return;
          setDrag(null);
          if (!drag.moved) return;
          const to = drag.t === drag.t0 ? drag.from : sourceAt(clip, drag.t);
          edit(() => {
            if (to !== drag.from) session()?.moveKey(clip.id, isTransformProp(p.id) ? "transform" : p.id, drag.from, to);
            if (drag.v !== drag.v0) setValue(to, drag.v);
          });
          setPicked(to);
        }}
        onDoubleClick={(e) => {
          const { x, y } = local(e);
          if (!hit(x, y)) addAt(tOf(frame, x));
        }}
        onKeyDown={(e) => {
          if ((e.key === "Delete" || e.key === "Backspace") && picked !== null) {
            e.preventDefault();
            e.stopPropagation();
            edit(() =>
              isTransformProp(p.id) ? session()?.deleteTransformKey(clip.id, picked) : session()?.deleteLevelKey(clip.id, p.id as Level, picked),
            );
            setPicked(null);
          }
        }}
      />
    </div>
  );
}
