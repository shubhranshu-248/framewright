import { useEffect, useRef } from "react";
import "../styles/meter.css";
import type { Player } from "./player";
import { holdPeak, levelColour, meterFraction } from "./levels";
import { usePlayback } from "./playback-store";

const W = 72;
const H = 14;

/**
 * A small stereo peak meter for the program output beside the transport,
 * so levels can be watched while editing (the Audio page has the full
 * mixer). It runs only while the page shows and the timeline plays; a red
 * end means the sound is near clipping.
 */
export function MasterMeter({ player, active }: { player: React.RefObject<Player | null>; active: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const playing = usePlayback((s) => s.playing);
  useEffect(() => {
    const el = canvas.current;
    const ctx = el?.getContext("2d");
    if (!el || !ctx) return;
    const dpr = Math.max(1, Math.round(window.devicePixelRatio || 1));
    el.width = W * dpr;
    el.height = H * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const holds: ({ db: number; at: number } | undefined)[] = [undefined, undefined];
    const draw = (peaks: readonly [number, number]) => {
      ctx.clearRect(0, 0, W, H);
      const rowH = (H - 3) / 2;
      const now = performance.now();
      peaks.forEach((db, i) => {
        const y = 1 + i * (rowH + 1);
        ctx.fillStyle = "rgba(255,255,255,0.08)";
        ctx.fillRect(0, y, W, rowH);
        const f = meterFraction(db);
        if (f > 0) {
          ctx.fillStyle = levelColour(db);
          ctx.fillRect(0, y, W * f, rowH);
        }
        const h = (holds[i] = holdPeak(holds[i], db, now));
        const hf = meterFraction(h.db);
        if (hf > 0) {
          ctx.fillStyle = levelColour(h.db);
          ctx.fillRect(Math.min(W - 2, W * hf), y, 2, rowH);
        }
      });
    };
    const silent = [Number.NEGATIVE_INFINITY, Number.NEGATIVE_INFINITY] as const;
    if (!active || !playing) {
      draw(silent);
      return;
    }
    let raf = 0;
    const tick = () => {
      const m = player.current?.meters();
      draw(m?.master ?? silent);
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [active, playing, player]);
  return <canvas ref={canvas} className="master-meter" style={{ width: W, height: H }} role="img" aria-label="Output level, left and right" title="Output level (peak, dBFS): amber from -12, red from -3 near clipping" />;
}
