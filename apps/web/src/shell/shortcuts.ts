import { PAGES } from "../pages/registry";
import { goToPage } from "./TopBar";

/** Shift+2..7 opens Media..Deliver, as on Resolve's page bar. */
export function installPageShortcuts(target: Window = window): () => void {
  const onKey = (e: KeyboardEvent) => {
    if (!e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    const el = e.target as HTMLElement | null;
    if (el && (el.isContentEditable || el.tagName === "INPUT" || el.tagName === "TEXTAREA" || el.tagName === "SELECT")) return;
    const digit = e.code.startsWith("Digit") ? e.code.slice(5) : "";
    const page = PAGES.find((p) => p.key === digit);
    if (!page) return;
    e.preventDefault();
    goToPage(page.id, e.timeStamp || performance.now());
  };
  target.addEventListener("keydown", onKey);
  return () => target.removeEventListener("keydown", onKey);
}
