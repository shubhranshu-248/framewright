import { useEffect, useRef, useState } from "react";
import { Sun } from "lucide-react";
import type { Player } from "../player/player";
import { exposureMap, exposureSummary, paintExposure, useExposure } from "../state/exposure";
import "../styles/exposure.css";

/** The long side of the frame copy the warnings are worked out on. */
const SAMPLE_LONG = 320;
/** At most this often while playing. */
const MIN_INTERVAL_MS = 120;

/** Header button on the Color page viewer. */
export function ExposureButton() {
  const on = useExposure((s) => s.on);
  return (
    <button
      type="button"
      className="btn btn-ghost btn--small viewer__tool"
      aria-pressed={on}
      title="Exposure warnings: red stripes where the picture is blown out, blue where it is crushed to black"
      onClick={() => useExposure.getState().toggle()}
    >
      <Sun size={14} aria-hidden="true" />
      Zebras
    </button>
  );
}

/** The stripes over the program picture, worked out from each drawn frame (throttled while playing). */
export function ExposureOverlay({ box, player }: { box: { left: number; top: number; width: number; height: number }; player: Player | null }) {
  const out = useRef<HTMLCanvasElement>(null);
  const [summary, setSummary] = useState("");
  useEffect(() => {
    if (!player) return;
    const w = box.width >= box.height ? SAMPLE_LONG : Math.max(1, Math.round((SAMPLE_LONG * box.width) / box.height));
    const h = box.width >= box.height ? Math.max(1, Math.round((SAMPLE_LONG * box.height) / box.width)) : SAMPLE_LONG;
    const sample = document.createElement("canvas");
    sample.width = w;
    sample.height = h;
    const sctx = sample.getContext("2d", { willReadFrequently: true });
    if (!sctx) return;
    let lastAt = 0;
    let phase = 0;
    let pending = 0;
    let frame: HTMLCanvasElement | null = null;
    const draw = () => {
      const c = out.current;
      if (!c || !frame) return;
      try {
        sctx.drawImage(frame, 0, 0, w, h);
      } catch {
        return;
      }
      const map = exposureMap(sctx.getImageData(0, 0, w, h).data, w, h);
      if (c.width !== w || c.height !== h) {
        c.width = w;
        c.height = h;
      }
      c.getContext("2d")?.putImageData(new ImageData(paintExposure(map, w, h, phase) as Uint8ClampedArray<ArrayBuffer>, w, h), 0, 0);
      phase = (phase + 1) % 6;
      setSummary(exposureSummary(map));
    };
    const off = player.onFrame((canvas) => {
      const now = performance.now();
      if (now - lastAt < MIN_INTERVAL_MS) return;
      lastAt = now;
      frame = canvas;
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(draw);
    });
    player.refresh();
    return () => {
      off();
      cancelAnimationFrame(pending);
    };
  }, [player, box.width, box.height]);
  return (
    <div className="exposure" style={{ left: box.left, top: box.top, width: box.width, height: box.height }} aria-hidden="true">
      <canvas ref={out} className="exposure__stripes" />
      {summary ? <span className="exposure__summary">{summary}</span> : null}
    </div>
  );
}
