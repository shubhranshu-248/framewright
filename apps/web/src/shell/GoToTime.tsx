import { useEffect, useRef, useState } from "react";
import { useProject } from "../state/project";
import { player, usePlayback } from "../player/playback-store";
import { timecode, timelineEnd } from "../player/resolve";
import { parseGoTo, useGoToTime } from "../state/go-to-time";
import "../styles/go-to-time.css";

/** Ctrl+G, or a click on the timeline timecode: type a time and the playhead jumps there. */
export function GoToTime() {
  const open = useGoToTime((s) => s.open);
  const [text, setText] = useState("");
  const [bad, setBad] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.code !== "KeyG") return;
      if (!useProject.getState().session) return;
      e.preventDefault();
      useGoToTime.getState().set(!useGoToTime.getState().open);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      const view = useProject.getState().session?.view();
      setText(view ? timecode(usePlayback.getState().t, view.fpsNum, view.fpsDen) : "");
      setBad(false);
      d.show?.();
      requestAnimationFrame(() => box.current?.select());
    }
    if (!open && d.open) d.close();
  }, [open]);

  const close = () => useGoToTime.getState().set(false);
  const go = () => {
    const view = useProject.getState().session?.view();
    if (!view) return;
    const at = parseGoTo(text, view.fpsNum, view.fpsDen, usePlayback.getState().t);
    if (at === null) {
      setBad(true);
      return;
    }
    const end = timelineEnd(view);
    const t = Math.min(at, end);
    void player()?.seek(t);
    useProject.setState({ notice: `Playhead at ${timecode(t, view.fpsNum, view.fpsDen)}${at > end ? " (the end of the timeline)" : ""}` });
    close();
  };

  return (
    <dialog
      ref={dialog}
      className="goto"
      aria-label="Go to a time"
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
          go();
        }}
      >
        <label className="goto__row">
          <span>Go to</span>
          <input
            ref={box}
            value={text}
            aria-invalid={bad}
            aria-describedby="goto-help"
            spellCheck={false}
            onChange={(e) => {
              setText(e.target.value);
              setBad(false);
            }}
          />
          <button type="submit" className="btn btn-accent">
            Go
          </button>
        </label>
        <p id="goto-help" className={bad ? "goto__help goto__help--bad" : "goto__help"}>
          {bad ? "Can't read that time. " : ""}Try 1:30, 00:01:30:12, 90s, 12f, or +2s / -10f from the playhead.
        </p>
      </form>
    </dialog>
  );
}
