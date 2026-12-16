import { useEffect, useState } from "react";
import { COLOUR_LIST_ID } from "../state/recent-colours";
import { NO_EFFECTS, type ClipEffects, type ClipView } from "@framewright/engine-wasm";
import { useProject } from "../state/project";
import { LevelKeyButtons, commitLevel, useLevelKeys } from "../pages/edit/LevelKeys";
import { FILM_LOOKS, NO_LOOK, colourPopLook, duotoneLook, hueOfHex } from "./film-looks";
import { ColourDropper } from "../pages/edit/ColourDropper";

const SLIDERS = [
  ["blur", "Blur", "Soften the whole picture"],
  ["sharpen", "Sharpen", "Bring out fine detail"],
  ["vignette", "Vignette", "Darken the corners to draw the eye in"],
  ["glow", "Glow", "Let the bright parts bloom into their surroundings"],
  ["grain", "Grain", "Film grain that moves from frame to frame"],
] as const;

/** Effects without keyframes; they run before the others. */
const PLAIN = [
  ["denoise", "Denoise", "Smooths grainy low-light footage while keeping edges sharp. Runs before the other effects."],
  ["smoothSkin", "Smooth skin", "Softens skin while keeping eyes, hair and outlines sharp"],
  ["rgbSplit", "RGB split", "Pulls red and blue apart from green, stronger towards the edges: a lens or glitch look"],
  ["shake", "Camera shake", "A handheld wobble that never repeats; the picture zooms in a little so the edges stay hidden"],
  ["posterize", "Posterize", "Flattens colours into a few bold bands, for a poster or comic look"],
  ["vhs", "VHS", "Scanlines, wobbling lines, smeared colour and tape noise, like an old home video"],
  ["kaleidoscope", "Kaleidoscope", "Mirrors the picture into wedges around the centre; turn it up for more wedges"],
  ["tiltShift", "Miniature (tilt-shift)", "Blurs the top and bottom and lifts the colour, so real places look like a tiny model"],
  ["bulge", "Lens bulge", "Swells the middle of the picture like a fisheye or peephole lens"],
  ["glitch", "Glitch", "Bands of the picture jump sideways and the colours tear apart now and then, like a broken signal"],
  ["halftone", "Halftone", "Turns the picture into printed dots, like a comic book or an old newspaper"],
  ["zoomBlur", "Zoom blur", "Streaks the picture out from the middle, like zooming in fast"],
  ["cartoon", "Cartoon", "Flattens the colours and draws dark ink lines around shapes, like a comic or cartoon"],
  ["pixelate", "Pixelate", "Breaks the picture into big square blocks, like a mosaic"],
  ["sketch", "Sketch", "Turns the picture into a pencil drawing on white paper"],
  ["ripple", "Ripple", "Makes the picture wobble in waves, like heat haze or looking through water"],
  ["neonEdges", "Neon edges", "Turns outlines into glowing neon lines on a dark picture"],
  ["swirl", "Swirl", "Twists the middle of the picture round, like water down a drain"],
  ["outline", "Outline", "Draws a white sticker-style border round see-through pictures: cut-outs, stickers and logos"],
  ["dropShadow", "Drop shadow", "Casts a soft shadow behind see-through pictures (cut-outs, stickers, logos) so they lift off the background"],
  ["lensFlare", "Lens flare", "A sun-like light in the top corner with a soft streak and coloured ghosts across the picture"],
] as const;

