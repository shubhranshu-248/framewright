import { useEffect, useRef, useState } from "react";
import { create } from "zustand";
import { CLIP_ATTRIBUTES, type ClipAttribute } from "@framewright/engine-wasm";
import { attributeSource } from "../state/clipboard";
import { useProject } from "../state/project";
import { useSelection } from "../state/selection";
import "../styles/paste-attributes.css";

export const ATTRIBUTE_LABELS: Record<ClipAttribute, { name: string; hint: string }> = {
  motion: { name: "Motion", hint: "Position, scale, rotation, crop, frame (corners, border, shadow) and their keyframes" },
  opacity: { name: "Opacity", hint: "Opacity, blend mode and opacity keyframes" },
  color: { name: "Colour", hint: "Grade, curves, qualifier and LUT" },
  effects: { name: "Effects", hint: "Denoise, smooth skin, RGB split, camera shake, posterize, VHS, kaleidoscope, miniature, lens bulge, glitch, halftone, zoom blur, cartoon, pixelate, sketch, ripple, neon edges, swirl, outline, drop shadow, blur, sharpen, vignette, glow, grain and their keyframes" },
  keying: { name: "Keying and mask", hint: "Chroma key, luma key and shape mask" },
  audio: { name: "Audio", hint: "Volume, pan, clip sound and their keyframes" },
};

/** The dialog pastes the copied clip's settings, or (`remove`) puts the selected clips' settings back to how a clip comes. */
export const usePasteAttributes = create<{ open: boolean; remove: boolean; set: (open: boolean, remove?: boolean) => void }>((set) => ({
  open: false,
  remove: false,
  set: (open, remove = false) => set(open ? { open, remove } : { open }),
}));

/** Open the dialog to remove attributes from the selected clips. */
export function openRemoveAttributes(): void {
  if (!useSelection.getState().clips.length) return void useProject.setState({ notice: "Select the clips to remove attributes from" });
  usePasteAttributes.getState().set(true, true);
}

/** Put the chosen groups on the selected clips back to how a clip comes. */
export function removeAttributes(attrs: readonly ClipAttribute[]): boolean {
  const session = useProject.getState().session;
  const clips = useSelection.getState().clips;
  if (!session || !clips.length || !attrs.length) return false;
  try {
    session.removeAttributes(clips, attrs);
    useProject.setState({ notice: `Removed ${attrs.length === 1 ? ATTRIBUTE_LABELS[attrs[0]!].name.toLowerCase() : `${attrs.length} attributes`} from ${clips.length} clip${clips.length === 1 ? "" : "s"}` });
    return true;
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

/** Ctrl+Alt+V: open the dialog when there is a copied clip and a selection to paste onto. */
export function openPasteAttributes(): void {
  const view = useProject.getState().session?.view() ?? null;
  const from = attributeSource(view);
  if (!from) return void useProject.setState({ notice: "Copy a clip first (Ctrl+C), then select the clips to paste onto" });
  if (!useSelection.getState().clips.some((id) => id !== from)) return void useProject.setState({ notice: "Select the clips to paste the attributes onto" });
  usePasteAttributes.getState().set(true);
}

/** Apply the chosen groups from the copied clip to the selected clips. */
export function pasteAttributes(attrs: readonly ClipAttribute[]): boolean {
  const session = useProject.getState().session;
  const from = attributeSource(session?.view() ?? null);
  const to = useSelection.getState().clips.filter((id) => id !== from);
  if (!session || !from || !to.length || !attrs.length) return false;
  try {
    session.pasteAttributes(from, to, attrs);
    useProject.setState({ notice: `Pasted ${attrs.length === 1 ? ATTRIBUTE_LABELS[attrs[0]!].name.toLowerCase() : `${attrs.length} attributes`} onto ${to.length} clip${to.length === 1 ? "" : "s"}` });
    return true;
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    return false;
  }
}

const REMEMBER = "fw.pasteAttributes";

function remembered(): ClipAttribute[] {
  try {
    const v = JSON.parse(localStorage.getItem(REMEMBER) ?? "null") as unknown;
    if (Array.isArray(v)) return CLIP_ATTRIBUTES.filter((a) => v.includes(a));
  } catch {
    /* fall through */
  }
  return [...CLIP_ATTRIBUTES];
}

/** Pick which of the copied clip's settings land on the selected clips. */
export function PasteAttributesDialog() {
  const open = usePasteAttributes((s) => s.open);
  const remove = usePasteAttributes((s) => s.remove);
  const setOpen = usePasteAttributes((s) => s.set);
  const dialog = useRef<HTMLDialogElement>(null);
  const [chosen, setChosen] = useState<ClipAttribute[]>(remembered);
  const count = useSelection((s) => s.clips.length);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);

  const toggle = (a: ClipAttribute) => setChosen((c) => (c.includes(a) ? c.filter((x) => x !== a) : CLIP_ATTRIBUTES.filter((x) => x === a || c.includes(x))));

  return (
    <dialog ref={dialog} className="help paste-attrs" aria-labelledby="paste-attrs-title" onClose={() => setOpen(false)}>
      <div className="help__head">
        <h2 id="paste-attrs-title">{remove ? "Remove attributes" : "Paste attributes"}</h2>
        <button type="button" className="btn" onClick={() => setOpen(false)} aria-label="Close">
          ×
        </button>
      </div>
      <p className="muted paste-attrs__note">
        {remove
          ? `Put the chosen settings on the ${count === 1 ? "selected clip" : `${count} selected clips`} back to how a clip comes, keyframes included. Ctrl+Z brings them back.`
          : `From the copied clip onto the ${count === 1 ? "selected clip" : `${count} selected clips`}. Keyframes keep their distance from the clip's start.`}
      </p>
      <ul className="paste-attrs__list">
        {CLIP_ATTRIBUTES.map((a) => (
          <li key={a}>
            <label>
              <input type="checkbox" checked={chosen.includes(a)} onChange={() => toggle(a)} />
              <span>
                {ATTRIBUTE_LABELS[a].name}
                <span className="muted">{ATTRIBUTE_LABELS[a].hint}</span>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <div className="paste-attrs__actions">
        <button type="button" className="btn" onClick={() => setChosen(chosen.length === CLIP_ATTRIBUTES.length ? [] : [...CLIP_ATTRIBUTES])}>
          {chosen.length === CLIP_ATTRIBUTES.length ? "None" : "All"}
        </button>
        <button
          type="button"
          className="btn btn--primary"
          disabled={!chosen.length}
          onClick={() => {
            localStorage.setItem(REMEMBER, JSON.stringify(chosen));
            if (remove ? removeAttributes(chosen) : pasteAttributes(chosen)) setOpen(false);
          }}
        >
          {remove ? "Remove" : "Paste"}
        </button>
      </div>
    </dialog>
  );
}
