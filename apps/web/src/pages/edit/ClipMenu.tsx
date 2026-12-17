import { useEffect, useRef } from "react";
import { useClipRename } from "../../state/clip-rename";
import { useClipDuration } from "../../state/clip-duration";
import { openPasteAttributes, openRemoveAttributes } from "../../shell/PasteAttributes";
import { CLIP_LABELS, type ClipLabel, type ProjectView } from "@framewright/engine-wasm";
import { useProject } from "../../state/project";
import { useSelection } from "../../state/selection";
import { usePlayback } from "../../player/playback-store";
import { MENU_SPEEDS, clipMenuState } from "../../timeline/clip-menu";
import { LABEL_COLOURS } from "../../timeline/labels";
import { copySelected, duplicateSelected, pasteAtPlayhead, pasteInsertAtPlayhead } from "../../state/clipboard";
import { breakSelectedCompound, makeCompoundFromSelection, openCompound } from "../../state/compound";
import { detachSelectedAudio, freezeAtPlayhead, splitAtPlayhead } from "../../shell/edit-shortcuts";
import { LAYOUTS, arrangeSelected } from "../../state/layouts";
import { fitToFill } from "../../state/fit-fill";
import { revealRange, showInMedia } from "../../state/reveal";
import { resync } from "../../state/resync";
import { toggleLinkSelected } from "../../state/link";
import { toggleClipsMuted } from "../../state/clip-mute";
import { toggleClipsEnabled } from "../../state/clip-enable";
import { joinThroughEdit } from "../../state/join-clips";
import { selectSameFile } from "../../state/select-same";
import "../../styles/clip-menu.css";

/** A speed or direction change (later clips on the track move up or back), with the reason in the status line when it cannot be made. */
function retime(fn: () => void): void {
  try {
    fn();
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    useProject.setState({ notice: `Could not change the speed: ${msg}` });
  }
}

/**
 * Right-click on a timeline clip: the everyday edits that otherwise need a
 * shortcut or a trip to the Inspector. Acts on the selection when the clip
 * is part of it, else on the clip alone.
 */
