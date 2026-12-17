import { useEffect, useRef } from "react";
import { create } from "zustand";
import { KeySettings } from "./KeySettings";
import "../styles/keys.css";

/** Every keyboard shortcut, in one place, so the help can never drift from what exists. */
export const SHORTCUTS: { group: string; keys: [string, string][] }[] = [
  {
    group: "Everywhere",
    keys: [
      ["Shift+2 … Shift+7", "Go to Media, Edit, Color, Audio, Motion, Deliver"],
      ["Space", "Play or pause"],
      ["J / K / L", "Play backwards / stop / play; press again for 2×, 4×, 8×"],
      ["Ctrl+Z / Ctrl+Shift+Z", "Undo / redo"],
      ["Ctrl+K", "Search every command by name and run it"],
      ["Ctrl+S / Ctrl+Shift+S", "Save now / keep a named version to go back to"],
      ["Ctrl+Shift+C", "Copy the frame at the playhead as a picture"],
      ["Ctrl+H", "Find and replace text in every title and caption"],
      ["?", "Show this list"],
    ],
  },
  {
    group: "Timeline",
    keys: [
      ["← / →", "Previous / next frame"],
      ["Shift+← / Shift+→", "Back / forward one second"],
      ["Home / End", "Start / end of the timeline"],
      ["↑ / ↓", "Previous / next edit point (any clip's start or end)"],
      ["S or Ctrl+B", "Split at the playhead"],
      ["Ctrl+← / Ctrl+→", "Roll the cut near the playhead (or at the selected clip's edge) a frame earlier / later (Shift: ten frames)"],
      ["Ctrl+L", "Link the selected clips so they are picked and moved together, or unlink them (detached sound starts linked)"],
      ["Alt+M", "Mute or unmute the selected clips' sound; the picture still plays"],
      ["Alt+I / Alt+O", "Fade the clips under the playhead in up to it / out from it (selected clips only, if any are there)"],
      ["Alt+J", "Join a cut that changed nothing (left by a split, marked = on the timeline) back into one clip: the selected clip with the next, or the cut at the playhead"],
      ["T", "Add a title at the playhead"],
      ["D", "Add or remove a dissolve at the nearest cut"],
      ["Shift+D", "Add or remove a sound crossfade at the nearest audio cut"],
      ["F", "Match frame: open the clip's media in the source viewer at the same frame"],
      ["Shift+F", "Freeze the frame at the playhead for 2 seconds"],
      ["Shift+E", "Switch the selected clips off or on (kept, but not played or exported)"],
      ["Ctrl+Shift+L", "Detach the selected clips' sound to an audio track"],
      ["Ctrl+/", "Loop the selected clips, or the whole timeline"],
      ["Ctrl+F", "Program viewer full screen (Esc to leave)"],
      ["M", "Add a marker at the playhead"],
      ["B", "Mark the beats of the selected clip's music (edges snap to them)"],
      ["Shift+M / Ctrl+Shift+M", "Next / previous marker"],
      ["◐ / M / S on a track", "Hide its picture / mute / solo"],
      ["Q / W", "Ripple trim the start / end of the clip to the playhead"],
      ["E", "Extend edit: bring the selected clip's nearer edge to the playhead (past its end it stretches out, before its start it reaches back)"],
      ["I / O", "Mark the timeline In / Out at the playhead (Shift clears)"],
      ["X", "Mark clip: set In and Out around the selected clips, or the clip under the playhead"],
      ["; / '", "Lift (leave a gap) / extract (close it up) between In and Out"],
      ["Alt+drag an edge", "Ripple trim: the rest of the track follows"],
      ["Ctrl+drag a cut", "Roll: move the cut between two clips"],
      ["Shift+drag a clip's end", "Rate stretch: the same footage plays faster or slower to fill the new length"],
      ["Alt+drag a clip", "Slip: show another part of its media in the same place"],
      ["Alt+Shift+drag a clip", "Slide: move it between its neighbours, which trim to fit"],
      ["Drag the small squares on top of a clip", "Fade it in or out (drag back to the edge to remove the fade)"],
      ["Alt+← / Alt+→", "Slip the selected clip one frame"],
      ["Alt+Shift+← / Alt+Shift+→", "Slide the selected clip one frame"],
      ["Shift or Ctrl+click", "Add a clip to the selection; drag any of them to move them together"],
      ["Drag from an empty spot", "Draw a box to select every clip it touches (Shift or Ctrl: add to the selection)"],
      ["Ctrl+A", "Select every clip"],
      ["Alt+A", "Select every clip from the same file as the selected clips (its detached sound too)"],
      ["Ctrl+Shift+A", "Select every clip from the playhead on (Alt: before it), to move the rest of the edit along"],
      ["Alt+↑ / Alt+↓", "Raise / lower the selected clips' volume by 1 dB (Shift: 3 dB)"],
      ["Alt+[ / Alt+]", "Swap the selected clip with the clip before / after it on its track"],
      ["Alt+, / Alt+.", "Nudge the selected clips one frame left or right (Shift: ten frames)"],
      ["Ctrl+R", "Duration: type a new length for the selected clip; it changes speed to fit, or keeps its speed and trims the end"],
      ["F2", "Rename the selected clips: your own name on the timeline instead of the file name"],
      ["Ctrl+Shift+F", "Find a clip by its name, file or title text, and jump to it"],
      ["Ctrl+G", "Go to a time: type 1:30, a timecode, 90s, 12f, or +2s / -10f from the playhead"],
      ["Shift+S", "Audio scrubbing on or off: hear the sound while dragging the playhead or stepping frames"],
      ["Ctrl+C / Ctrl+V", "Copy the selected clips / paste them at the playhead"],
      ["Ctrl+Shift+V", "Paste insert: paste at the playhead and push everything after it later"],
      ["Ctrl+V (screenshot or files)", "Paste a copied screenshot or files from Explorer / Finder into the media pool"],
      ["Ctrl+I", "Import media"],
      ["N", "Magnetic timeline on or off: dragged clips insert and Delete closes the gap"],
      ["Alt+N", "Snapping on or off: dragged clips and edges stick to the playhead, markers, beats and other clips, and the playhead dragged on the ruler sticks to cuts (hold Shift to place it anywhere)"],
      ["Ctrl+Alt+V", "Paste attributes: the copied clip's motion, colour, effects or audio onto the selected clips"],
      ["Ctrl+Shift+X", "Remove attributes: put the selected clips' motion, colour, effects, keying or audio back to how a clip comes"],
      ["Ctrl+D", "Duplicate the selected clip right after itself"],
      ["Alt+G", "Make a compound clip of the selected clips; double-click it to edit inside, Esc to come back out"],
      ["Shift+Alt+G", "Break the selected compound clip apart"],
      ["Delete", "Remove the selected clip"],
      ["Shift+Delete", "Remove it and close the gap"],
      ["Click a gap, then Delete", "Close up the gap: the clips after it on that track move earlier"],
      ["+ / -", "Zoom in / out"],
      ["\\", "Fit the whole timeline"],
      ["Shift+\\", "Zoom to the selected clips (or In to Out); the zoom slider is beside the track size"],
      ["Ctrl+wheel", "Zoom at the pointer"],
      ["Shift+wheel", "Scroll in time"],
    ],
  },
  {
    group: "Source viewer",
    keys: [
      ["I / O", "Mark In / Out"],
      ["Shift+I / Shift+O", "Clear In / Out"],
      ["Space, ← / →", "Play, step frames"],
    ],
  },
];

export const useShortcutsHelp = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));

export function ShortcutsHelp() {
  const open = useShortcutsHelp((s) => s.open);
  const setOpen = useShortcutsHelp((s) => s.set);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
      if (e.key === "?" && !typing && !e.ctrlKey && !e.metaKey && !e.altKey) {
        e.preventDefault();
        useShortcutsHelp.getState().set(!useShortcutsHelp.getState().open);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal?.();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <dialog ref={dialog} className="help" aria-labelledby="help-title" onClose={() => setOpen(false)}>
      <div className="help__head">
        <h2 id="help-title">Keyboard shortcuts</h2>
        <button type="button" className="btn" onClick={() => setOpen(false)} aria-label="Close">
          ×
        </button>
      </div>
      <KeySettings />
      <div className="help__groups">
        {SHORTCUTS.map((g) => (
          <section key={g.group}>
            <h3>{g.group}</h3>
            <dl>
              {g.keys.map(([k, what]) => (
                <div key={k} className="help__row">
                  <dt>
                    <kbd>{k}</kbd>
                  </dt>
                  <dd>{what}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
      <p className="help__note">On a Mac, use Cmd where it says Ctrl.</p>
    </dialog>
  );
}
