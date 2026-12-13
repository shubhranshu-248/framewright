import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { useProject } from "../state/project";
import { addSoundEffect, addSticker } from "../state/library/add";
import { SOUND_EFFECTS, type SoundEffect } from "../state/library/sfx";
import { STICKERS, STICKER_COLORS } from "../state/library/stickers";
import "../styles/library.css";

export const useLibrary = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

let previewCtx: AudioContext | null = null;
let previewing: AudioBufferSourceNode | null = null;

function preview(fx: SoundEffect) {
  previewCtx ??= new AudioContext();
  const ctx = previewCtx;
  void ctx.resume();
  previewing?.stop();
  const [l, r] = fx.render(ctx.sampleRate);
  const buf = ctx.createBuffer(2, l.length, ctx.sampleRate);
  buf.copyToChannel(l, 0);
  buf.copyToChannel(r, 1);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.connect(ctx.destination);
  src.start();
  previewing = src;
}

const svgUrl = (svg: string) => `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;

/** Sound effects and stickers the app makes itself, free to use anywhere. */
export function LibraryDialog() {
  const open = useLibrary((s) => s.open);
  const setOpen = useLibrary((s) => s.set);
  const dialog = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<"sfx" | "stickers">("sfx");
  const [color, setColor] = useState(STICKER_COLORS[0]!);
  const [place, setPlace] = useState(true);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);

  const run = (key: string, f: () => Promise<unknown>) => {
    setBusy(key);
    void f()
      .then(() => place && setOpen(false))
      .catch((e) => useProject.setState({ notice: e instanceof Error ? e.message : String(e) }))
      .finally(() => setBusy(null));
  };

  return (
    <dialog ref={dialog} className="help library" aria-labelledby="library-title" onClose={() => setOpen(false)}>
      <div className="help__head">
        <h2 id="library-title">Sounds &amp; stickers</h2>
        <button type="button" className="btn" onClick={() => setOpen(false)} aria-label="Close">
          ×
        </button>
      </div>
      <p className="muted library__note">Made by Framewright itself, free to use in anything you publish.</p>
      <div className="library__bar">
        <div role="tablist" aria-label="Sounds and stickers" className="library__tabs">
          <button type="button" role="tab" aria-selected={tab === "sfx"} className="btn" onClick={() => setTab("sfx")}>
            Sound effects
          </button>
          <button type="button" role="tab" aria-selected={tab === "stickers"} className="btn" onClick={() => setTab("stickers")}>
            Stickers
          </button>
        </div>
        <label className="library__place">
          <input type="checkbox" checked={place} onChange={(e) => setPlace(e.target.checked)} />
          Place at the playhead
        </label>
      </div>
      {tab === "sfx" ? (
        <ul className="library__sfx" aria-label="Sound effects">
          {SOUND_EFFECTS.map((fx) => (
            <li key={fx.id}>
              <button type="button" className="btn library__play" aria-label={`Play ${fx.name}`} onClick={() => preview(fx)}>
                ▶
              </button>
              <span className="library__name">
                {fx.name}
                <span className="muted">{fx.hint}</span>
              </span>
              <span className="timecode muted">{fx.secs.toFixed(1)} s</span>
              <button type="button" className="btn" disabled={busy !== null} onClick={() => run(fx.id, () => addSoundEffect(fx, place))}>
                {busy === fx.id ? "Adding…" : `Add ${fx.name}`}
              </button>
            </li>
          ))}
        </ul>
      ) : (
        <>
          <div className="library__colors" role="radiogroup" aria-label="Sticker colour">
            {STICKER_COLORS.map((c) => (
              <button
                key={c.id}
                type="button"
                role="radio"
                aria-checked={c.id === color.id}
                aria-label={c.name}
                title={c.name}
                className="library__swatch"
                style={{ background: c.hex }}
                onClick={() => setColor(c)}
              />
            ))}
          </div>
          <ul className="library__stickers" aria-label="Stickers">
            {STICKERS.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="library__sticker"
                  disabled={busy !== null}
                  title={place ? `Add the ${s.name.toLowerCase()} at the playhead` : `Add the ${s.name.toLowerCase()} to the media`}
                  onClick={() => run(s.id, () => addSticker(s, color, place))}
                >
                  <img src={svgUrl(s.svg(color.hex))} alt="" width={72} height={72} />
                  <span>{busy === s.id ? "Adding…" : s.name}</span>
                </button>
              </li>
            ))}
          </ul>
        </>
      )}
    </dialog>
  );
}
