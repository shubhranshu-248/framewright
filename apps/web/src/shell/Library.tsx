import { useEffect, useMemo, useRef, useState } from "react";
import { create } from "zustand";
import { useProject } from "../state/project";
import { QR_SECONDS, addMusic, addQrCode, addSoundEffect, addSticker } from "../state/library/add";
import { QR_MAX_CHARS, qrCardSvg } from "../state/library/qr";
import { SOUND_EFFECTS, type SoundEffect } from "../state/library/sfx";
import { MUSIC_STYLES, renderMusic, type MusicStyle } from "../state/library/music";
import { timelineEnd } from "../player/resolve";
import { usePlayback } from "../player/playback-store";
import { STICKERS, STICKER_COLORS } from "../state/library/stickers";
import "../styles/library.css";

export const useLibrary = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

let previewCtx: AudioContext | null = null;
let previewing: AudioBufferSourceNode | null = null;

/** Seconds of music the ▶ button plays. */
const MUSIC_PREVIEW_SECS = 12;

function preview(fx: Pick<SoundEffect, "render">) {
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
  const [tab, setTab] = useState<"sfx" | "music" | "stickers" | "qr">("sfx");
  const [musicLen, setMusicLen] = useState<number | "fit">("fit");
  const [takes, setTakes] = useState<Record<string, number>>({});
  const fitSecs = () => {
    const view = useProject.getState().session?.view();
    const rest = view ? timelineEnd(view) - usePlayback.getState().t : 0;
    return rest > 4 ? rest : 60;
  };
  const musicSecs = () => (musicLen === "fit" ? fitSecs() : musicLen);
  const [qrText, setQrText] = useState("");
  const [qrLabel, setQrLabel] = useState("Scan me");
  const qrPreview = useMemo(() => {
    const t = qrText.trim();
    if (!t || t.length > QR_MAX_CHARS) return null;
    try {
      return svgUrl(qrCardSvg(t, qrLabel.trim()));
    } catch {
      return null;
    }
  }, [qrText, qrLabel]);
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
        <h2 id="library-title">Sounds, music &amp; stickers</h2>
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
          <button type="button" role="tab" aria-selected={tab === "music"} className="btn" onClick={() => setTab("music")}>
            Music
          </button>
          <button type="button" role="tab" aria-selected={tab === "stickers"} className="btn" onClick={() => setTab("stickers")}>
            Stickers
          </button>
          <button type="button" role="tab" aria-selected={tab === "qr"} className="btn" onClick={() => setTab("qr")}>
            QR code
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
      ) : tab === "music" ? (
        <>
          <label className="library__len">
            Length{" "}
            <select aria-label="Music length" value={musicLen} onChange={(e) => setMusicLen(e.target.value === "fit" ? "fit" : Number(e.target.value))}>
              <option value="fit">To the end of the timeline</option>
              {[15, 30, 60, 120, 180, 300].map((s) => (
                <option key={s} value={s}>
                  {s < 60 ? `${s} seconds` : `${s / 60} minute${s === 60 ? "" : "s"}`}
                </option>
              ))}
            </select>
          </label>
          <ul className="library__sfx" aria-label="Music">
            {MUSIC_STYLES.map((m: MusicStyle) => {
              const take = takes[m.id] ?? 0;
              return (
                <li key={m.id} className="library__music">
                  <button type="button" className="btn library__play" aria-label={`Play ${m.name}`} onClick={() => preview({ render: (rate) => renderMusic(m, MUSIC_PREVIEW_SECS, rate, take) })}>
                    ▶
                  </button>
                  <span className="library__name">
                    {m.name}
                    {take > 0 ? ` (take ${take + 1})` : ""}
                    <span className="muted">{m.hint}</span>
                  </span>
                  <button type="button" className="btn" title="Another version: the chords start elsewhere and the drum fills change" onClick={() => setTakes({ ...takes, [m.id]: (take + 1) % 4 })}>
                    Another take
                  </button>
                  <button type="button" className="btn" disabled={busy !== null} onClick={() => run(m.id, () => addMusic(m, musicSecs(), take, place))}>
                    {busy === m.id ? "Making…" : `Add ${m.name}`}
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      ) : tab === "qr" ? (
        <form
          className="library__qr"
          onSubmit={(e) => {
            e.preventDefault();
            run("qr", () => addQrCode(qrText, qrLabel, place));
          }}
        >
          <div className="library__qr-fields">
            <label>
              Link
              <input type="url" inputMode="url" placeholder="https://youtube.com/@yourchannel" value={qrText} maxLength={QR_MAX_CHARS} onChange={(e) => setQrText(e.target.value)} />
            </label>
            <label>
              Text under the code
              <input type="text" placeholder="Scan me" value={qrLabel} maxLength={28} onChange={(e) => setQrLabel(e.target.value)} />
            </label>
            <p className="muted">Viewers point their phone camera at it. It goes in the bottom-right corner for {QR_SECONDS} seconds; drag it in the viewer to move it.</p>
            <button type="submit" className="btn btn-accent" disabled={busy !== null || !qrPreview}>
              {busy === "qr" ? "Adding…" : "Add QR code"}
            </button>
          </div>
          <div className="library__qr-preview" aria-label="QR code preview">{qrPreview ? <img src={qrPreview} alt="QR code preview" width={180} height={180} /> : <span className="muted">Type a link to see the code</span>}</div>
        </form>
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
