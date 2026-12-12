import { useEffect, useState } from "react";
import "../../styles/pan.css";

/** Pan as the mixer shows it: C in the middle, L or R with how far (0..100). */
export function panLabel(pan: number): string {
  const p = Math.round(pan);
  if (p === 0) return "C";
  return `${p < 0 ? "L" : "R"}${Math.abs(p)}`;
}

/**
 * A stereo position slider, -100 (left) to 100 (right). `onLive` follows the
 * drag (to hear it while playing); `onCommit` saves one undo step on release.
 * Double-click centres it.
 */
export function PanSlider({
  value,
  label,
  className,
  onLive,
  onCommit,
}: {
  value: number;
  label: string;
  className?: string;
  onLive?: (pan: number) => void;
  onCommit: (pan: number) => void;
}) {
  const [draft, setDraft] = useState(value);
  useEffect(() => setDraft(value), [value]);
  const commit = (v: number) => {
    if (Math.round(v) !== Math.round(value)) onCommit(Math.round(v));
  };
  return (
    <span className={`pan${className ? ` ${className}` : ""}`}>
      <input
        type="range"
        min={-100}
        max={100}
        step={1}
        value={draft}
        aria-label={label}
        aria-valuetext={panLabel(draft)}
        title="Left or right in the stereo picture. Double-click to centre."
        onChange={(e) => {
          const v = Number(e.target.value);
          // A little detent at the centre.
          const snapped = Math.abs(v) <= 3 ? 0 : v;
          setDraft(snapped);
          onLive?.(snapped / 100);
        }}
        onPointerUp={() => commit(draft)}
        onKeyUp={() => commit(draft)}
        onBlur={() => commit(draft)}
        onDoubleClick={() => {
          setDraft(0);
          onLive?.(0);
          commit(0);
        }}
      />
      <output className="timecode pan__value">{panLabel(draft)}</output>
    </span>
  );
}
