import { useEffect, useRef, useState } from "react";
import { CLIP_NAME_CHARS_MAX } from "@framewright/engine-wasm";
import { useProject } from "../state/project";
import { applyClipName, renameSelected, startingName, useClipRename } from "../state/clip-rename";
import "../styles/go-to-time.css";

/** F2 or the clip menu's Rename: a name of your own on timeline clips. */
export function RenameClip() {
  const clips = useClipRename((s) => s.clips);
  const open = clips.length > 0;
  const [text, setText] = useState("");
  const dialog = useRef<HTMLDialogElement>(null);
  const box = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "F2" || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName))) return;
      if (!useProject.getState().session) return;
      e.preventDefault();
      renameSelected();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) {
      const view = useProject.getState().session?.view();
      setText(view ? startingName(view, clips) : "");
      d.show?.();
      requestAnimationFrame(() => box.current?.select());
    }
    if (!open && d.open) d.close();
  }, [open, clips]);

  const close = () => useClipRename.getState().close();
  const n = clips.length;

  return (
    <dialog
      ref={dialog}
      className="goto"
      aria-label="Rename clip"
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
          if (applyClipName(clips, text)) close();
        }}
      >
        <label className="goto__row">
          <span>{n > 1 ? `Name ${n} clips` : "Name"}</span>
          <input ref={box} value={text} maxLength={CLIP_NAME_CHARS_MAX} placeholder="The file's name" spellCheck={false} onChange={(e) => setText(e.target.value)} />
          <button type="submit" className="btn btn-accent">
            Rename
          </button>
        </label>
        <p className="goto__help">Shown on the timeline instead of the file name. Leave it empty to go back to the file name.</p>
      </form>
    </dialog>
  );
}
