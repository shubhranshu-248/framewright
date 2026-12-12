import { useEffect, useRef, useState } from "react";
import { useProject, useProjectView } from "../state/project";
import { exportSource } from "../state/media-files";
import { timecode, timelineEnd } from "../player/resolve";
import { usePlayback } from "../player/playback-store";
import {
  DEFAULT_THUMB,
  HEADLINE_COLOURS,
  THUMB_MAX_BYTES,
  THUMB_SIZES,
  candidateTimes,
  drawThumbnail,
  frameScore,
  type HeadlineColour,
  type HeadlinePlace,
  type ThumbOptions,
  type ThumbShape,
} from "../export/thumbnail";
import "../styles/thumbnail.css";

type Frame = { image: ImageBitmap; t: number };

async function grab(t: number): Promise<ImageBitmap> {
  const view = useProject.getState().session!.view();
  const { exportStill } = await import("../export/render");
  return createImageBitmap(await exportStill(view, exportSource, t));
}

function encode(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => canvas.toBlob((b) => (b ? resolve(b) : reject(new Error("could not encode the thumbnail"))), type, quality));
}

/** A PNG, or a JPEG when the PNG would be over YouTube's 2 MB limit. */
export async function thumbnailBlob(canvas: HTMLCanvasElement): Promise<{ blob: Blob; ext: "png" | "jpg" }> {
  const png = await encode(canvas, "image/png");
  if (png.size <= THUMB_MAX_BYTES) return { blob: png, ext: "png" };
  for (const q of [0.92, 0.85, 0.75]) {
    const jpg = await encode(canvas, "image/jpeg", q);
    if (jpg.size <= THUMB_MAX_BYTES) return { blob: jpg, ext: "jpg" };
  }
  return { blob: await encode(canvas, "image/jpeg", 0.6), ext: "jpg" };
}

/** Thumbnail maker on the Deliver page: pick a frame, add a headline, save. */
export function ThumbnailPanel({ name }: { name: string }) {
  const view = useProjectView();
  const [opts, setOpts] = useState<ThumbOptions>(DEFAULT_THUMB);
  const [frame, setFrame] = useState<Frame | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const end = view ? timelineEnd(view) : 0;
  const size = THUMB_SIZES[opts.shape];
  const set = (p: Partial<ThumbOptions>) => setOpts((o) => ({ ...o, ...p }));
  const tc = (t: number) => (view ? timecode(t, view.fpsNum, view.fpsDen) : "");

  useEffect(() => {
    const c = canvas.current;
    if (!c || !frame) return;
    c.width = size.width;
    c.height = size.height;
    const ctx = c.getContext("2d");
    if (ctx) drawThumbnail(ctx, frame.image, opts);
  }, [frame, opts, size.width, size.height]);

  const fail = (e: unknown) => useProject.setState({ notice: `Thumbnail: ${e instanceof Error ? e.message : String(e)}` });

  const grabPlayhead = async () => {
    const t = usePlayback.getState().t;
    setBusy("Grabbing the frame…");
    try {
      setFrame({ image: await grab(t), t });
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const findBest = async () => {
    const times = candidateTimes(end);
    let best: { t: number; score: number } | null = null;
    const probe = document.createElement("canvas");
    probe.width = 160;
    probe.height = 90;
    const pctx = probe.getContext("2d", { willReadFrequently: true })!;
    try {
      for (let i = 0; i < times.length; i++) {
        setBusy(`Looking at frame ${i + 1} of ${times.length}…`);
        const img = await grab(times[i]!);
        pctx.drawImage(img, 0, 0, probe.width, probe.height);
        img.close();
        const score = frameScore(pctx.getImageData(0, 0, probe.width, probe.height).data, probe.width, probe.height);
        if (!best || score > best.score) best = { t: times[i]!, score };
      }
      if (best) {
        setFrame({ image: await grab(best.t), t: best.t });
        useProject.setState({ notice: `Picked the frame at ${tc(best.t)}` });
      }
    } catch (e) {
      fail(e);
    } finally {
      setBusy(null);
    }
  };

  const save = async () => {
    if (!canvas.current || !frame) return;
    try {
      const { blob, ext } = await thumbnailBlob(canvas.current);
      const file = `${name} thumbnail.${ext}`;
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = file;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 30_000);
      useProject.setState({ notice: `Saved ${file} (${(blob.size / 1024).toFixed(0)} KB)` });
    } catch (e) {
      fail(e);
    }
  };

  return (
    <div className="thumb">
      <div className="grade__actions">
        <button type="button" className="btn" disabled={!view || end <= 0 || !!busy} onClick={() => void grabPlayhead()}>
          Use the playhead frame
        </button>
        <button type="button" className="btn" disabled={!view || end <= 0 || !!busy} onClick={() => void findBest()} title="Looks at eight frames across the edit and picks the sharpest, most colourful, well-exposed one">
          Find the best frame
        </button>
      </div>
      {busy ? <p className="inspector__hint">{busy}</p> : null}
      <label className="deliver__row">
        <span>Shape</span>
        <select aria-label="Thumbnail shape" value={opts.shape} onChange={(e) => set({ shape: e.target.value as ThumbShape })}>
          {(Object.keys(THUMB_SIZES) as ThumbShape[]).map((k) => (
            <option key={k} value={k}>
              {THUMB_SIZES[k].label}
            </option>
          ))}
        </select>
      </label>
      <label className="deliver__row">
        <span>Headline</span>
        <input type="text" value={opts.headline} maxLength={60} placeholder="Big words, short" onChange={(e) => set({ headline: e.target.value })} />
      </label>
      <div className="deliver__row">
        <span>Text</span>
        <div className="thumb__pair">
          <select aria-label="Headline place" value={opts.place} onChange={(e) => set({ place: e.target.value as HeadlinePlace })}>
            <option value="bottom">Bottom</option>
            <option value="top">Top</option>
            <option value="left">Left side</option>
          </select>
          <select aria-label="Headline colour" value={opts.colour} onChange={(e) => set({ colour: e.target.value as HeadlineColour })}>
            {(Object.keys(HEADLINE_COLOURS) as HeadlineColour[]).map((k) => (
              <option key={k} value={k}>
                {k[0]!.toUpperCase() + k.slice(1)}
              </option>
            ))}
          </select>
        </div>
      </div>
      <label className="deliver__row">
        <span>Pop</span>
        <input type="checkbox" checked={opts.pop} onChange={(e) => set({ pop: e.target.checked })} />
      </label>
      {frame ? (
        <>
          <canvas ref={canvas} className={`thumb__preview thumb__preview--${opts.shape}`} aria-label={`Thumbnail preview from ${tc(frame.t)}`} />
          <div className="grade__actions">
            <button type="button" className="btn btn-accent" onClick={() => void save()}>
              Save thumbnail
            </button>
          </div>
        </>
      ) : (
        <p className="inspector__hint">Pick a frame to start. The thumbnail is cropped from the middle of the picture to the shape you choose, and saved as a PNG (or a JPEG under 2 MB when the PNG would be too big for YouTube).</p>
      )}
    </div>
  );
}
