import { useEffect, useMemo, useRef, useState } from "react";
import { FLICKS_PER_SECOND, type DissolveKind } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../state/project";
import { usedMedia } from "../state/bins";
import { useMediaCache } from "../state/media-cache";
import { SLIDE_SECONDS, makeSlideshow, planSlideshow, slideshowMusic, slideshowPhotos, useSlideshow, type SlideshowOptions } from "../state/slideshow";
import "../styles/slideshow.css";

const LOOKS: { kind: DissolveKind | "none"; name: string }[] = [
  { kind: "cross", name: "Cross dissolve" },
  { kind: "black", name: "Dip to black" },
  { kind: "white", name: "Dip to white" },
  { kind: "zoom", name: "Zoom in" },
  { kind: "slide-left", name: "Slide" },
  { kind: "push-left", name: "Push" },
  { kind: "blur", name: "Blur dissolve" },
  { kind: "none", name: "None (straight cuts)" },
];

/** Media pool > Slideshow: photos back to back with slow zoom, transitions and music, in one step. */
export function SlideshowDialog() {
  const open = useSlideshow((s) => s.open);
  const live = useProjectView();
  const view = open ? live : null;
  const thumbs = useMediaCache((s) => s.thumbs);
  const dialog = useRef<HTMLDialogElement>(null);
  const photos = useMemo(() => (view ? slideshowPhotos(view) : []), [view]);
  const songs = useMemo(() => (view ? slideshowMusic(view) : []), [view]);
  const [picked, setPicked] = useState<string[]>([]);
  const [seconds, setSeconds] = useState<number>(SLIDE_SECONDS.start);
  const [slowZoom, setSlowZoom] = useState(true);
  const [transition, setTransition] = useState<DissolveKind | "none">("cross");
  const [music, setMusic] = useState("");
  const [fitToMusic, setFitToMusic] = useState(false);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      const v = useProject.getState().session?.view();
      if (v) {
        // Start with the photos not on the timeline yet (all of them if every one is).
        const used = usedMedia(v);
        const all = slideshowPhotos(v).map((m) => m.id);
        const fresh = all.filter((id) => !used.has(id));
        setPicked(fresh.length ? fresh : all);
        if (music && !v.media.some((m) => m.id === music)) setMusic("");
      }
      d.showModal?.();
    }
    if (!open && d.open) d.close();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  const options: SlideshowOptions = { photos: photos.map((m) => m.id).filter((id) => picked.includes(id)), seconds, slowZoom, transition, music, fitToMusic: fitToMusic && !!music };
  const plan = view ? planSlideshow(view, options) : null;
  const each = plan?.slides[0] ? plan.slides[0].duration / FLICKS_PER_SECOND : seconds;
  const total = plan ? plan.total / FLICKS_PER_SECOND : 0;
  const close = () => useSlideshow.getState().set(false);
  const toggle = (id: string) => setPicked((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id]));

  return (
    <dialog ref={dialog} className="help slideshow" aria-labelledby="slideshow-title" onClose={close}>
      <div className="help__head">
        <h2 id="slideshow-title">Photo slideshow</h2>
        <button type="button" className="btn" onClick={close} aria-label="Close">
          ×
        </button>
      </div>
      {photos.length === 0 ? (
        <p className="muted">Import some photos first. They show up here to pick from.</p>
      ) : (
        <>
          <div className="slideshow__pick">
            <span className="muted">
              {options.photos.length} of {photos.length} photo{photos.length === 1 ? "" : "s"}
            </span>
            <button type="button" className="btn btn--small" onClick={() => setPicked(photos.map((m) => m.id))}>
              All
            </button>
            <button type="button" className="btn btn--small" onClick={() => setPicked([])}>
              None
            </button>
          </div>
          <ul className="slideshow__photos" aria-label="Photos">
            {photos.map((m) => (
              <li key={m.id}>
                <label className={picked.includes(m.id) ? "slideshow__photo slideshow__photo--on" : "slideshow__photo"} title={m.name}>
                  <input type="checkbox" checked={picked.includes(m.id)} onChange={() => toggle(m.id)} aria-label={m.name} />
                  {thumbs[m.fingerprint] ? <img src={thumbs[m.fingerprint]} alt="" /> : <span className="slideshow__noimg" aria-hidden="true" />}
                  <span className="slideshow__name">{m.name}</span>
                </label>
              </li>
            ))}
          </ul>
          <div className="slideshow__opts">
            <label>
              <span>Each photo</span>
              <input
                type="number"
                min={SLIDE_SECONDS.min}
                max={SLIDE_SECONDS.max}
                step={0.5}
                value={fitToMusic && music ? Number(each.toFixed(1)) : seconds}
                disabled={fitToMusic && !!music}
                aria-label="Seconds each photo"
                onChange={(e) => setSeconds(Math.min(SLIDE_SECONDS.max, Math.max(SLIDE_SECONDS.min, Number(e.target.value) || SLIDE_SECONDS.start)))}
              />
              <span className="muted">seconds</span>
            </label>
            <label>
              <span>Transition</span>
              <select value={transition} onChange={(e) => setTransition(e.target.value as DissolveKind | "none")} aria-label="Transition">
                {LOOKS.map((l) => (
                  <option key={l.kind} value={l.kind}>
                    {l.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="slideshow__check">
              <input type="checkbox" checked={slowZoom} onChange={(e) => setSlowZoom(e.target.checked)} />
              <span>Slow zoom on every photo</span>
            </label>
            <label>
              <span>Music</span>
              <select value={music} onChange={(e) => setMusic(e.target.value)} aria-label="Music">
                <option value="">None</option>
                {songs.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.name}
                  </option>
                ))}
              </select>
            </label>
            {music ? (
              <label className="slideshow__check">
                <input type="checkbox" checked={fitToMusic} onChange={(e) => setFitToMusic(e.target.checked)} />
                <span>Spread the photos over the whole song</span>
              </label>
            ) : songs.length === 0 ? (
              <p className="muted slideshow__hint">No music in the project yet: Sounds &amp; stickers makes some, free to use.</p>
            ) : null}
          </div>
          <div className="slideshow__foot">
            <span className="muted">
              {plan ? `${options.photos.length} × ${each.toFixed(1)} s = ${Math.round(total)} s${plan.music ? ", music fades out at the end" : ""}. Added after the last clip.` : "Pick at least one photo."}
            </span>
            <button
              type="button"
              className="btn btn--primary"
              disabled={!plan}
              onClick={() => {
                if (makeSlideshow(options) > 0) close();
              }}
            >
              Make slideshow
            </button>
          </div>
        </>
      )}
    </dialog>
  );
}
