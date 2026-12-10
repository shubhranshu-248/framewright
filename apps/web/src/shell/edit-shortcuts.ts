import { useProject } from "../state/project";

function isTyping(el: EventTarget | null): boolean {
  const e = el as HTMLElement | null;
  return !!e && (e.isContentEditable || e.tagName === "INPUT" || e.tagName === "TEXTAREA" || e.tagName === "SELECT");
}

/** Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo. */
export function installEditShortcuts(target: Window = window): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (!(e.ctrlKey || e.metaKey) || e.altKey || isTyping(e.target)) return;
    const key = e.key.toLowerCase();
    const redo = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey);
    const undo = key === "z" && !e.shiftKey;
    if (!undo && !redo) return;
    const session = useProject.getState().session;
    if (!session) return;
    e.preventDefault();
    const label = redo ? session.redo() : session.undo();
    useProject.setState({ notice: label ? `${redo ? "Redo" : "Undo"}: ${label}` : `Nothing to ${redo ? "redo" : "undo"}` });
  };
  target.addEventListener("keydown", onKey);
  return () => target.removeEventListener("keydown", onKey);
}
