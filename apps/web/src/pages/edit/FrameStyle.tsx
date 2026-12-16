import { useEffect, useState } from "react";
import { COLOUR_LIST_ID } from "../../state/recent-colours";
import type { ClipFrame, ClipView } from "@framewright/engine-wasm";
import { applyFrame, FRAME_PRESETS, PLAIN_FRAME, presetOf, setBlurFill } from "../../state/frame-style";
import { ColourDropper } from "./ColourDropper";

/**
 * Frame for a video clip: rounded corners, a border and a drop shadow, as
 * picture-in-picture, cards and camera bubbles usually have. Sliders
 * preview locally and commit on release, so one drag is one undo step.
 */
export function FrameStyle({ clip }: { clip: ClipView }) {
  const [f, setF] = useState<ClipFrame>(clip.frame ?? PLAIN_FRAME);
  useEffect(() => setF(clip.frame ?? PLAIN_FRAME), [clip.id, clip.frame]);
  const commit = (next: ClipFrame = f) => {
    const now = clip.frame ?? PLAIN_FRAME;
    if (next.radius === now.radius && next.border === now.border && next.shadow === now.shadow && next.borderColor === now.borderColor) return;
    applyFrame(clip.id, next);
  };
  const preset = presetOf(f);
  const slider = (key: "radius" | "border" | "shadow", label: string, max: number, hint: string, unit: (v: number) => string) => (
    <label className="inspector__row" title={hint}>
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={max}
        aria-label={`Frame ${label.toLowerCase()}`}
        value={f[key]}
        onChange={(e) => setF({ ...f, [key]: Number(e.target.value) })}
        onPointerUp={() => commit()}
        onKeyUp={() => commit()}
        onBlur={() => commit()}
      />
      <output className="timecode">{unit(f[key])}</output>
    </label>
  );
  return (
    <>
      <div className="inspector__row" title="Fills the empty space around the picture (say a wide clip in a tall video) with a blurred, enlarged copy of it instead of black">
        <span>Background</span>
        <label className="inspector__check">
          <input type="checkbox" checked={!!clip.blurFill} onChange={(e) => setBlurFill(clip.id, e.target.checked)} />
          Blurred copy around the picture
        </label>
      </div>
      <label className="inspector__row" title="Rounded corners, a border and a drop shadow around the picture. Shrink the clip first (picture in picture) to see the shadow.">
        <span>Frame</span>
        <select
          aria-label="Frame"
          value={preset}
          onChange={(e) => {
            const p = FRAME_PRESETS.find((x) => x.id === e.target.value);
            if (!p) return;
            setF(p.frame);
            commit(p.frame);
          }}
        >
          {FRAME_PRESETS.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
          {preset === "custom" ? <option value="custom">Custom</option> : null}
        </select>
      </label>
      {preset !== "plain" ? (
        <>
          {slider("radius", "Corners", 1000, "How round the corners are; all the way makes a square picture a circle", (v) => `${Math.round(v / 10)}%`)}
          {slider("border", "Border", 100, "Border width, as a share of the picture's shorter side", (v) => `${(v / 10).toFixed(1)}%`)}
          {f.border > 0 ? (
            <label className="inspector__row">
              <span>Border colour</span>
              <input
                type="color" list={COLOUR_LIST_ID}
                aria-label="Frame border colour"
                value={f.borderColor}
                onChange={(e) => setF({ ...f, borderColor: e.target.value })}
                onBlur={() => commit()}
              />
              <ColourDropper label="border colour" onPick={(hex) => commit({ ...f, borderColor: hex })} />
            </label>
          ) : null}
          {slider("shadow", "Shadow", 1000, "A soft shadow under the picture", (v) => `${Math.round(v / 10)}%`)}
        </>
      ) : null}
    </>
  );
}
