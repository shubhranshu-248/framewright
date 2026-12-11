import { useEffect, useState } from "react";
import { BLEND_MODES, flicksToSeconds, secondsToFlicks, type BlendMode } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../../state/project";
import { useSelection } from "../../state/selection";

const BLEND_LABEL: Record<BlendMode, string> = { normal: "Normal", screen: "Screen", multiply: "Multiply", add: "Add" };

function formatDb(db: number): string {
  if (db <= -60) return "-∞ dB";
  return `${db > 0 ? "+" : ""}${db.toFixed(1)} dB`;
}

/** Settings of the selected clip. Sliders preview locally and commit once on release, so one drag is one undo step. */
export function Inspector() {
  const view = useProjectView();
  const selected = useSelection((s) => s.clip);
  let found: { trackKind: string; clip: NonNullable<typeof view>["tracks"][number]["clips"][number] } | null = null;
  for (const t of view?.tracks ?? []) {
    const c = t.clips.find((x) => x.id === selected);
    if (c) found = { trackKind: t.kind, clip: c };
  }
  const clip = found?.clip ?? null;
  const media = view?.media.find((m) => m.id === clip?.media) ?? null;
  const [opacity, setOpacity] = useState(100);
  const [db, setDb] = useState(0);
  const [fadeIn, setFadeIn] = useState("0");
  const [fadeOut, setFadeOut] = useState("0");
  useEffect(() => setOpacity(Math.round((clip?.opacity ?? 1000) / 10)), [clip?.id, clip?.opacity]);
  useEffect(() => setDb((clip?.volumeMb ?? 0) / 100), [clip?.id, clip?.volumeMb]);
  useEffect(() => {
    setFadeIn(flicksToSeconds(clip?.fadeIn ?? 0).toFixed(2));
    setFadeOut(flicksToSeconds(clip?.fadeOut ?? 0).toFixed(2));
  }, [clip?.id, clip?.fadeIn, clip?.fadeOut]);

  if (!clip || !found) return <p className="pool__empty">Select a clip to see its settings.</p>;
  const session = () => useProject.getState().session;
  const tryEdit = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const commitOpacity = () => {
    if (Math.round(clip.opacity / 10) !== opacity) tryEdit(() => session()?.setClipOpacity(clip.id, opacity * 10));
  };
  const commitDb = () => {
    if (Math.round(db * 100) !== clip.volumeMb) tryEdit(() => session()?.setClipVolume(clip.id, Math.round(db * 100)));
  };
  const commitFades = () => {
    const fi = Math.max(0, Number(fadeIn) || 0);
    const fo = Math.max(0, Number(fadeOut) || 0);
    const inF = secondsToFlicks(fi);
    const outF = secondsToFlicks(fo);
    if (inF === clip.fadeIn && outF === clip.fadeOut) return;
    if (inF + outF > clip.duration) {
      useProject.setState({ notice: "The fades together cannot be longer than the clip" });
      setFadeIn(flicksToSeconds(clip.fadeIn).toFixed(2));
      setFadeOut(flicksToSeconds(clip.fadeOut).toFixed(2));
      return;
    }
    tryEdit(() => session()?.setClipFades(clip.id, inF, outF));
  };
  const isVideo = found.trackKind === "video";
  const hasSound = !!media?.hasAudio;

  return (
    <div className="inspector">
      <p className="inspector__name">{media?.name ?? "Clip"}</p>
      {isVideo ? (
        <>
          <label className="inspector__row">
            <span>Opacity</span>
            <input
              type="range"
              min={0}
              max={100}
              value={opacity}
              onChange={(e) => setOpacity(Number(e.target.value))}
              onPointerUp={commitOpacity}
              onKeyUp={commitOpacity}
              onBlur={commitOpacity}
            />
            <output className="timecode">{opacity}%</output>
          </label>
          <label className="inspector__row">
            <span>Blend</span>
            <select value={clip.blend} onChange={(e) => tryEdit(() => session()?.setClipBlend(clip.id, e.target.value as BlendMode))}>
              {BLEND_MODES.map((m) => (
                <option key={m} value={m}>
                  {BLEND_LABEL[m]}
                </option>
              ))}
            </select>
          </label>
        </>
      ) : null}
      {hasSound ? (
        <label className="inspector__row">
          <span>Volume</span>
          <input
            type="range"
            min={-60}
            max={12}
            step={0.5}
            value={db}
            onChange={(e) => setDb(Number(e.target.value))}
            onPointerUp={commitDb}
            onKeyUp={commitDb}
            onBlur={commitDb}
            onDoubleClick={() => {
              setDb(0);
              if (clip.volumeMb !== 0) tryEdit(() => session()?.setClipVolume(clip.id, 0));
            }}
            title="Double-click to reset to 0 dB"
          />
          <output className="timecode">{formatDb(db)}</output>
        </label>
      ) : null}
      <div className="inspector__row inspector__row--fades">
        <span>Fades</span>
        <label>
          In
          <input
            type="number"
            min={0}
            step={0.1}
            value={fadeIn}
            onChange={(e) => setFadeIn(e.target.value)}
            onBlur={commitFades}
            onKeyDown={(e) => e.key === "Enter" && commitFades()}
          />
        </label>
        <label>
          Out
          <input
            type="number"
            min={0}
            step={0.1}
            value={fadeOut}
            onChange={(e) => setFadeOut(e.target.value)}
            onBlur={commitFades}
            onKeyDown={(e) => e.key === "Enter" && commitFades()}
          />
        </label>
      </div>
      <p className="inspector__hint">
        Fades take seconds. {isVideo ? "Picture fades through black or into the track below; " : ""}
        {hasSound ? "sound fades with it." : ""}
      </p>
    </div>
  );
}
