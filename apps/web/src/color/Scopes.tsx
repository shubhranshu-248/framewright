import { useEffect, useRef, useState } from "react";
import { Panel } from "../pages/Panel";
import type { Player } from "../player/player";
import { computeScope, drawHistogram, drawScope, histogram, type ScopeKind } from "./scope-math";

/** Size of the frame copy the scopes read: enough detail, cheap to count. */
const SAMPLE_W = 256;
const SAMPLE_H = 144;
/** At most this often while playing. */
const MIN_INTERVAL_MS = 100;

const KINDS: { kind: ScopeKind; label: string }[] = [
  { kind: "waveform", label: "Waveform" },
  { kind: "parade", label: "Parade" },
  { kind: "vectorscope", label: "Vectorscope" },
  { kind: "histogram", label: "Histogram" },
];

/**
 * Waveform, RGB parade, vectorscope or histogram of the program frame. Updates on every
 * drawn frame (throttled while playing), from a small copy taken right after
 * the viewer draws.
 */
export function Scopes({ player }: { player: Player | null }) {
  const [kind, setKind] = useState<ScopeKind>("waveform");
  const out = useRef<HTMLCanvasElement>(null);
  const kindRef = useRef(kind);
  kindRef.current = kind;
  const last = useRef<{ px: Uint8ClampedArray } | null>(null);

  const paint = () => {
    const c = out.current;
    const frame = last.current;
    if (!c || !frame) return;
    const r = c.getBoundingClientRect();
    const dpr = window.devicePixelRatio || 1;
    const w = Math.max(1, Math.round(r.width * dpr));
    const h = Math.max(1, Math.round(r.height * dpr));
    if (c.width !== w || c.height !== h) {
      c.width = w;
      c.height = h;
    }
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const k = kindRef.current;
    if (k === "histogram") drawHistogram(ctx, histogram(frame.px, SAMPLE_W, SAMPLE_H));
    else drawScope(ctx, k, computeScope(k, frame.px, SAMPLE_W, SAMPLE_H));
  };

  useEffect(() => {
    if (!player || typeof OffscreenCanvas === "undefined") return;
    const sample = new OffscreenCanvas(SAMPLE_W, SAMPLE_H);
    const sctx = sample.getContext("2d", { willReadFrequently: true });
    if (!sctx) return;
    let lastAt = 0;
    let pending = 0;
    const off = player.onFrame((canvas) => {
      const now = performance.now();
      if (now - lastAt < MIN_INTERVAL_MS) return;
      lastAt = now;
      try {
        sctx.drawImage(canvas, 0, 0, SAMPLE_W, SAMPLE_H);
        last.current = { px: sctx.getImageData(0, 0, SAMPLE_W, SAMPLE_H).data };
      } catch {
        return;
      }
      // Count and draw outside the render path.
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(paint);
    });
    return () => {
      off();
      cancelAnimationFrame(pending);
    };
  }, [player]);

  useEffect(paint, [kind]);

  return (
    <Panel
      className="area-scopes"
      title="Scopes"
      extra={
        <span className="seg" role="group" aria-label="Scope">
          {KINDS.map((k) => (
            <button key={k.kind} type="button" className="seg__btn" aria-pressed={kind === k.kind} onClick={() => setKind(k.kind)}>
              {k.label}
            </button>
          ))}
        </span>
      }
    >
      <canvas ref={out} className="scope" aria-label={`${KINDS.find((k) => k.kind === kind)!.label} of the program frame`} />
    </Panel>
  );
}
