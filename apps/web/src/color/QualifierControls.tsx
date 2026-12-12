import { useEffect, useState } from "react";
import { DEFAULT_QUALIFIER, type ClipQualifier, type ClipView } from "@framewright/engine-wasm";
import type { Player } from "../player/player";
import { useProject } from "../state/project";
import { HUES } from "./qualifier";

type Field = keyof ClipQualifier;

const PICK: readonly [Field, string, number, number, string][] = [
  ["hue", "Hue", 0, 359, "The colour to pick, around the colour wheel"],
  ["hueWidth", "Hue width", 1, 180, "How far either side of that hue still counts"],
  ["satMin", "Sat. low", 0, 1000, "Leave out colours greyer than this"],
  ["satMax", "Sat. high", 0, 1000, "Leave out colours more vivid than this"],
  ["lumaMin", "Bright low", 0, 1000, "Leave out colours darker than this"],
  ["lumaMax", "Bright high", 0, 1000, "Leave out colours brighter than this"],
  ["soft", "Softness", 0, 500, "Blend the edge of the selection"],
];

const ADJUST: readonly [Field, string, number, number, string][] = [
  ["hueShift", "Hue shift", -180, 180, "Turn the picked colours around the wheel"],
  ["sat", "Saturation", 0, 2000, "Mute or boost the picked colours"],
  ["luma", "Brightness", -500, 500, "Darken or brighten the picked colours"],
];

function shown(field: Field, v: number): string {
  if (field === "hue" || field === "hueWidth" || field === "hueShift") return `${v}°`;
  if (field === "sat") return `${(v / 1000).toFixed(2)}×`;
  if (field === "luma") return `${v > 0 ? "+" : ""}${(v / 10).toFixed(0)}%`;
  return `${Math.round(v / 10)}%`;
}

/** Keep each low end at or under its high end while a slider moves. */
function ordered(q: ClipQualifier, field: Field): ClipQualifier {
  const out = { ...q };
  if (field === "satMin" && out.satMin > out.satMax) out.satMax = out.satMin;
  if (field === "satMax" && out.satMax < out.satMin) out.satMin = out.satMax;
  if (field === "lumaMin" && out.lumaMin > out.lumaMax) out.lumaMax = out.lumaMin;
  if (field === "lumaMax" && out.lumaMax < out.lumaMin) out.lumaMin = out.lumaMax;
  return out;
}

/** HSL qualifier for the clip under the playhead: pick a colour range, then correct only it (8.12). */
export function QualifierControls({ clip, player }: { clip: ClipView; player: React.RefObject<Player | null> }) {
  const saved = clip.qualifier ?? null;
  const [draft, setDraft] = useState<ClipQualifier | null>(saved);
  const [highlight, setHighlight] = useState(false);
  const savedKey = JSON.stringify(saved);
  useEffect(() => setDraft(saved), [clip.id, savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    player.current?.previewQualifier(highlight && saved ? clip.id : null, saved, highlight);
  }, [highlight, clip.id, savedKey]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => player.current?.previewQualifier(null, null), [player]);

  const apply = (q: ClipQualifier | null) => {
    try {
      useProject.getState().session?.setClipQualifier(clip.id, q);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
    if (!highlight) player.current?.previewQualifier(null, null);
  };
  const commit = () => {
    if (draft && JSON.stringify(draft) !== savedKey) apply(draft);
  };
  const change = (field: Field, v: number) => {
    if (!draft) return;
    const q = ordered({ ...draft, [field]: v }, field);
    setDraft(q);
    player.current?.previewQualifier(clip.id, q, highlight);
  };
  const slider = ([field, label, min, max, hint]: readonly [Field, string, number, number, string]) =>
    draft ? (
      <label key={field} className="inspector__row" title={hint}>
        <span>{label}</span>
        <input
          type="range"
          min={min}
          max={max}
          step={field === "hue" || field === "hueWidth" || field === "hueShift" ? 1 : 10}
          aria-label={`Qualifier ${label.toLowerCase()}`}
          className={field === "hue" ? "qualifier__hue" : undefined}
          value={draft[field]}
          onChange={(e) => change(field, Number(e.target.value))}
          onPointerUp={commit}
          onKeyUp={commit}
          onDoubleClick={() => {
            const q = { ...draft, [field]: DEFAULT_QUALIFIER[field] };
            setDraft(q);
            apply(q);
          }}
        />
        <output className="timecode">{shown(field, draft[field])}</output>
      </label>
    ) : null;

  return (
    <div className="keyer qualifier">
      <h3 className="deliver__sub">Qualifier</h3>
      <div className="inspector__row keyer__row">
        <span>Pick</span>
        <div className="keyer__buttons qualifier__hues" role="group" aria-label="Qualifier colour">
          <button type="button" className="btn" aria-pressed={!saved} onClick={() => saved && apply(null)}>
            Off
          </button>
          {HUES.map((h) => (
            <button
              key={h.label}
              type="button"
              className="btn"
              aria-pressed={!!saved && saved.hue === h.hue}
              onClick={() => apply({ ...(saved ?? DEFAULT_QUALIFIER), hue: h.hue })}
            >
              <span className="qualifier__swatch" style={{ background: `hsl(${h.hue} 70% 50%)` }} aria-hidden="true" />
              {h.label}
            </button>
          ))}
        </div>
      </div>
      {draft ? (
        <>
          {PICK.map(slider)}
          <label className="inspector__row">
            <span>Show selection</span>
            <input type="checkbox" checked={highlight} onChange={(e) => setHighlight(e.target.checked)} />
            <span />
          </label>
          <h4 className="qualifier__sub">Correct the picked colours</h4>
          {ADJUST.map(slider)}
        </>
      ) : null}
      <p className="inspector__hint">
        Picks one range of colours, such as skin, sky or grass, and changes only those. Show selection greys out everything not picked while you set the range (viewer only). Double-click a slider to reset it.
      </p>
    </div>
  );
}
