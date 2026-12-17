import { useEffect, useRef, useState } from "react";
import { flicksToSeconds, secondsToFlicks } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../state/project";
import { timecode } from "../player/resolve";
import { parseGoTo } from "../state/go-to-time";
import { applyDuration, canRetime, openDurationForSelection, speedFor, speedText, useClipDuration, type DurationMode } from "../state/clip-duration";
import "../styles/go-to-time.css";
import "../styles/clip-duration.css";

/** Ctrl+R, or "Duration…" in the clip menu: type a new length for the clip. */
export function ClipDuration() {
  const id = useClipDuration((s) => s.clip);
  const live = useProjectView();
  const view = id ? live : null;
  const [text, setText] = useState("");
  const [mode, setMode] = useState<DurationMode>("speed");
  const [ripple, setRipple] = useState(true);
  const [error, setError] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);
  const clip = id && view ? view.tracks.flatMap((t) => t.clips).find((c) => c.id === id) : undefined;
  const retime = !!clip && !!view && canRetime(view, clip);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.code !== "KeyR") return;
      // Without a project Ctrl+R stays the browser's reload.
      if (!useProject.getState().session) return;
      e.preventDefault();
      if (useClipDuration.getState().clip) useClipDuration.getState().close();
      else openDurationForSelection();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (id && !d.open) {
      const v = useProject.getState().session?.view();
      const c = v?.tracks.flatMap((t) => t.clips).find((x) => x.id === id);
      setText(v && c ? timecode(flicksToSeconds(c.duration), v.fpsNum, v.fpsDen) : "");
      setMode(v && c && canRetime(v, c) ? "speed" : "trim");
      setError("");
      d.show?.();
      requestAnimationFrame(() => box.current?.select());
    }
    if (!id && d.open) d.close();
  }, [id]);

  // The clip went away (undo, delete): nothing left to change.
  useEffect(() => {
    if (id && view && !clip) useClipDuration.getState().close();
  }, [id, view, clip]);

  const close = () => useClipDuration.getState().close();
  const secs = view && clip ? parseGoTo(text, view.fpsNum, view.fpsDen, flicksToSeconds(clip.duration)) : null;
  const speed = clip && secs !== null && mode === "speed" ? speedFor(clip, secondsToFlicks(secs)) : null;

  const apply = () => {
    if (!clip) return;
    if (secs === null || secs <= 0) {
      setError("Can't read that length.");
      return;
    }
    try {
      const notice = applyDuration(clip.id, secs, mode, ripple);
      useProject.setState({ notice });
      close();
    } catch (e) {
      setError(`Can't do that: ${e instanceof Error ? e.message : String(e)}`);
    }
  };

  return (
    <dialog
      ref={dialog}
      className="goto clipdur"
      aria-label="Clip duration"
      data-keycapture
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          close();
        }
      }}
    >
      <form
        onSubmit={(e) => {
          e.preventDefault();
          apply();
        }}
      >
        <label className="goto__row">
          <span>Duration</span>
          <input
            ref={box}
            value={text}
            aria-invalid={!!error}
            aria-describedby="clipdur-help"
            spellCheck={false}
            onChange={(e) => {
              setText(e.target.value);
              setError("");
            }}
          />
          <button type="submit" className="btn btn-accent">
            Set
          </button>
        </label>
        <fieldset className="clipdur__how">
          <legend className="sr-only">How to reach it</legend>
          <label title={retime ? "" : "Titles, pictures and colour clips have no footage to speed up"}>
            <input type="radio" name="clipdur-mode" checked={mode === "speed"} disabled={!retime} onChange={() => setMode("speed")} />
            Change speed to fit{speed !== null ? ` (${speedText(speed)})` : ""}
          </label>
          <label>
            <input type="radio" name="clipdur-mode" checked={mode === "trim"} onChange={() => setMode("trim")} />
            Keep speed, trim the end
          </label>
          {mode === "trim" ? (
            <label>
              <input type="checkbox" checked={ripple} onChange={(e) => setRipple(e.target.checked)} />
              Move later clips along
            </label>
          ) : null}
        </fieldset>
        <p id="clipdur-help" className={error ? "goto__help goto__help--bad" : "goto__help"}>
          {error || "Type 5s, 2:30, 120f or a timecode; +1s or -12f change it by that much."}
        </p>
      </form>
    </dialog>
  );
}
