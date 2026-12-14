import { IDENTITY_TRANSFORM, type ClipView, type ProjectView, type Transform } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";

/**
 * Show several clips at once (8.x layouts): side by side, stacked, or in a
 * grid. Each clip fills its cell (scaled up and cropped, never squashed),
 * all start together, and the whole layout is one undo step.
 */
export type LayoutKind = "side" | "stack" | "grid";

export const LAYOUTS: readonly { kind: LayoutKind; label: string }[] = [
  { kind: "side", label: "Side by side" },
  { kind: "stack", label: "Stacked" },
  { kind: "grid", label: "Grid" },
];

export const LAYOUT_MAX = 9;

/** Columns and rows for `n` clips. */
export function layoutGrid(kind: LayoutKind, n: number): { cols: number; rows: number } {
  if (kind === "side") return { cols: n, rows: 1 };
  if (kind === "stack") return { cols: 1, rows: n };
  const cols = Math.ceil(Math.sqrt(n));
  return { cols, rows: Math.ceil(n / cols) };
}

/**
 * The transform that fills cell (col, row) of a cols x rows grid with a
 * picture of `mediaAspect` in a frame of `frameAspect` (both width over
 * height). The picture is first fitted to the frame, as every clip is,
 * then scaled to cover the cell and cropped evenly to it.
 */
export function cellTransform(col: number, row: number, cols: number, rows: number, frameAspect: number, mediaAspect: number): Transform {
  const cw = 1 / cols;
  const ch = 1 / rows;
  // The fitted picture's share of the frame's width and height.
  const fw = Math.min(1, mediaAspect / frameAspect);
  const fh = Math.min(1, frameAspect / mediaAspect);
  const s = Math.max(cw / fw, ch / fh);
  const cropX = Math.max(0, (1 - cw / (s * fw)) / 2);
  const cropY = Math.max(0, (1 - ch / (s * fh)) / 2);
  const cx = (col + 0.5) * cw; // col may be fractional: a short last row is centred
  const cy = (row + 0.5) * ch;
  return {
    ...IDENTITY_TRANSFORM,
    scale: Math.min(8000, Math.max(10, Math.round(s * 1000))),
    x: Math.round((cx - 0.5) * 1000),
    y: Math.round((0.5 - cy) * 1000),
    cropLeft: Math.floor(cropX * 1000),
    cropRight: Math.floor(cropX * 1000),
    cropTop: Math.floor(cropY * 1000),
    cropBottom: Math.floor(cropY * 1000),
  };
}

/** Where clip `i` of `n` sits: a short last row is centred, so 3 clips in a grid make two above and one in the middle below. */
export function cellOf(i: number, n: number, cols: number): { col: number; row: number } {
  const row = Math.floor(i / cols);
  const inRow = Math.min(cols, n - row * cols);
  return { col: (i % cols) + (cols - inRow) / 2, row };
}

/** The selected clips a layout can use (on video tracks, with a picture), earliest and highest first; null when not 2..LAYOUT_MAX. */
export function layoutClips(view: ProjectView, selected: readonly string[]): ClipView[] | null {
  const sel = new Set(selected);
  const found: { clip: ClipView; track: number }[] = [];
  view.tracks.forEach((t, i) => {
    if (t.kind !== "video" || t.locked) return;
    for (const c of t.clips) {
      if (!sel.has(c.id)) continue;
      const m = c.media ? view.media.find((x) => x.id === c.media) : null;
      if (c.media && !m?.hasVideo) continue;
      found.push({ clip: c, track: i });
    }
  });
  if (found.length !== sel.size || found.length < 2 || found.length > LAYOUT_MAX) return null;
  found.sort((a, b) => a.clip.start - b.clip.start || a.track - b.track);
  return found.map((f) => f.clip);
}

/** Lay out the selected clips; `aspectOf` gives each clip's picture shape (width over height). */
export async function arrangeSelected(kind: LayoutKind, aspectOf?: (clip: ClipView, view: ProjectView) => Promise<number>): Promise<boolean> {
  const session = useProject.getState().session;
  if (!session) return false;
  const view = session.view();
  const clips = layoutClips(view, useSelection.getState().clips);
  if (!clips) {
    useProject.setState({ notice: `Select 2 to ${LAYOUT_MAX} clips with a picture to lay them out` });
    return false;
  }
  const frame = view.width / view.height;
  const shape =
    aspectOf ??
    (async (c: ClipView, v: ProjectView) => {
      const m = v.media.find((x) => x.id === c.media);
      if (!m) return frame;
      const { mediaAspect } = await import("./reframe");
      return mediaAspect(m).catch(() => frame);
    });
  const aspects = await Promise.all(clips.map((c) => shape(c, view)));
  const { cols, rows } = layoutGrid(kind, clips.length);
  const list = clips.map((c, i) => {
    const { col, row } = cellOf(i, clips.length, cols);
    return [c.id, cellTransform(col, row, cols, rows, frame, aspects[i]!)] as const;
  });
  const label = LAYOUTS.find((l) => l.kind === kind)!.label;
  try {
    session.arrangeClips(list, clips[0]!.start, label);
    useProject.setState({ notice: `${label}: ${clips.length} clips, each on its own track` });
    return true;
  } catch (e) {
    useProject.setState({ notice: `Could not lay out the clips: ${e instanceof Error ? e.message : String(e)}` });
    return false;
  }
}
