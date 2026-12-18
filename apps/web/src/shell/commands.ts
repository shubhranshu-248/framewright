import { create } from "zustand";
import { PAGES, type PageId } from "../pages/registry";
import type { Combo } from "./keymap";

/**
 * Everything the command palette (Ctrl+K) can run. Each command is one of
 * Framewright's own keys (run by pressing it, so there is one
 * implementation) or a page to open. `words` are other names people search
 * for.
 */
export interface Command {
  id: string;
  label: string;
  keys?: Combo;
  page?: PageId;
  words?: string;
}

export const COMMANDS: readonly Command[] = [
  ...PAGES.map((p): Command => ({ id: `page-${p.id}`, label: `Go to ${p.label}`, page: p.id, keys: `Shift+${p.key}`, words: "page open switch" })),
  { id: "play", label: "Play or pause", keys: "Space", words: "start stop preview" },
  { id: "split", label: "Split at the playhead", keys: "S", words: "cut razor blade" },
  { id: "title", label: "Add a title at the playhead", keys: "T", words: "text caption heading" },
  { id: "dissolve", label: "Add or remove a dissolve at the nearest cut", keys: "D", words: "transition crossfade fade" },
  { id: "audio-crossfade", label: "Add or remove a sound crossfade at the nearest audio cut", keys: "Shift+D", words: "audio music fade blend click pop smooth" },
  { id: "match", label: "Match frame", keys: "F", words: "source find original" },
  { id: "roll-earlier", label: "Roll the cut near the playhead a frame earlier", keys: "Ctrl+←", words: "trim edit point move cut left roll" },
  { id: "roll-later", label: "Roll the cut near the playhead a frame later", keys: "Ctrl+→", words: "trim edit point move cut right roll" },
  { id: "link", label: "Link or unlink the selected clips", keys: "Ctrl+L", words: "group sync together attach join audio video" },
  { id: "mute-clip", label: "Mute or unmute the selected clips' sound", keys: "Alt+M", words: "silence quiet sound off audio volume" },
  { id: "fade-in", label: "Fade in up to the playhead", keys: "Alt+I", words: "fade from black sound ease start" },
  { id: "fade-out", label: "Fade out from the playhead", keys: "Alt+O", words: "fade to black sound ease end ending" },
  { id: "join", label: "Join a cut back into one clip", keys: "Alt+J", words: "through edit heal merge unsplit glue combine split undo" },
  { id: "freeze", label: "Freeze the frame at the playhead", keys: "Shift+F", words: "still hold pause image" },
  { id: "detach", label: "Detach the selected clips' sound", keys: "Ctrl+Shift+L", words: "audio separate unlink" },
  { id: "loop", label: "Loop the selection or the timeline", keys: "Ctrl+/", words: "repeat cycle" },
  { id: "fullscreen", label: "Program viewer full screen", keys: "Ctrl+F", words: "maximise maximize big" },
  { id: "marker", label: "Add a marker at the playhead", keys: "M", words: "bookmark chapter note" },
  { id: "range-marker", label: "Add a range marker between In and Out", keys: "Shift+Alt+M", words: "region section scene span chapter bookmark note review" },
  { id: "split-markers", label: "Split every clip at the markers", keys: "Ctrl+Alt+M", words: "cut chop scenes chapters sections razor blade all" },
  { id: "beats", label: "Mark the beats of the selected music", keys: "B", words: "rhythm tempo bpm sync" },
  { id: "next-marker", label: "Go to the next marker", keys: "Shift+M", words: "jump" },
  { id: "prev-marker", label: "Go to the previous marker", keys: "Ctrl+Shift+M", words: "jump back" },
  { id: "next-edit", label: "Go to the next edit point", keys: "↓", words: "cut jump clip" },
  { id: "prev-edit", label: "Go to the previous edit point", keys: "↑", words: "cut jump clip back" },
  { id: "trim-start", label: "Ripple trim the clip's start to the playhead", keys: "Q", words: "cut head shorten" },
  { id: "trim-end", label: "Ripple trim the clip's end to the playhead", keys: "W", words: "cut tail shorten" },
  { id: "extend", label: "Extend the selected clip's nearer edge to the playhead", keys: "E", words: "trim stretch reach lengthen shorten edge edit" },
  { id: "in", label: "Mark In at the playhead", keys: "I", words: "range start" },
  { id: "out", label: "Mark Out at the playhead", keys: "O", words: "range end" },
  { id: "mark-clip", label: "Mark In and Out around the selected clip", keys: "X", words: "range clip select export lift extract" },
  { id: "clear-in", label: "Clear the In mark", keys: "Shift+I", words: "range remove" },
  { id: "clear-out", label: "Clear the Out mark", keys: "Shift+O", words: "range remove" },
  { id: "lift", label: "Lift between In and Out (leave a gap)", keys: ";", words: "remove range delete" },
  { id: "extract", label: "Extract between In and Out (close the gap)", keys: "'", words: "remove range ripple delete" },
  { id: "insert-space", label: "Insert space between In and Out (or a second at the playhead)", keys: "Shift+Alt+I", words: "gap room make push later open add time blank empty" },
  { id: "keep-in-out", label: "Keep only between In and Out (remove the rest)", keys: "Ctrl+'", words: "crop trim timeline range keep cut outside delete rest" },
  { id: "keep-ranges", label: "Keep only the range markers (remove the rest)", keys: "Ctrl+Shift+'", words: "selects assemble good parts best takes keep cut outside" },
  { id: "select-all", label: "Select every clip", keys: "Ctrl+A", words: "all" },
  { id: "select-in-out", label: "Select every clip between In and Out", keys: "Ctrl+Alt+A", words: "range marked region inside choose pick" },
  { id: "select-forward", label: "Select every clip from the playhead on", keys: "Ctrl+Shift+A", words: "forward rest after make room track select" },
  { id: "select-backward", label: "Select every clip before the playhead", keys: "Ctrl+Shift+Alt+A", words: "backward before earlier" },
  { id: "select-same", label: "Select every clip from the same file", keys: "Alt+A", words: "media source footage take matching all uses" },
  { id: "track-up", label: "Move the selected clips to the track above", keys: "Ctrl+↑", words: "layer up raise higher overlay lane" },
  { id: "track-down", label: "Move the selected clips to the track below", keys: "Ctrl+↓", words: "layer down lower lane" },
  { id: "swap-earlier", label: "Swap the selected clip with the one before", keys: "Alt+[", words: "move reorder shuffle order earlier left" },
  { id: "swap-later", label: "Swap the selected clip with the one after", keys: "Alt+]", words: "move reorder shuffle order later right" },
  { id: "nudge-left", label: "Nudge the selected clips a frame left", keys: "Alt+,", words: "move shift earlier frame step" },
  { id: "gain-up", label: "Raise the selected clips' volume by 1 dB", keys: "Alt+↑", words: "louder volume gain level audio sound up" },
  { id: "gain-down", label: "Lower the selected clips' volume by 1 dB", keys: "Alt+↓", words: "quieter softer volume gain level audio sound down" },
  { id: "nudge-right", label: "Nudge the selected clips a frame right", keys: "Alt+.", words: "move shift later frame step" },
  { id: "find-clip", label: "Find a clip on the timeline", keys: "Ctrl+Shift+F", words: "search name file title jump locate" },
  { id: "preferences", label: "Preferences: privacy, updates, storage", keys: "Ctrl+,", words: "settings options privacy crash reports update version storage about" },
  { id: "go-to-time", label: "Go to a time", keys: "Ctrl+G", words: "jump timecode seek playhead position" },
  { id: "clip-duration", label: "Change the selected clip's duration", keys: "Ctrl+R", words: "length speed time fit seconds long short stretch" },
  { id: "rename-clip", label: "Rename the selected clips", keys: "F2", words: "name label title clip" },
  { id: "copy", label: "Copy the selected clips", keys: "Ctrl+C" },
  { id: "paste", label: "Paste clips at the playhead", keys: "Ctrl+V" },
  { id: "paste-insert", label: "Paste insert: paste at the playhead and push the rest later", keys: "Ctrl+Shift+V", words: "insert ripple make room push" },
  { id: "paste-attrs", label: "Paste attributes onto the selected clips", keys: "Ctrl+Alt+V", words: "effects colour motion audio settings" },
  { id: "remove-attrs", label: "Remove attributes from the selected clips", keys: "Ctrl+Shift+X", words: "reset clear effects colour motion audio settings default undo look" },
  { id: "soften-cuts", label: "Soften the sound cuts (short fades so cuts do not click)", keys: "Shift+Alt+F", words: "click pop declick fade audio smooth micro edges" },
  { id: "repeat-clip", label: "Repeat the selected clip up to the Out point or the playhead", keys: "Alt+R", words: "loop fill tile copy again cycle background extend" },
  { id: "duplicate", label: "Duplicate the selected clip", keys: "Ctrl+D", words: "copy clone" },
  { id: "compound", label: "Make a compound clip", keys: "Alt+G", words: "group nest nested" },
  { id: "break-compound", label: "Break the compound clip apart", keys: "Shift+Alt+G", words: "ungroup unnest" },
  { id: "zoom-selection", label: "Zoom the timeline to the selected clips", keys: "Shift+\\", words: "fit zoom in selection range in out frame show" },
  { id: "magnetic", label: "Magnetic timeline on or off", keys: "N", words: "ripple snap gaps" },
  { id: "snapping", label: "Snapping on or off", keys: "Alt+N", words: "snap stick magnet align edges free" },
  { id: "undo", label: "Undo", keys: "Ctrl+Z", words: "back revert" },
  { id: "redo", label: "Redo", keys: "Ctrl+Shift+Z", words: "again" },
  { id: "import", label: "Import media", keys: "Ctrl+I", words: "add files open video photo music" },
  { id: "scrub", label: "Audio scrubbing on or off", keys: "Shift+S", words: "hear sound drag playhead" },
  { id: "find-replace", label: "Find and replace in titles and captions", keys: "Ctrl+H", words: "search text fix typo rename subtitle" },
  { id: "enable", label: "Switch the selected clips off or on", keys: "Shift+E", words: "disable enable hide mute skip try" },
  { id: "copy-frame", label: "Copy the frame at the playhead as a picture", keys: "Ctrl+Shift+C", words: "screenshot snapshot still image clipboard png" },
  { id: "save", label: "Save now", keys: "Ctrl+S", words: "store write keep" },
  { id: "save-version", label: "Save a version to go back to later", keys: "Ctrl+Shift+S", words: "snapshot history restore backup checkpoint revert" },
  { id: "shortcuts", label: "Keyboard shortcuts", keys: "?", words: "help keys list" },
];

/** Commands matching `query` (every word somewhere in the label or its other names), best first. */
export function searchCommands(query: string, list: readonly Command[] = COMMANDS): Command[] {
  const words = query.toLowerCase().split(/\s+/).filter(Boolean);
  if (words.length === 0) return [...list];
  const scored: { cmd: Command; score: number; i: number }[] = [];
  list.forEach((cmd, i) => {
    const label = cmd.label.toLowerCase();
    const all = `${label} ${(cmd.words ?? "").toLowerCase()} ${(cmd.keys ?? "").toLowerCase()}`;
    if (!words.every((w) => all.includes(w))) return;
    const labelWords = label.split(/[^a-z0-9']+/);
    let score = 0;
    for (const w of words) {
      if (label.startsWith(w)) score += 4;
      else if (labelWords.some((lw) => lw.startsWith(w))) score += 3;
      else if (label.includes(w)) score += 2;
      else score += 1;
    }
    scored.push({ cmd, score, i });
  });
  return scored.sort((a, b) => b.score - a.score || a.i - b.i).map((s) => s.cmd);
}

/** Whether the command palette is open. */
export const usePalette = create<{ open: boolean; set: (open: boolean) => void }>((set) => ({
  open: false,
  set: (open) => set({ open }),
}));
