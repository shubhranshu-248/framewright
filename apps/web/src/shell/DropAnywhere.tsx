import { useEffect, useState } from "react";
import { droppedHandles } from "../state/file-links";
import "../styles/drop-anywhere.css";

/** Whether a drag carries files from outside the page (not a clip or media dragged inside it). */
export function carriesFiles(types: readonly string[]): boolean {
  return types.includes("Files");
}

/**
 * Files dropped anywhere in the window are imported (a project file opens),
 * instead of the browser leaving the editor to show the file. Places with a
 * drop of their own (the media pool, the timeline) handle it first; this
 * takes what they leave. A frame shows while files are dragged over.
 */
export function DropAnywhere() {
  const [over, setOver] = useState(false);
  useEffect(() => {
    let depth = 0;
    const enter = (e: DragEvent) => {
      if (!e.dataTransfer || !carriesFiles([...e.dataTransfer.types])) return;
      depth++;
      setOver(true);
    };
    const leave = (e: DragEvent) => {
      if (!e.dataTransfer || !carriesFiles([...e.dataTransfer.types])) return;
      depth = Math.max(0, depth - 1);
      if (depth === 0) setOver(false);
    };
    const dragOver = (e: DragEvent) => {
      if (e.dataTransfer && carriesFiles([...e.dataTransfer.types])) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      depth = 0;
      setOver(false);
      if (!e.dataTransfer || !carriesFiles([...e.dataTransfer.types])) return;
      if (e.defaultPrevented) return; // the pool or the timeline took it
      e.preventDefault();
      // Both must be read before the first await, while the drop is live.
      const files = [...e.dataTransfer.files];
      const handles = droppedHandles(e.dataTransfer.items);
      if (files.length === 0) return;
      void Promise.all([handles, import("../state/import")]).then(([h, m]) => m.importFiles(files, h));
    };
    window.addEventListener("dragenter", enter);
    window.addEventListener("dragleave", leave);
    window.addEventListener("dragover", dragOver);
    window.addEventListener("drop", drop);
    return () => {
      window.removeEventListener("dragenter", enter);
      window.removeEventListener("dragleave", leave);
      window.removeEventListener("dragover", dragOver);
      window.removeEventListener("drop", drop);
    };
  }, []);
  return over ? (
    <div className="drop-anywhere" aria-hidden="true">
      <span>Drop to add to the project. A .framewright or .zip project opens.</span>
    </div>
  ) : null;
}
