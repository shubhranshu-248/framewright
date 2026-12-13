import { useEffect, useRef } from "react";
import "../../styles/splitters.css";

/** The Edit page's three adjustable sizes, as percentages of the page. */
export interface EditSizes {
  top: number;
  left: number;
  right: number;
}

export const EDIT_DEFAULTS: EditSizes = { top: 55, left: 20, right: 22 };
const LIMITS: Record<keyof EditSizes, [number, number]> = { top: [25, 80], left: [12, 40], right: [14, 40] };
const KEY = "fw.editSizes";

/** A size kept within its limits (bad or missing values fall back to the default). */
export function clampSize(which: keyof EditSizes, v: unknown): number {
  const [lo, hi] = LIMITS[which];
  return typeof v === "number" && Number.isFinite(v) ? Math.min(hi, Math.max(lo, Math.round(v * 10) / 10)) : EDIT_DEFAULTS[which];
}

export function loadSizes(raw: string | null): EditSizes {
  let v: Partial<EditSizes> = {};
  try {
    v = (JSON.parse(raw ?? "{}") as Partial<EditSizes> | null) ?? {};
  } catch {
    v = {};
  }
  return { top: clampSize("top", v.top), left: clampSize("left", v.left), right: clampSize("right", v.right) };
}

function apply(page: HTMLElement, s: EditSizes): void {
  page.style.setProperty("--edit-top", `${s.top}%`);
  page.style.setProperty("--edit-left", `${s.left}%`);
  page.style.setProperty("--edit-right", `${s.right}%`);
}

/**
 * Drag handles between the Edit page's panels: viewers against timeline,
 * and the side columns' widths. Sizes are remembered; double-click a handle
 * to put it back. Arrow keys move a focused handle.
 */
export function EditSplitters() {
  const box = useRef<HTMLDivElement>(null);
  const sizes = useRef<EditSizes>(loadSizes(localStorage.getItem(KEY)));
  useEffect(() => {
    const page = box.current?.closest<HTMLElement>(".page--edit");
    if (page) apply(page, sizes.current);
  }, []);
  const set = (which: keyof EditSizes, v: number) => {
    const page = box.current?.closest<HTMLElement>(".page--edit");
    if (!page) return;
    sizes.current = { ...sizes.current, [which]: clampSize(which, v) };
    apply(page, sizes.current);
    localStorage.setItem(KEY, JSON.stringify(sizes.current));
    for (const el of box.current!.querySelectorAll<HTMLElement>("[data-size]")) el.setAttribute("aria-valuenow", String(sizes.current[el.dataset.size as keyof EditSizes]));
    // Canvases (timeline, viewers, scopes) redraw on resize.
    window.dispatchEvent(new Event("resize"));
  };
  const drag = (which: keyof EditSizes) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    const page = box.current?.closest<HTMLElement>(".page--edit");
    if (!page) return;
    e.preventDefault();
    const handle = e.currentTarget;
    handle.setPointerCapture(e.pointerId);
    const r = page.getBoundingClientRect();
    const move = (m: PointerEvent) => {
      if (which === "top") set("top", ((m.clientY - r.top) / r.height) * 100);
      else if (which === "left") set("left", ((m.clientX - r.left) / r.width) * 100);
      else set("right", ((r.right - m.clientX) / r.width) * 100);
    };
    const up = () => {
      handle.removeEventListener("pointermove", move);
      handle.removeEventListener("pointerup", up);
      handle.removeEventListener("pointercancel", up);
    };
    handle.addEventListener("pointermove", move);
    handle.addEventListener("pointerup", up);
    handle.addEventListener("pointercancel", up);
  };
  const keys = (which: keyof EditSizes) => (e: React.KeyboardEvent) => {
    const step = e.shiftKey ? 10 : 2;
    const grow: Record<string, number> = which === "top" ? { ArrowDown: 1, ArrowUp: -1 } : which === "left" ? { ArrowRight: 1, ArrowLeft: -1 } : { ArrowLeft: 1, ArrowRight: -1 };
    const d = grow[e.key];
    if (d === undefined) return;
    e.preventDefault();
    set(which, sizes.current[which] + d * step);
  };
  const handle = (which: keyof EditSizes, label: string, orientation: "horizontal" | "vertical") => (
    <div
      className={`split split--${which}`}
      role="separator"
      tabIndex={0}
      aria-label={label}
      aria-orientation={orientation}
      aria-valuemin={LIMITS[which][0]}
      aria-valuemax={LIMITS[which][1]}
      aria-valuenow={sizes.current[which]}
      data-size={which}
      title={`${label}: drag to resize, double-click to reset`}
      onPointerDown={drag(which)}
      onDoubleClick={() => set(which, EDIT_DEFAULTS[which])}
      onKeyDown={keys(which)}
    />
  );
  return (
    <div ref={box} className="splitters">
      {handle("top", "Viewers and timeline", "horizontal")}
      {handle("left", "Media panel width", "vertical")}
      {handle("right", "Inspector width", "vertical")}
    </div>
  );
}
