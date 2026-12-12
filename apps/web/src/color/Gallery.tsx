import { useState } from "react";
import type { ClipView } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../state/project";
import { exportSource } from "../state/media-files";
import { usePlayback } from "../player/playback-store";
import { STILL_WIDTH, lookForProject, lookOf, nextName, useGallery, type Still } from "../state/gallery";
import "../styles/gallery.css";

/** The graded frame at `t`, as a JPEG data URL at most STILL_WIDTH wide. */
async function grabImage(t: number): Promise<string> {
  const view = useProject.getState().session!.view();
  const { exportStill } = await import("../export/render");
  const bitmap = await createImageBitmap(await exportStill(view, exportSource, t));
  const scale = Math.min(1, STILL_WIDTH / bitmap.width);
  const c = document.createElement("canvas");
  c.width = Math.round(bitmap.width * scale);
  c.height = Math.round(bitmap.height * scale);
  c.getContext("2d")!.drawImage(bitmap, 0, 0, c.width, c.height);
  bitmap.close();
  return c.toDataURL("image/jpeg", 0.85);
}

function notice(text: string) {
  useProject.setState({ notice: text });
}

/**
 * Grab the current frame and its look; apply a still to the clip under the
 * playhead or to every clip; wipe a still against the live picture.
 */
export function Gallery({ clip, all }: { clip: ClipView | null; all: ClipView[] }) {
  const stills = useGallery((s) => s.stills);
  const wipe = useGallery((s) => s.wipe);
  const view = useProjectView();
  const [busy, setBusy] = useState(false);
  const lutIds = (view?.luts ?? []).map((l) => l.id);

  const grab = async () => {
    if (!clip) return;
    setBusy(true);
    try {
      const image = await grabImage(usePlayback.getState().t);
      const still: Still = { id: crypto.randomUUID(), name: nextName(useGallery.getState().stills), image, look: lookOf(clip), at: Date.now() };
      useGallery.getState().add(still);
      notice(`Grabbed ${still.name}`);
    } catch (e) {
      notice(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };

  const apply = (still: Still, targets: ClipView[]) => {
    if (targets.length === 0) return;
    const { look, lostLut } = lookForProject(still.look, lutIds);
    try {
      useProject.getState().session?.applyLookTo(
        targets.map((c) => c.id),
        look,
        `Apply ${still.name}`,
      );
      const where = targets.length === 1 ? "this clip" : `${targets.length} clips`;
      notice(`Applied ${still.name} to ${where}${lostLut ? " (its LUT is not in this project, so it was left out)" : ""}`);
    } catch (e) {
      notice(e instanceof Error ? e.message : String(e));
    }
  };

  return (
    <div className="gallery">
      <button type="button" className="btn gallery__grab" disabled={!clip || busy} onClick={() => void grab()} title="Save this frame and its grade">
        {busy ? "Grabbing…" : "Grab still"}
      </button>
      {stills.length === 0 ? (
        <p className="pool__empty">Grab a still to keep a frame and its grade. Apply it to other clips to match them, or wipe it against the picture to compare.</p>
      ) : (
        <ol className="gallery__list" aria-label="Stills">
          {stills.map((s) => {
            const wiping = wipe?.id === s.id;
            return (
              <li key={s.id} className="gallery__item" aria-current={wiping || undefined}>
                <img src={s.image} alt="" className="gallery__img" />
                <input
                  className="gallery__name"
                  defaultValue={s.name}
                  aria-label="Still name"
                  onBlur={(e) => useGallery.getState().rename(s.id, e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter") e.currentTarget.blur();
                  }}
                />
                <span className="gallery__actions">
                  <button type="button" className="btn btn--small" disabled={!clip} onClick={() => clip && apply(s, [clip])} title="Put this grade on the clip under the playhead">
                    Apply
                  </button>
                  <button type="button" className="btn btn--small" disabled={all.length === 0} onClick={() => apply(s, all)} title="Put this grade on every clip on the timeline">
                    All
                  </button>
                  <button
                    type="button"
                    className="btn btn--small"
                    aria-pressed={wiping}
                    onClick={() => useGallery.getState().setWipe(wiping ? null : { id: s.id, at: 0.5 })}
                    title="Show this still beside the live picture; drag the line in the viewer"
                  >
                    Wipe
                  </button>
                  <button type="button" className="btn btn--small" aria-label={`Delete ${s.name}`} onClick={() => useGallery.getState().remove(s.id)}>
                    ×
                  </button>
                </span>
              </li>
            );
          })}
        </ol>
      )}
    </div>
  );
}

/**
 * The wiped still over the viewer's picture: the still on the left of the
 * line, the live picture on the right. Drag the line to move it.
 */
export function WipeOverlay({ box }: { box: { left: number; top: number; width: number; height: number } }) {
  const wipe = useGallery((s) => s.wipe);
  const still = useGallery((s) => s.stills.find((x) => x.id === s.wipe?.id));
  if (!wipe || !still) return null;
  const pct = `${(wipe.at * 100).toFixed(2)}%`;
  const drag = (e: React.PointerEvent<HTMLDivElement>) => {
    const el = e.currentTarget.parentElement!;
    const r = el.getBoundingClientRect();
    useGallery.getState().setWipe({ id: wipe.id, at: (e.clientX - r.left) / r.width });
  };
  return (
    <div className="wipe" style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>
      <img src={still.image} alt={`${still.name} for comparison`} className="wipe__img" style={{ clipPath: `inset(0 calc(100% - ${pct}) 0 0)` }} />
      <div
        className="wipe__line"
        role="slider"
        aria-label="Wipe position"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(wipe.at * 100)}
        tabIndex={0}
        style={{ left: pct }}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (e.currentTarget.hasPointerCapture(e.pointerId)) drag(e);
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.1 : 0.02;
          if (e.key === "ArrowLeft") useGallery.getState().setWipe({ id: wipe.id, at: wipe.at - step });
          if (e.key === "ArrowRight") useGallery.getState().setWipe({ id: wipe.id, at: wipe.at + step });
          if (e.key === "Escape") useGallery.getState().setWipe(null);
        }}
      >
        <span className="wipe__label wipe__label--left">{still.name}</span>
        <span className="wipe__label wipe__label--right">Live</span>
      </div>
    </div>
  );
}
