import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { useProject, useProjectView } from "../state/project";
import { STILL_CHOICES, setStillSeconds, stillSeconds } from "../state/stills";

export const FRAME_SIZES: { label: string; width: number; height: number }[] = [
  { label: "HD 1080p (16:9)", width: 1920, height: 1080 },
  { label: "4K UHD (16:9)", width: 3840, height: 2160 },
  { label: "QHD 1440p (16:9)", width: 2560, height: 1440 },
  { label: "HD 720p (16:9)", width: 1280, height: 720 },
  { label: "Vertical (9:16) for Shorts and Reels", width: 1080, height: 1920 },
  { label: "Square (1:1)", width: 1080, height: 1080 },
  { label: "Portrait (4:5)", width: 1080, height: 1350 },
];

export const FRAME_RATES: { label: string; num: number; den: number }[] = [
  { label: "23.976", num: 24000, den: 1001 },
  { label: "24", num: 24, den: 1 },
  { label: "25", num: 25, den: 1 },
  { label: "29.97", num: 30000, den: 1001 },
  { label: "30", num: 30, den: 1 },
  { label: "50", num: 50, den: 1 },
  { label: "59.94", num: 60000, den: 1001 },
  { label: "60", num: 60, den: 1 },
];

export const useProjectSettings = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

/** A frame size the engine takes: even, 16 to 8192. */
export function validSize(v: number): boolean {
  return Number.isInteger(v) && v >= 16 && v <= 8192 && v % 2 === 0;
}

/** Name, frame size and frame rate of the project. Saving is one undo step. */
export function ProjectSettingsDialog() {
  const open = useProjectSettings((s) => s.open);
  const setOpen = useProjectSettings((s) => s.set);
  const view = useProjectView();
  const dialog = useRef<HTMLDialogElement>(null);
  const [name, setName] = useState("");
  const [w, setW] = useState(1920);
  const [h, setH] = useState(1080);
  const [rate, setRate] = useState("30/1");
  const [stillSecs, setStillSecsState] = useState(stillSeconds);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && view) {
      setName(view.name);
      setW(view.width);
      setH(view.height);
      setRate(`${view.fpsNum}/${view.fpsDen}`);
    }
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);

  const preset = FRAME_SIZES.findIndex((s) => s.width === w && s.height === h);
  const known = FRAME_RATES.some((r) => `${r.num}/${r.den}` === rate);
  const ok = name.trim().length > 0 && validSize(w) && validSize(h);

  const save = () => {
    const session = useProject.getState().session;
    if (!session || !ok) return;
    const [num, den] = rate.split("/").map(Number) as [number, number];
    try {
      session.setSettings({ name: name.trim(), width: w, height: h, fpsNum: num, fpsDen: den });
      setOpen(false);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };

  return (
    <dialog ref={dialog} className="help settings" aria-labelledby="settings-title" onClose={() => setOpen(false)}>
      <form
        method="dialog"
        onSubmit={(e) => {
          e.preventDefault();
          save();
        }}
      >
        <div className="help__head">
          <h2 id="settings-title">Project settings</h2>
          <button type="button" className="btn" onClick={() => setOpen(false)} aria-label="Close">
            ×
          </button>
        </div>
        <div className="settings__grid">
          <label className="inspector__row">
            <span>Name</span>
            <input value={name} maxLength={120} onChange={(e) => setName(e.target.value)} />
          </label>
          <label className="inspector__row">
            <span>Frame size</span>
            <select
              value={preset >= 0 ? String(preset) : "custom"}
              onChange={(e) => {
                const p = FRAME_SIZES[Number(e.target.value)];
                if (p) {
                  setW(p.width);
                  setH(p.height);
                }
              }}
            >
              {FRAME_SIZES.map((s, i) => (
                <option key={s.label} value={i}>
                  {s.label}, {s.width}×{s.height}
                </option>
              ))}
              <option value="custom">Custom</option>
            </select>
          </label>
          <div className="inspector__row settings__size">
            <span>Width × height</span>
            <input type="number" aria-label="Width" min={16} max={8192} step={2} value={w} onChange={(e) => setW(Number(e.target.value))} />
            <input type="number" aria-label="Height" min={16} max={8192} step={2} value={h} onChange={(e) => setH(Number(e.target.value))} />
          </div>
          <label className="inspector__row">
            <span>Frame rate</span>
            <select value={rate} onChange={(e) => setRate(e.target.value)}>
              {known ? null : <option value={rate}>{rate} fps</option>}
              {FRAME_RATES.map((r) => (
                <option key={r.label} value={`${r.num}/${r.den}`}>
                  {r.label} fps
                </option>
              ))}
            </select>
          </label>
          <label className="inspector__row">
            <span>New photos last</span>
            <select
              aria-label="New photos last"
              value={stillSecs}
              onChange={(e) => {
                const v = Number(e.target.value);
                setStillSecsState(v);
                setStillSeconds(v);
              }}
              title="How long a picture lasts when you import it (this browser; pictures already imported keep their length)"
            >
              {STILL_CHOICES.map((s) => (
                <option key={s} value={s}>
                  {s} seconds
                </option>
              ))}
            </select>
          </label>
        </div>
        {!validSize(w) || !validSize(h) ? <p className="inspector__hint">Width and height must be even numbers from 16 to 8192.</p> : null}
        <p className="inspector__hint">Clips keep their place on the timeline. Pictures are fitted inside the new frame; use Transform in the Inspector to reframe them.</p>
        <div className="grade__actions">
          <button type="submit" className="btn-accent" disabled={!ok}>
            Save
          </button>
          <button type="button" className="btn" onClick={() => setOpen(false)}>
            Cancel
          </button>
        </div>
      </form>
    </dialog>
  );
}
