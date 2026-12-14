import type { WrappedCanvas } from "mediabunny";
import { makeCanvas } from "./canvas";

/**
 * Recently shown still frames (scrubbing, stepping, paused edits), copied out
 * of the decoder's rotating pool. Going back over frames just seen, or
 * redrawing the same frame after an edit, then needs no decode at all. Each
 * decoder output (`owner`) has its own entries, so a resize or a switch to
 * the proxy starts fresh. Least recently used goes first.
 */
export class StillCache {
  private entries: { owner: object; timestamp: number; duration: number; frame: WrappedCanvas }[] = [];

  constructor(private readonly max = 16) {}

  /** The cached frame of `owner` showing at `t` seconds, if any. */
  get(owner: object, t: number): WrappedCanvas | null {
    const i = this.entries.findIndex((e) => e.owner === owner && t >= e.timestamp - 1e-6 && t < e.timestamp + Math.max(e.duration, 1e-3) - 1e-6);
    if (i < 0) return null;
    const [e] = this.entries.splice(i, 1);
    this.entries.push(e!);
    return e!.frame;
  }

  /** Keep a copy of `frame` (which the decoder will reuse) for `owner`. */
  put(owner: object, frame: WrappedCanvas): WrappedCanvas {
    const { width, height } = frame.canvas;
    if (this.entries.length >= this.max) this.entries.shift();
    // Always a new canvas: the compositor skips uploading an image it is
    // already showing, so a reused one could keep an old picture on screen.
    const canvas = makeCanvas(width, height);
    const ctx = canvas.getContext("2d") as CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D | null;
    if (!ctx) return frame;
    ctx.clearRect(0, 0, width, height);
    ctx.drawImage(frame.canvas, 0, 0);
    const copy: WrappedCanvas = { canvas: canvas as HTMLCanvasElement, timestamp: frame.timestamp, duration: frame.duration };
    this.entries.push({ owner, timestamp: frame.timestamp, duration: frame.duration, frame: copy });
    return copy;
  }

  clear(): void {
    this.entries = [];
  }
}
