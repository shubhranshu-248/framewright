import { useEffect } from "react";
import type { Player } from "../player/player";
import { SquareSplitHorizontal } from "lucide-react";
import { useBeforeAfter } from "../state/before-after";
import "../styles/gallery.css";

/** Header button on the Color page viewer: the picture as shot beside the finished look. */
export function BeforeAfterButton() {
  const on = useBeforeAfter((s) => s.at !== null);
  return (
    <button
      type="button"
      className="btn btn-ghost btn--small viewer__tool"
      aria-pressed={on}
      title="Compare the picture as shot (left) with the finished look (right); drag the line to move it"
      onClick={() => useBeforeAfter.getState().set(on ? null : 0.5)}
    >
      <SquareSplitHorizontal size={14} aria-hidden="true" />
      Before / after
    </button>
  );
}

/**
 * The line over the viewer: the player draws the picture as shot left of
 * it. Keeps the player in step and turns the comparison off when it goes.
 */
export function BeforeAfterOverlay({ box, player }: { box: { left: number; top: number; width: number; height: number }; player: Player | null }) {
  const at = useBeforeAfter((s) => s.at);
  useEffect(() => {
    player?.setCompare(at);
  }, [player, at]);
  useEffect(() => () => player?.setCompare(null), [player]);
  if (at === null) return null;
  const pct = `${(at * 100).toFixed(2)}%`;
  const set = useBeforeAfter.getState().set;
  return (
    <div className="wipe" style={{ left: box.left, top: box.top, width: box.width, height: box.height }}>
      <div
        className="wipe__line"
        role="slider"
        aria-label="Before and after position"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={Math.round(at * 100)}
        tabIndex={0}
        style={{ left: pct }}
        onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
        onPointerMove={(e) => {
          if (!e.currentTarget.hasPointerCapture(e.pointerId)) return;
          const r = e.currentTarget.parentElement!.getBoundingClientRect();
          set((e.clientX - r.left) / r.width);
        }}
        onKeyDown={(e) => {
          const step = e.shiftKey ? 0.1 : 0.02;
          if (e.key === "ArrowLeft") set(at - step);
          if (e.key === "ArrowRight") set(at + step);
          if (e.key === "Escape") set(null);
        }}
      >
        <span className="wipe__label wipe__label--left">Before</span>
        <span className="wipe__label wipe__label--right">After</span>
      </div>
    </div>
  );
}