/** Denoise, smooth skin, RGB split, camera shake, posterize, VHS, kaleidoscope, miniature, lens bulge, glitch, blur, sharpen, vignette, glow, grain and film looks for the clip under the playhead. */
export function EffectsControls({ clip }: { clip: ClipView }) {
  const saved = clip.effects ?? NO_EFFECTS;
  const [draft, setDraft] = useState<ClipEffects>(saved);
  useEffect(() => setDraft(saved), [clip.id, saved.blur, saved.sharpen, saved.vignette, saved.glow, saved.grain, saved.denoise, saved.smoothSkin, saved.rgbSplit, saved.shake, saved.posterize, saved.vhs, saved.kaleidoscope, saved.tiltShift, saved.bulge, saved.glitch, saved.halftone, saved.zoomBlur, saved.cartoon, saved.pixelate, saved.sketch, saved.ripple, saved.neonEdges, saved.swirl, saved.outline, saved.dropShadow, saved.lensFlare]); // eslint-disable-line react-hooks/exhaustive-deps
  const apply = (fx: ClipEffects) => {
    try {
      useProject.getState().session?.setClipEffects(clip.id, fx);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const commit = () => {
    if (PLAIN.some(([f]) => (draft[f] ?? 0) !== (saved[f] ?? 0)) || SLIDERS.some(([f]) => (draft[f] ?? 0) !== (saved[f] ?? 0))) apply(draft);
  };
  return (
    <div className="keyer">
      <h3 className="deliver__sub">Effects</h3>
      <label className="inspector__row" title="Sets the grade, curves and effects together; undo takes it off in one step">
        <span>Film look</span>
        <select
          aria-label="Film look"
          value=""
          onChange={(e) => {
            const id = e.target.value;
            const look = id === "none" ? { ...NO_LOOK, label: "No look" } : FILM_LOOKS.find((l) => l.id === id);
            if (!look) return;
            try {
              useProject.getState().session?.applyLook(clip.id, look, `Film look: ${look.label}`);
            } catch (err) {
              useProject.setState({ notice: err instanceof Error ? err.message : String(err) });
            }
          }}
        >
          <option value="">Apply a look…</option>
          {FILM_LOOKS.map((l) => (
            <option key={l.id} value={l.id} title={l.hint}>
              {l.label}
            </option>
          ))}
          <option value="none">Clear (neutral grade, no effects)</option>
        </select>
        <span />
      </label>
      <DuotoneRow clipId={clip.id} />
      <ColourPopRow clipId={clip.id} />
      {PLAIN.map(([field, label, hint]) => (
        <label key={field} className="inspector__row" title={hint}>
          <span>{label}</span>
          <input
            type="range"
            min={0}
            max={1000}
            step={10}
            aria-label={label}
            value={draft[field] ?? 0}
            onChange={(e) => setDraft({ ...draft, [field]: Number(e.target.value) })}
            onPointerUp={commit}
            onKeyUp={commit}
            onDoubleClick={() => apply({ ...draft, [field]: 0 })}
          />
          <output className="timecode">{Math.round((draft[field] ?? 0) / 10)}%</output>
          <span />
        </label>
      ))}
      {SLIDERS.map(([field, label, hint]) => (
        <EffectSlider key={field} clip={clip} field={field} label={label} hint={hint} draft={draft} setDraft={setDraft} commit={commit} apply={apply} />
      ))}
    </div>
  );
}

function tryEdit(fn: () => void) {
  try {
    fn();
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
  }
}

/** One effect amount: fixed, or keyframed (◆) so it changes over the clip. */
function EffectSlider({
  clip,
  field,
  label,
  hint,
  draft,
  setDraft,
  commit,
  apply,
}: {
  clip: ClipView;
  field: (typeof SLIDERS)[number][0];
  label: string;
  hint: string;
  draft: ClipEffects;
  setDraft: (fx: ClipEffects) => void;
  commit: () => void;
  apply: (fx: ClipEffects) => void;
}) {
  const k = useLevelKeys(clip, field);
  const [live, setLive] = useState<number | null>(null);
  const value = k.animated ? (live ?? k.value) : draft[field];
  const save = (v: number) => {
    setLive(null);
    if (k.animated) commitLevel(clip, field, k, v, () => undefined, tryEdit);
    else commit();
  };
  return (
    <label className="inspector__row" title={k.animated ? `${hint}. Keyframed: changes save a keyframe at the playhead.` : hint}>
      <span>{label}</span>
      <input
        type="range"
        min={0}
        max={1000}
        step={10}
        aria-label={label}
        value={value}
        onChange={(e) => {
          const v = Number(e.target.value);
          if (k.animated) setLive(v);
          else setDraft({ ...draft, [field]: v });
        }}
        onPointerUp={() => save(value)}
        onKeyUp={() => save(value)}
        onDoubleClick={() => (k.animated ? save(0) : apply({ ...draft, [field]: 0 }))}
      />
      <output className="timecode">{Math.round(value / 10)}%</output>
      <LevelKeyButtons clip={clip} level={field} state={k} value={value} onEdit={tryEdit} />
    </label>
  );
}

/** Duotone in any two colours: shadows in the first, highlights in the second, as one undo step. */
function DuotoneRow({ clipId }: { clipId: string }) {
  const [dark, setDark] = useState("#1b1f6b");
  const [light, setLight] = useState("#ff7ac8");
  return (
    <div className="inspector__row" title="The picture in two colours: shadows in the first, highlights in the second">
      <span>Duotone</span>
      <span>
        <input type="color" list={COLOUR_LIST_ID} aria-label="Duotone shadows" value={dark} onChange={(e) => setDark(e.target.value)} />{" "}
        <input type="color" list={COLOUR_LIST_ID} aria-label="Duotone highlights" value={light} onChange={(e) => setLight(e.target.value)} />{" "}
        <button
          type="button"
          className="btn"
          onClick={() => {
            try {
              useProject.getState().session?.applyLook(clipId, duotoneLook(dark, light), "Duotone");
            } catch (err) {
              useProject.setState({ notice: err instanceof Error ? err.message : String(err) });
            }
          }}
        >
          Apply
        </button>
      </span>
      <span />
    </div>
  );
}

function ColourPopRow({ clipId }: { clipId: string }) {
  const [keep, setKeep] = useState("#d8262b");
  const hue = hueOfHex(keep);
  return (
    <div className="inspector__row" title="Black and white except one colour, such as a red coat. Pick the colour to keep, or take it from the viewer with the dropper.">
      <span>Colour pop</span>
      <span>
        <input type="color" list={COLOUR_LIST_ID} aria-label="Colour to keep" value={keep} onChange={(e) => setKeep(e.target.value)} />
        <ColourDropper label="colour to keep" onPick={setKeep} />{" "}
        <button
          type="button"
          className="btn"
          disabled={hue === null}
          title={hue === null ? "Pick a colour, not a grey" : undefined}
          onClick={() => {
            if (hue === null) return;
            try {
              useProject.getState().session?.applyLook(clipId, colourPopLook(hue), "Colour pop");
            } catch (err) {
              useProject.setState({ notice: err instanceof Error ? err.message : String(err) });
            }
          }}
        >
          Apply
        </button>
      </span>
      <span />
    </div>
  );
}
