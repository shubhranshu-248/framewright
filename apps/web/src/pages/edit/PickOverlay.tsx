import { useEffect, useState, type RefObject } from "react";
import { pickAt, stopPicking } from "../../state/pick-object";
import "../../styles/pick-object.css";

/**
 * Over the Program viewer while an object is being picked: the next click on
 * the picture says what to keep. Esc or the button gives up.
 */
export function PickOverlay({ canvas }: { canvas: RefObject<HTMLCanvasElement | null> }) {
  const [note, setNote] = useState("Click the thing to keep. Esc cancels.");
  const [box, setBox] = useState<{ left: number; top: number; width: number; height: number } | null>(null);
  useEffect(() => {
    const el = canvas.current;
    if (!el) return;
    const measure = () => setBox({ left: el.offsetLeft, top: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight });
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    measure();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.stopPropagation();
        stopPicking();
      }
    };
    window.addEventListener("keydown", onKey, true);
    return () => {
      ro.disconnect();
      window.removeEventListener("keydown", onKey, true);
    };
  }, [canvas]);
  if (!box) return null;
  return (
    <div
      className="pick-object"
      style={box}
      role="button"
      tabIndex={0}
      aria-label="Click the object to keep"
      onClick={(e) => {
        const r = e.currentTarget.getBoundingClientRect();
        void pickAt((e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height).then((n) => n && setNote(n));
      }}
    >
      <span className="pick-object__note">
        {note}{" "}
        <button
          type="button"
          className="btn btn--small"
          onClick={(e) => {
            e.stopPropagation();
            stopPicking();
          }}
        >
          Cancel
        </button>
      </span>
    </div>
  );
}
