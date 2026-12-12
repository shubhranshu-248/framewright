import { IDENTITY_TRANSFORM, type ClipView, type ProjectView, type Transform, type TransformKey } from "@framewright/engine-wasm";
import { fillFit } from "../state/reframe";
import { shapeOf, type Shape } from "./presets";

/**
 * Versions from one edit (8.9): the same timeline rendered as a 9:16, 1:1 or
 * 16:9 video without changing the project. Each picture that was placed as
 * it comes (no move, size or keyframes of its own) is enlarged to fill the
 * new frame, either centred or following the action (smart reframe); titles
 * keep their place in the frame; pictures placed by hand keep their place.
 */

export const VERSION_SHAPES: readonly { shape: Shape; label: string; suffix: string }[] = [
  { shape: "vertical", label: "Vertical 9:16", suffix: "vertical" },
  { shape: "square", label: "Square 1:1", suffix: "square" },
  { shape: "landscape", label: "Wide 16:9", suffix: "wide" },
];

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** The frame for a version: the short side of `size`, shaped. */
export function versionSize(size: { width: number; height: number }, shape: Shape): { width: number; height: number } {
  const short = Math.min(size.width, size.height);
  if (shape === "square") return { width: even(short), height: even(short) };
  const long = even((short * 16) / 9);
  return shape === "vertical" ? { width: even(short), height: long } : { width: long, height: even(short) };
}

/** The other shapes a project can be versioned to. */
export function otherShapes(view: { width: number; height: number }): typeof VERSION_SHAPES {
  const own = shapeOf(view);
  return VERSION_SHAPES.filter((v) => v.shape !== own);
}

const isIdentity = (t: Transform | undefined): boolean => !t || (Object.keys(IDENTITY_TRANSFORM) as (keyof Transform)[]).every((k) => t[k] === IDENTITY_TRANSFORM[k]);

/** A clip the version fills the frame with: a picture placed as it comes. */
export function fillable(view: ProjectView, c: ClipView): boolean {
  if (c.title || c.adjustment || c.transformKeys?.length || !isIdentity(c.transform)) return false;
  return !!view.media.find((m) => m.id === c.media)?.hasVideo;
}

/**
 * The view as a `size` frame. `aspects` gives each media's picture shape
 * (width / height); `keys` gives follow-the-action keyframes by clip id
 * (clips without them are centred).
 */
export function reshapeView(view: ProjectView, size: { width: number; height: number }, aspects: ReadonlyMap<string, number>, keys: ReadonlyMap<string, TransformKey[]> = new Map()): ProjectView {
  const frame = size.width / size.height;
  return {
    ...view,
    width: size.width,
    height: size.height,
    tracks: view.tracks.map((t) =>
      t.kind !== "video"
        ? t
        : {
            ...t,
            clips: t.clips.map((c) => {
              if (!fillable(view, c)) return c;
              const follow = keys.get(c.id);
              if (follow?.length) return { ...c, transformKeys: follow };
              const aspect = aspects.get(c.media);
              const fit = aspect ? fillFit(aspect, frame) : null;
              return fit ? { ...c, transform: { ...IDENTITY_TRANSFORM, scale: fit.scale } } : c;
            }),
          },
    ),
  };
}

/** "Trip" + "vertical" -> "Trip (vertical)". */
export function versionName(fileName: string, suffix: string): string {
  return `${fileName} (${suffix})`;
}
