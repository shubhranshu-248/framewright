import { useEffect, useRef, useState } from "react";
import { IDENTITY_TRANSFORM, KEY_EASES, type ClipView, type KeyEase, type Transform } from "@framewright/engine-wasm";
import { EASE_LABELS } from "../../player/easing";
import { player } from "../../player/playback-store";
import { kenBurnsKeys, sourceAt, timelineAt, transformAt } from "../../player/keyframes";
import { useProject, useProjectView } from "../../state/project";
import { reframeClip, useReframe } from "../../state/reframe";
import { stabiliseClip, useStabilise, type StabiliseMode } from "../../state/stabilise";
import { PIP_PRESETS, pipGroups } from "../../player/pip";
import { useUiTime } from "../../player/live-time";

interface Control {
  key: keyof Transform;
  label: string;
  min: number;
  max: number;
  step: number;
  /** Shown value from the stored one. */
  show: (v: number) => string;
}

const pct = (v: number) => `${(v / 10).toFixed(1)}%`;

/** Slider ranges cover everyday use; the engine allows more (see TRANSFORM_RANGE). */
export const TRANSFORM_CONTROLS: Control[] = [
  { key: "x", label: "Position X", min: -1000, max: 1000, step: 5, show: pct },
  { key: "y", label: "Position Y", min: -1000, max: 1000, step: 5, show: pct },
  { key: "scale", label: "Size", min: 10, max: 4000, step: 10, show: pct },
  { key: "rotation", label: "Rotation", min: -1800, max: 1800, step: 5, show: (v) => `${(v / 10).toFixed(1)}°` },
  { key: "cropLeft", label: "Crop left", min: 0, max: 450, step: 5, show: pct },
  { key: "cropRight", label: "Crop right", min: 0, max: 450, step: 5, show: pct },
  { key: "cropTop", label: "Crop top", min: 0, max: 450, step: 5, show: pct },
  { key: "cropBottom", label: "Crop bottom", min: 0, max: 450, step: 5, show: pct },
];

function same(a: Transform, b: Transform): boolean {
  return (Object.keys(IDENTITY_TRANSFORM) as (keyof Transform)[]).every((k) => a[k] === b[k]);
}

/**
 * Position, size, rotation and crop of a video clip. Dragging previews in the
 * viewer; releasing saves one undo step. Double-click a slider to reset it.
 */
