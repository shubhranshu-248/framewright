/**
 * A drawing canvas that works on the page and in a worker. Export renders in
 * a worker, where there is no document; there an OffscreenCanvas stands in.
 * It has the same size fields and 2D context, and nothing that draws frames
 * uses the page-only parts (style, toDataURL), so callers keep one type.
 */
export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  if (typeof document !== "undefined") return Object.assign(document.createElement("canvas"), { width, height });
  return new OffscreenCanvas(width, height) as unknown as HTMLCanvasElement;
}