export function ClipMenu(props: { view: ProjectView; clip: string; x: number; y: number; onClose: () => void; onDelete: (ripple: boolean) => void }) {
  const { view, clip, x, y, onClose, onDelete } = props;
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>("button:not(:disabled)")?.focus();
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener("pointerdown", away);
    return () => window.removeEventListener("pointerdown", away);
  }, []);
  const selected = useSelection.getState().clips;
  const state = clipMenuState(view, clip, selected, usePlayback.getState().t);
  if (!state) return null;
  const many = state.count > 1 ? ` ${state.count} clips` : "";
  const run = (fn: () => unknown) => () => {
    onClose();
    fn();
  };
  const label = (l: ClipLabel | "") => {
    const ids = useSelection.getState().clips;
    useProject.getState().session?.setClipLabel(ids.length ? ids : [clip], l);
    onClose();
  };
  // Keep the menu on screen near the right and bottom edges.
  const left = Math.min(x, window.innerWidth - 230);
  const top = Math.min(y, window.innerHeight - (494 + (state.canArrange ? 100 : 0) + (state.canRetime ? 90 : 0) + (state.outOfSync ? 52 : 0)));
  return (
    <div
      ref={ref}
      className="menu clip-menu"
      role="menu"
      aria-label="Clip"
      style={{ left: Math.max(4, left), top: Math.max(4, top) }}
      onKeyDown={(e) => {
        if (e.key === "Escape") onClose();
        if (e.key === "ArrowDown" || e.key === "ArrowUp") {
          e.preventDefault();
          const items = [...(ref.current?.querySelectorAll<HTMLButtonElement>("button[role=menuitem]:not(:disabled)") ?? [])];
          const i = items.indexOf(document.activeElement as HTMLButtonElement);
          items[(i + (e.key === "ArrowDown" ? 1 : items.length - 1)) % items.length]?.focus();
        }
      }}
    >
      <Item text="Split at playhead" keys="S" disabled={!state.canSplit} onClick={run(splitAtPlayhead)} />
      {state.canJoin ? <Item text="Join with the next clip" keys="Alt+J" onClick={run(() => joinThroughEdit(clip))} /> : null}
      <hr />
      <Item text={`Copy${many}`} keys="Ctrl+C" onClick={run(copySelected)} />
      <Item text="Paste at playhead" keys="Ctrl+V" onClick={run(pasteAtPlayhead)} />
      <Item text="Paste insert at playhead" keys="Ctrl+Shift+V" onClick={run(pasteInsertAtPlayhead)} />
      <Item text="Paste attributes…" keys="Ctrl+Alt+V" onClick={run(openPasteAttributes)} />
      <Item text={`Remove attributes${many}…`} keys="Ctrl+Shift+X" onClick={run(openRemoveAttributes)} />
      <Item text={`Duplicate${many}`} keys="Ctrl+D" onClick={run(duplicateSelected)} />
      <Item text="Duration…" keys="Ctrl+R" onClick={run(() => useClipDuration.getState().open(clip))} />
      <Item
        text={`Rename${many}…`}
        keys="F2"
        onClick={run(() => {
          const ids = useSelection.getState().clips;
          useClipRename.getState().open(ids.includes(clip) ? ids : [clip]);
        })}
      />
      {state.hasFile ? <Item text="Select clips from the same file" keys="Alt+A" onClick={run(selectSameFile)} /> : null}
      {revealRange(view, clip) ? <Item text="Show in Media" onClick={run(() => showInMedia(view, clip))} /> : null}
      <hr />
      {state.canFill ? <Item text="Fit to fill the gap" onClick={run(() => fitToFill(clip))} /> : null}
      {state.canRetime ? (
        <>
          <div className="clip-menu__speeds" role="group" aria-label="Speed">
            <span className="muted">Speed</span>
            {MENU_SPEEDS.map((sp) => (
              <button key={sp} type="button" className={sp === state.speed ? "clip-menu__speed is-on" : "clip-menu__speed"} aria-pressed={sp === state.speed} onClick={run(() => retime(() => useProject.getState().session?.setClipSpeed(clip, sp)))}>
                {sp / 1000}×
              </button>
            ))}
          </div>
          <Item text={state.reversed ? "Play forwards" : "Play backwards"} onClick={run(() => retime(() => useProject.getState().session?.setClipReversed(clip, !state.reversed)))} />
          <Item text="Freeze frame at playhead" keys="Shift+F" disabled={!state.canSplit} onClick={run(freezeAtPlayhead)} />
        </>
      ) : null}
      <Item text={`${state.off ? "Switch on" : "Switch off"}${many}`} keys="Shift+E" onClick={run(() => toggleClipsEnabled(clip))} />
      {state.outOfSync ? (
        <>
          <Item text="Move into sync" onClick={run(() => resync(clip, "move"))} />
          <Item text="Slip into sync" onClick={run(() => resync(clip, "slip"))} />
        </>
      ) : null}
      {state.linked || state.count > 1 ? <Item text={state.linked ? "Unlink" : "Link clips"} keys="Ctrl+L" onClick={run(() => toggleLinkSelected(clip))} /> : null}
      {state.canMute ? <Item text={`${state.muted ? "Unmute sound" : "Mute sound"}${many}`} keys="Alt+M" onClick={run(() => toggleClipsMuted(clip))} /> : null}
      <Item text="Detach audio" keys="Ctrl+Shift+L" disabled={!state.canDetach} onClick={run(detachSelectedAudio)} />
      {state.compound ? (
        <>
          <Item text="Open compound clip" keys="Double-click" onClick={run(() => openCompound(clip))} />
          <Item text="Break apart" keys="Shift+Alt+G" onClick={run(breakSelectedCompound)} />
        </>
      ) : (
        <Item text={`Make compound clip${many ? ` of${many}` : ""}`} keys="Alt+G" disabled={!state.canCompound} onClick={run(makeCompoundFromSelection)} />
      )}
      {state.canArrange ? (
        <>
          <hr />
          {LAYOUTS.map((l) => (
            <Item key={l.kind} text={`${l.label}${many ? ` (${state.count})` : ""}`} onClick={run(() => void arrangeSelected(l.kind))} />
          ))}
        </>
      ) : null}
      <hr />
      <div className="clip-menu__colours" role="group" aria-label="Clip colour">
        <button type="button" className="clip-menu__swatch clip-menu__swatch--none" aria-label="No colour" title="No colour" onClick={() => label("")} />
        {CLIP_LABELS.map((l) => (
          <button key={l} type="button" className="clip-menu__swatch" style={{ background: LABEL_COLOURS[l].hex }} aria-label={LABEL_COLOURS[l].name} title={LABEL_COLOURS[l].name} onClick={() => label(l)} />
        ))}
      </div>
      <hr />
      <Item text={`Delete${many}`} keys="Del" danger onClick={run(() => onDelete(false))} />
      <Item text="Delete and close gap" keys="Shift+Del" danger onClick={run(() => onDelete(true))} />
    </div>
  );
}

function Item({ text, keys, disabled, danger, onClick }: { text: string; keys?: string; disabled?: boolean; danger?: boolean; onClick: () => void }) {
  return (
    <button type="button" role="menuitem" className={danger ? "menu__danger" : undefined} disabled={disabled} onClick={onClick}>
      <span>{text}</span>
      {keys ? <kbd>{keys}</kbd> : null}
    </button>
  );
}