export function TransformEditor({ clip, onEdit }: { clip: ClipView; onEdit: (fn: () => void) => void }) {
  const t = useUiTime();
  const keys = clip.transformKeys ?? [];
  const animated = keys.length > 0;
  const view = useProjectView();
  const fps = view ? view.fpsNum / view.fpsDen : 30;
  const inside = t >= clip.start / 705_600_000 && t < (clip.start + clip.duration) / 705_600_000;
  // The media time under the playhead, snapped onto a key within half a frame.
  const rawAt = sourceAt(clip, t);
  const halfFrame = (705_600_000 / fps / 2) * ((clip.speed ?? 1000) / 1000);
  const keyHere = keys.find((k) => Math.abs(k.at - rawAt) <= halfFrame) ?? null;
  const at = keyHere ? keyHere.at : rawAt;
  const saved = animated ? (transformAt(keys, at / 705_600_000) ?? IDENTITY_TRANSFORM) : (clip.transform ?? IDENTITY_TRANSFORM);
  const [draft, setDraft] = useState<Transform>(saved);
  const dragging = useRef(false);
  const savedKey = Object.values(saved).join(",");
  useEffect(() => {
    if (!dragging.current) setDraft(saved);
  }, [clip.id, savedKey]);
  useEffect(() => () => player()?.previewTransform(null, null), [clip.id]);

  const session = () => useProject.getState().session;
  function kenBurns() {
    const s = session();
    if (!s) return;
    const startSecs = clip.start / 705_600_000;
    const endSecs = (clip.start + clip.duration) / 705_600_000 - 1 / fps;
    const [from, to] = kenBurnsKeys(clip.transform ?? IDENTITY_TRANSFORM);
    try {
      if (animated) s.deleteTransformKey(clip.id);
      s.setTransformKey(clip.id, sourceAt(clip, startSecs), from);
      s.setTransformKey(clip.id, sourceAt(clip, Math.max(startSecs, endSecs)), to);
      s.setKeyEase(clip.id, "transform", "in-out", sourceAt(clip, startSecs));
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  }
  const change = (next: Transform) => {
    dragging.current = true;
    setDraft(next);
    player()?.previewTransform(clip.id, next);
  };
  const commit = (next: Transform = draft) => {
    dragging.current = false;
    player()?.previewTransform(null, null);
    if (same(next, saved)) return;
    if (animated) {
      if (!inside) {
        useProject.setState({ notice: "Move the playhead onto the clip to set a keyframe" });
        setDraft(saved);
        return;
      }
      onEdit(() => session()?.setTransformKey(clip.id, at, next));
    } else onEdit(() => session()?.setClipTransform(clip.id, next));
  };
  const jump = (dir: 1 | -1) => {
    const times = keys.map((k) => timelineAt(clip, k.at));
    const target = dir > 0 ? times.find((x) => x > t + 1e-6) : [...times].reverse().find((x) => x < t - 1e-6);
    if (target !== undefined) void player()?.seek(target);
  };

  return (
    <fieldset className="transform">
      <legend>Transform{animated ? ` · ${keys.length} keyframe${keys.length > 1 ? "s" : ""}` : ""}</legend>
      <div className="transform__keys">
        <button type="button" className="btn" aria-label="Previous keyframe" disabled={!animated} onClick={() => jump(-1)}>
          ◀
        </button>
        <button
          type="button"
          className={`btn transform__key${keyHere ? " transform__key--on" : ""}`}
          disabled={!inside}
          title={keyHere ? "Remove the keyframe at the playhead" : "Add a keyframe at the playhead with these values"}
          onClick={() =>
            onEdit(() => (keyHere ? session()?.deleteTransformKey(clip.id, keyHere.at) : session()?.setTransformKey(clip.id, at, draft)))
          }
        >
          ◆ {keyHere ? "Remove keyframe" : "Keyframe"}
        </button>
        <button type="button" className="btn" aria-label="Next keyframe" disabled={!animated} onClick={() => jump(1)}>
          ▶
        </button>
        {animated ? (
          <button type="button" className="btn" title="Remove all keyframes; the clip keeps its fixed transform" onClick={() => onEdit(() => session()?.deleteTransformKey(clip.id))}>
            Clear
          </button>
        ) : null}
        {keyHere && keyHere !== keys[keys.length - 1] ? (
          <select
            aria-label="Easing to the next keyframe"
            title="How the picture moves from this keyframe to the next"
            value={keyHere.ease ?? "linear"}
            onChange={(e) => onEdit(() => session()?.setKeyEase(clip.id, "transform", e.target.value as KeyEase, keyHere.at))}
          >
            {KEY_EASES.map((e) => (
              <option key={e} value={e}>
                {EASE_LABELS[e]}
              </option>
            ))}
          </select>
        ) : null}
      </div>
      {TRANSFORM_CONTROLS.map((c) => (
        <label key={c.key} className="inspector__row">
          <span>{c.label}</span>
          <input
            type="range"
            min={c.min}
            max={c.max}
            step={c.step}
            value={draft[c.key]}
            onChange={(e) => change({ ...draft, [c.key]: Number(e.target.value) })}
            onPointerUp={() => commit()}
            onKeyUp={() => commit()}
            onDoubleClick={() => {
              const next = { ...draft, [c.key]: IDENTITY_TRANSFORM[c.key] };
              setDraft(next);
              commit(next);
            }}
            title="Double-click to reset"
          />
          <output className="timecode">{c.show(draft[c.key])}</output>
        </label>
      ))}
      <div className="grade__actions">
        <button type="button" className="btn" disabled={same(draft, IDENTITY_TRANSFORM)} onClick={() => commit({ ...IDENTITY_TRANSFORM })}>
          Reset
        </button>
        <PipSelect aspect={view ? view.width / view.height : 16 / 9} onPick={(next) => commit(next)} />
        <button type="button" className="btn" title="A slow push-in across the whole clip, made of two keyframes" onClick={kenBurns}>
          Ken Burns
        </button>
        <ReframeButton clip={clip} />
        <StabiliseButton clip={clip} />
      </div>
    </fieldset>
  );
}

/** Picture-in-picture and split-screen layouts in one pick (one undo step, or a keyframe when animated). */
function PipSelect({ aspect, onPick }: { aspect: number; onPick: (t: Transform) => void }) {
  return (
    <select
      aria-label="Picture in picture"
      value=""
      title="Shrink the clip into a corner, or crop it into one half of the frame, so the track below shows around it"
      onChange={(e) => {
        const p = PIP_PRESETS.find((x) => x.id === e.target.value);
        if (p) onPick(p.make(aspect));
      }}
    >
      <option value="">Picture in picture…</option>
      {pipGroups().map(([group, presets]) => (
        <optgroup key={group} label={group}>
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </optgroup>
      ))}
    </select>
  );
}

/** Fill the frame and follow the action or the faces (wide shots in vertical projects, and the other way round). */
function ReframeButton({ clip }: { clip: ClipView }) {
  const { busy, progress } = useReframe();
  if (clip.title || clip.adjustment || clip.freeze) return null;
  return (
    <select
      aria-label="Smart reframe"
      value=""
      disabled={busy}
      title="Enlarge the clip to fill the frame and slide it to keep the subject in view, as keyframes (for wide shots in a vertical project, or the other way round). Following faces finds them on this device first; the first time downloads a small face finder."
      onChange={(e) => {
        const follow = e.target.value as "action" | "faces" | "";
        if (follow) void reframeClip(clip, follow);
      }}
    >
      <option value="">{busy ? `Reframing… ${Math.round(progress * 100)}%` : "Smart reframe…"}</option>
      <option value="faces">Follow faces</option>
      <option value="action">Follow the action</option>
    </select>
  );
}

function StabiliseButton({ clip }: { clip: ClipView }) {
  const { busy, progress } = useStabilise();
  const media = useProjectView()?.media.find((m) => m.id === clip.media);
  if (clip.title || clip.adjustment || clip.freeze || !media || media.still) return null;
  return (
    <select
      aria-label="Stabilise"
      value=""
      disabled={busy}
      title="Steady a handheld shot: the shake is undone with position keyframes and the picture enlarged just enough to hide the edges (replaces the clip's position keyframes)"
      onChange={(e) => {
        const mode = e.target.value as StabiliseMode | "";
        if (mode) void stabiliseClip(clip, mode);
      }}
    >
      <option value="">{busy ? `Stabilising… ${Math.round(progress * 100)}%` : "Stabilise…"}</option>
      <option value="smooth">Smooth the camera</option>
      <option value="tripod">Lock it like a tripod</option>
    </select>
  );
}
