/**
 * App-wide tooltips. Every control already explains itself in its `title`;
 * this shows that text in a styled bubble after a short hover, with a
 * trailing shortcut such as "(Ctrl+K)" drawn as a key cap, instead of the
 * browser's slow plain tooltip. The title is lent to the bubble while the
 * pointer is over the control and put back as it leaves.
 */

const DELAY_MS = 450;
/** Once one tip has shown, its neighbours show at once (like a menu bar). */
const WARM_MS = 600;

export interface TipParts {
  text: string;
  keys: string | null;
}

/** Splits "Split at the playhead (S)" into its text and key cap. */
export function tipParts(title: string): TipParts {
  const t = title.trim();
  const m = /^(.*?)\s*\(([^()]{1,24})\)$/s.exec(t);
  if (m && looksLikeKeys(m[2]!)) return { text: m[1]!.trim(), keys: m[2]!.trim() };
  return { text: t, keys: null };
}

function looksLikeKeys(s: string): boolean {
  const k = s.trim();
  if (/^(Ctrl|Shift|Alt|Cmd|⌘|⇧|Fn)\b/i.test(k)) return true;
  // One key: a letter, digit, symbol or named key.
  return /^([A-Z0-9]|[\\/;',.=+\-`[\]]|Esc|Enter|Space|Tab|Del|Delete|Home|End|F\d{1,2}|[←→↑↓]|Page ?(Up|Down))$/i.test(k);
}

let installed = false;

export function installTooltips(doc: Document = document): () => void {
  if (installed) return () => {};
  installed = true;
  const tip = doc.createElement("div");
  tip.className = "fw-tip";
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  doc.body.appendChild(tip);

  let owner: HTMLElement | null = null;
  let timer = 0;
  let warmUntil = 0;

  const restore = () => {
    if (owner && owner.dataset.fwTip !== undefined) {
      if (!owner.hasAttribute("title")) owner.setAttribute("title", owner.dataset.fwTip);
      delete owner.dataset.fwTip;
    }
    owner = null;
  };
  const hide = () => {
    window.clearTimeout(timer);
    if (!tip.hidden) warmUntil = performance.now() + WARM_MS;
    tip.hidden = true;
    restore();
  };
  const show = () => {
    if (!owner || !owner.isConnected) return hide();
    const parts = tipParts(owner.dataset.fwTip ?? "");
    if (!parts.text && !parts.keys) return;
    tip.replaceChildren();
    const span = doc.createElement("span");
    span.textContent = parts.text;
    tip.appendChild(span);
    if (parts.keys) {
      const kbd = doc.createElement("kbd");
      kbd.textContent = parts.keys;
      tip.appendChild(kbd);
    }
    tip.hidden = false;
    place(owner.getBoundingClientRect());
  };
  const place = (r: DOMRect) => {
    const w = tip.offsetWidth;
    const h = tip.offsetHeight;
    const vw = doc.documentElement.clientWidth;
    const vh = doc.documentElement.clientHeight;
    let top = r.bottom + 8;
    if (top + h > vh - 4) top = Math.max(4, r.top - h - 8);
    const left = Math.min(Math.max(4, r.left + r.width / 2 - w / 2), vw - w - 4);
    tip.style.transform = `translate(${Math.round(left)}px, ${Math.round(top)}px)`;
  };

  const over = (e: PointerEvent) => {
    if (e.pointerType === "touch") return;
    const el = (e.target as Element | null)?.closest?.<HTMLElement>("[title]");
    if (!el || el === owner) return;
    // Canvases and text fields keep the browser's own behaviour.
    if (el instanceof HTMLCanvasElement || el.closest("dialog:not([open])")) return;
    const title = el.getAttribute("title");
    if (!title) return;
    hide();
    owner = el;
    el.dataset.fwTip = title;
    el.removeAttribute("title");
    const delay = performance.now() < warmUntil ? 0 : DELAY_MS;
    timer = window.setTimeout(show, delay);
  };
  const out = (e: PointerEvent) => {
    if (!owner) return;
    const to = e.relatedTarget as Node | null;
    if (to && owner.contains(to)) return;
    hide();
  };
  const away = () => hide();

  doc.addEventListener("pointerover", over, true);
  doc.addEventListener("pointerout", out, true);
  doc.addEventListener("pointerdown", away, true);
  doc.addEventListener("keydown", away, true);
  doc.addEventListener("wheel", away, { capture: true, passive: true });
  window.addEventListener("blur", away);
  return () => {
    hide();
    doc.removeEventListener("pointerover", over, true);
    doc.removeEventListener("pointerout", out, true);
    doc.removeEventListener("pointerdown", away, true);
    doc.removeEventListener("keydown", away, true);
    doc.removeEventListener("wheel", away, true);
    window.removeEventListener("blur", away);
    tip.remove();
    installed = false;
  };
}
