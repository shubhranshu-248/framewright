import { IMPORT_EVENT, pastedFiles } from "../state/paste-import";
import { saveNow, useProject } from "../state/project";
import { hasOwnSound } from "../player/sound";
import { useMagnetic } from "../state/magnetic";
import { useSnapping } from "../state/snapping";
import { editPoints, nextEditPoint } from "../timeline/edit-points";
import { player, usePlayback } from "../player/playback-store";
import { nextShuttleRate } from "../player/player";
import { useSelection } from "../state/selection";
import { clipsBetween, clipsFrom } from "../state/select-forward";
import { nudgeSelected } from "../state/nudge";
import { FLICKS_PER_SECOND, secondsToFlicks } from "@framewright/engine-wasm";

/**
 * Split at the playhead (S, Ctrl/Cmd+B): the selected clip when the playhead
 * is inside it, otherwise every clip under the playhead, as one undo step.
 */
export function splitAtPlayhead(): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const at = secondsToFlicks(usePlayback.getState().t);
  const locked = new Set(session.view().tracks.filter((t) => t.locked).map((t) => t.id));
  const under = session.clipsAt(at).filter((u) => !locked.has(u.track));
  const selected = useSelection.getState().clip;
  const targets = under.some((u) => u.clip === selected) ? under.filter((u) => u.clip === selected) : under;
  // One undo step however many tracks the playhead crosses.
  if (targets.length) session.splitClips(targets.map((u) => u.clip), at);
  useProject.setState({ notice: targets.length ? `Split ${targets.length} clip${targets.length > 1 ? "s" : ""}` : "No clip under the playhead" });
  return targets.length;
}

/** Length of a dissolve added with D. */
export const DEFAULT_DISSOLVE_SECS = 1;

/**
 * D: add a one-second dissolve at the video cut nearest the playhead (within
 * a second), or take it away if that cut already has one. A cut is where a
 * clip starts exactly where the one before it on the same track ends.
 */
export function toggleDissolveAtPlayhead(): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const view = session.view();
  const at = secondsToFlicks(usePlayback.getState().t);
  let best: { id: string; dist: number; dissolve: number; duration: number } | null = null;
  for (const track of view.tracks) {
    if (track.kind !== "video") continue;
    track.clips.forEach((c, i) => {
      const prev = track.clips[i - 1];
      if (!prev || prev.start + prev.duration !== c.start) return;
      const dist = Math.abs(c.start - at);
      if (dist <= secondsToFlicks(1) && (!best || dist < best.dist)) best = { id: c.id, dist, dissolve: c.dissolve ?? 0, duration: c.duration };
    });
  }
  const hit = best as { id: string; dissolve: number; duration: number } | null;
  if (!hit) {
    useProject.setState({ notice: "No cut between two clips near the playhead" });
    return false;
  }
  const length = hit.dissolve > 0 ? 0 : Math.min(secondsToFlicks(DEFAULT_DISSOLVE_SECS), hit.duration);
  session.setClipDissolve(hit.id, length);
  useProject.setState({ notice: length ? "Added a 1 second dissolve" : "Removed the dissolve" });
  return true;
}

/**
 * Q / W: ripple trim the start or end of a clip to the playhead and close
 * up the track behind it. Uses the selected clip when the playhead is inside
 * it, otherwise the clip under the playhead on the topmost track.
 */
export function rippleToPlayhead(edge: "head" | "tail"): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const at = secondsToFlicks(usePlayback.getState().t);
  const view = session.view();
  const selected = useSelection.getState().clip;
  const under = view.tracks.flatMap((t) => t.clips.filter((c) => c.start < at && at < c.start + c.duration));
  const c = under.find((u) => u.id === selected) ?? under[0];
  if (!c) {
    useProject.setState({ notice: "No clip under the playhead" });
    return false;
  }
  const delta = edge === "head" ? at - c.start : at - (c.start + c.duration);
  session.rippleTrim(c.id, edge, delta);
  if (edge === "head") void player()?.seek(c.start / FLICKS_PER_SECOND);
  useProject.setState({ notice: edge === "head" ? "Ripple trimmed the start" : "Ripple trimmed the end" });
  return true;
}

/** Seconds a freeze frame holds by default. */
export const FREEZE_SECS = 2;

/**
 * Hold the picture under the playhead for two seconds (Shift+F): the
 * selected clip if the playhead is on it, else the top video clip there.
 */
export function freezeAtPlayhead(): boolean {
  const session = useProject.getState().session;
  if (!session) return false;
  const at = secondsToFlicks(usePlayback.getState().t);
  const view = session.view();
  const selected = useSelection.getState().clip;
  const under = view.tracks
    .filter((t) => t.kind === "video")
    .flatMap((t) => t.clips.filter((c) => !c.title && !c.adjustment && !c.freeze && c.start <= at && at < c.start + c.duration));
  const c = under.find((u) => u.id === selected) ?? under[0];
  if (!c) {
    useProject.setState({ notice: "No video clip under the playhead to freeze" });
    return false;
  }
  try {
    const id = session.freezeFrame(c.id, at, secondsToFlicks(FREEZE_SECS));
    useSelection.getState().select(id);
    useProject.setState({ notice: `Froze the frame for ${FREEZE_SECS} s; trim the still to change how long it holds` });
    return true;
  } catch (err) {
    useProject.setState({ notice: err instanceof Error ? err.message : String(err) });
    return false;
  }
}

/** Detach the sound of the selected video clips (Ctrl+Shift+L), one undo step each. */
export function detachSelectedAudio(): number {
  const session = useProject.getState().session;
  if (!session) return 0;
  const view = session.view();
  const sel = useSelection.getState();
  const ids = sel.clips.length ? sel.clips : sel.clip ? [sel.clip] : [];
  const sound = hasOwnSound(view);
  const clips = view.tracks
    .filter((t) => t.kind === "video")
    .flatMap((t) => t.clips)
    .filter((c) => ids.includes(c.id) && sound(c));
  if (!clips.length) {
    useProject.setState({ notice: "Select a video clip with sound to detach it" });
    return 0;
  }
  try {
    for (const c of clips) session.detachAudio(c.id);
    useProject.setState({ notice: `Detached the sound of ${clips.length} clip${clips.length === 1 ? "" : "s"}` });
  } catch (err) {
    useProject.setState({ notice: err instanceof Error ? err.message : String(err) });
  }
  return clips.length;
}

function isTyping(el: EventTarget | null): boolean {
  const e = el as HTMLElement | null;
  return !!e && (e.isContentEditable || e.tagName === "INPUT" || e.tagName === "TEXTAREA" || e.tagName === "SELECT");
}

/** Space play/pause; J/K/L shuttle; S or Ctrl/Cmd+B split; Ctrl/Cmd+Z undo, Ctrl/Cmd+Shift+Z or Ctrl+Y redo. */
export function installEditShortcuts(target: Window = window): () => void {
  const onKey = (e: KeyboardEvent) => {
    // Space plays and pauses, as in every editor.
    if (e.code === "Space" && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)) {
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === "BUTTON") return; // let the focused button handle it
      const p = player();
      if (p) {
        e.preventDefault();
        p.toggle();
      }
      return;
    }
    const key = e.key.toLowerCase();
    const plain = !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    if (plain && (key === "j" || key === "k" || key === "l") && !isTyping(e.target)) {
      const p = player();
      if (p) {
        e.preventDefault();
        p.shuttle(nextShuttleRate(p.rate, key));
      }
      return;
    }
    const plainS = key === "s" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey;
    const ctrlB = key === "b" && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey;
    if (key === "n" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      const m = useMagnetic.getState();
      m.set(!m.on);
      useProject.setState({ notice: m.on ? "Free timeline: clips move anywhere and leave gaps" : "Magnetic timeline: clips insert and close gaps" });
      return;
    }
    // Shift+\ (|): zoom the timeline to the selected clips, or to In..Out.
    if ((e.key === "|" || (e.key === "\\" && e.shiftKey)) && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/zoom-selection").then((m) => m.zoomToSelection());
      return;
    }
    // Alt+N: snapping on or off (the physical N key: Alt turns letters into symbols on a Mac).
    if (e.code === "KeyN" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !isTyping(e.target)) {
      e.preventDefault();
      const on = useSnapping.getState().toggle();
      useProject.setState({ notice: on ? "Snapping on: clips stick to the playhead, markers and other clips" : "Snapping off: clips land on any frame" });
      return;
    }
    if (key === "s" && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target)) {
      e.preventDefault();
      void import("../state/scrub").then((m) => {
        const on = m.useScrub.getState().toggle();
        useProject.setState({ notice: on ? "Audio scrubbing on: hear the sound as you drag the playhead" : "Audio scrubbing off" });
      });
      return;
    }
    if (key === "t" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../pages/edit/Timeline").then((m) => m.addTitleAtPlayhead());
      return;
    }
    if (key === "b" && !e.ctrlKey && !e.metaKey && !e.altKey && !e.shiftKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/beats").then((m) => m.markBeatsOfSelected());
      return;
    }
    if (key === "m" && !e.altKey && !isTyping(e.target) && useProject.getState().session) {
      if (plain) {
        e.preventDefault();
        void import("../state/markers").then((m) => m.addMarkerAtPlayhead());
        return;
      }
      if (e.shiftKey) {
        e.preventDefault();
        const dir = e.ctrlKey || e.metaKey ? -1 : 1;
        void import("../state/markers").then((m) => m.jumpToMarker(dir));
        return;
      }
    }
    // Ctrl+← / Ctrl+→: roll the cut near the playhead a frame (Shift: ten).
    if ((e.key === "ArrowLeft" || e.key === "ArrowRight") && (e.ctrlKey || e.metaKey) && !e.altKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      const frames = (e.key === "ArrowLeft" ? -1 : 1) * (e.shiftKey ? 10 : 1);
      void import("../state/roll-cut").then((m) => m.rollCut(frames));
      return;
    }
    // Shift+Alt+F: short fades at the sound cuts (selected clips, or all) so they do not click.
    if (e.code === "KeyF" && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/soften-cuts").then((m) => m.softenCuts());
      return;
    }
    // Alt+R: repeat the selected clip up to the Out point, the playhead or the end.
    if (e.code === "KeyR" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/repeat-clip").then((m) => m.repeatSelectedClip());
      return;
    }
    // Ctrl+Alt+M: split every clip at the markers.
    if (e.code === "KeyM" && e.altKey && (e.ctrlKey || e.metaKey) && !e.shiftKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/markers").then((m) => m.splitAtMarkers());
      return;
    }
    // Shift+Alt+M: a range marker over In..Out.
    if (e.code === "KeyM" && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/markers").then((m) => m.addRangeMarkerFromInOut());
      return;
    }
    // Alt+M: mute the selected clips' sound, or unmute it.
    if (e.code === "KeyM" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/clip-mute").then((m) => m.toggleClipsMuted());
      return;
    }
    // Alt+I / Alt+O: fade in up to the playhead, or out from it.
    if ((e.code === "KeyI" || e.code === "KeyO") && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      const side = e.code === "KeyI" ? "in" : "out";
      void import("../state/fade-to-playhead").then((m) => m.fadeToPlayhead(side));
      return;
    }
    if (e.code === "KeyJ" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/join-clips").then((m) => m.joinThroughEdit());
      return;
    }
    const bracket = e.code === "BracketLeft" || e.key === "[" ? -1 : e.code === "BracketRight" || e.key === "]" ? 1 : 0;
    if (bracket && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/swap-clips").then((m) => m.swapSelected(bracket as -1 | 1));
      return;
    }
    if (key === "x" && plain && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/mark-clip").then((m) => m.markClip());
      return;
    }
    if ((key === "i" || key === "o") && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/timeline-range").then((m) => m.markAtPlayhead(key === "i" ? "in" : "out", e.shiftKey));
      return;
    }
    // Shift+Alt+I: insert space at In..Out (or a second at the playhead).
    if (e.code === "KeyI" && e.altKey && e.shiftKey && !e.ctrlKey && !e.metaKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/insert-space").then((m) => m.insertSpace());
      return;
    }
    // Ctrl+' keeps only In..Out; Ctrl+Shift+' keeps only the range markers.
    if ((e.code === "Quote" || e.key === "'" || e.key === '"') && (e.ctrlKey || e.metaKey) && !e.altKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      const shift = e.shiftKey;
      void import("../state/keep-ranges").then((m) => (shift ? m.keepRangeMarkers() : m.keepInOut()));
      return;
    }
    if ((e.key === ";" || e.key === "'") && plain && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/timeline-range").then((m) => m.removeMarkedRange(e.key === "'"));
      return;
    }
    if (e.code === "KeyA" && e.altKey && !e.ctrlKey && !e.metaKey && !e.shiftKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/select-same").then((m) => m.selectSameFile());
      return;
    }
    // Ctrl+↑ / Ctrl+↓: move the selected clips to the track above or below.
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && (e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      const dir = e.key === "ArrowUp" ? -1 : 1;
      void import("../state/move-track").then((m) => m.moveSelectedToTrack(dir));
      return;
    }
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && e.altKey && !e.ctrlKey && !e.metaKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      const step = (e.shiftKey ? 3 : 1) * (e.key === "ArrowUp" ? 1 : -1);
      void import("../state/clip-gain").then((m) => m.nudgeSelectedGain(step));
      return;
    }
    if ((e.key === "ArrowUp" || e.key === "ArrowDown") && plain && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      const p = player();
      const points = editPoints(useProject.getState().session!.view());
      const at = nextEditPoint(points, usePlayback.getState().t, e.key === "ArrowDown" ? 1 : -1);
      if (at !== null) p?.seek(at);
      return;
    }
    if ((key === "q" || key === "w") && plain && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      rippleToPlayhead(key === "q" ? "head" : "tail");
      return;
    }
    if (key === "f" && plain && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/match-frame").then((m) => m.matchFrameAtPlayhead());
      return;
    }
    if (key === "e" && plain && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/extend-edit").then((m) => m.extendToPlayhead());
      return;
    }
    if (key === "e" && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/clip-enable").then((m) => m.toggleClipsEnabled());
      return;
    }
    if (key === "f" && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      freezeAtPlayhead();
      return;
    }
    if (e.code === "KeyG" && e.altKey && !e.ctrlKey && !e.metaKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      const shift = e.shiftKey;
      void import("../state/compound").then((m) => (shift ? m.breakSelectedCompound() : m.makeCompoundFromSelection()));
      return;
    }
    if (e.key === "Escape" && plain && !e.defaultPrevented && !isTyping(e.target) && escClosesCompound()) {
      e.preventDefault();
      void import("../state/compound").then((m) => m.closeCompound());
      return;
    }
    // Shift+D: crossfade at the nearest cut on an audio track.
    if (e.code === "KeyD" && e.shiftKey && !e.ctrlKey && !e.metaKey && !e.altKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/audio-crossfade").then((m) => m.toggleAudioCrossfade());
      return;
    }
    if (key === "d" && plain && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      toggleDissolveAtPlayhead();
      return;
    }
    if ((plainS || ctrlB) && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      splitAtPlayhead();
      return;
    }
    // Ctrl+Shift+V: paste insert, pushing the rest of the edit later.
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && !e.altKey && e.code === "KeyV" && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/clipboard").then((m) => m.pasteInsertAtPlayhead());
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.altKey && !e.shiftKey && e.code === "KeyV" && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("./PasteAttributes").then((m) => m.openPasteAttributes());
      return;
    }
    // Ctrl+Alt+A: select every clip between In and Out.
    if ((e.ctrlKey || e.metaKey) && e.altKey && !e.shiftKey && e.code === "KeyA" && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/timeline-range").then((m) => {
        const r = m.markedRange(m.useTimelineRange.getState());
        if (!r) {
          useProject.setState({ notice: "Mark an In (I) and an Out (O) on the timeline first" });
          return;
        }
        const ids = clipsBetween(useProject.getState().session!.view(), r[0], r[1]);
        useSelection.getState().selectMany(ids);
        useProject.setState({ notice: `Selected ${ids.length} clip${ids.length === 1 ? "" : "s"} between In and Out` });
      });
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.code === "KeyA" && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      const back = e.altKey;
      const ids = clipsFrom(useProject.getState().session!.view(), usePlayback.getState().t, back);
      useSelection.getState().selectMany(ids);
      useProject.setState({ notice: `Selected ${ids.length} clip${ids.length === 1 ? "" : "s"} ${back ? "before" : "from"} the playhead${ids.length ? (back ? "" : ": drag one to move them all") : ""}` });
      return;
    }
    // Alt+, / Alt+. nudge the selected clips a frame left or right (Shift: ten frames).
    const nudgeKey = e.code === "Comma" || e.key === "," ? -1 : e.code === "Period" || e.key === "." ? 1 : 0;
    if (nudgeKey && e.altKey && !e.ctrlKey && !e.metaKey && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      nudgeSelected(nudgeKey, e.shiftKey);
      return;
    }
    // Ctrl+S saves now (rather than the browser saving the page); Ctrl+Shift+S keeps a version.
    if ((e.ctrlKey || e.metaKey) && !e.altKey && e.code === "KeyS" && useProject.getState().session) {
      e.preventDefault();
      if (e.shiftKey) void import("../state/versions").then((m) => m.saveVersion());
      else void saveNow().then(() => useProject.setState({ notice: "Saved. Framewright also saves every change on its own." }));
      return;
    }
    if (!(e.ctrlKey || e.metaKey) || e.altKey || isTyping(e.target)) return;
    if (!e.shiftKey && key === "/") {
      e.preventDefault();
      void import("../state/loop").then((m) => {
        m.useLoop.getState().toggle();
        useProject.setState({ notice: m.useLoop.getState().on ? "Loop on: plays the selected clips, or the whole timeline, round and round" : "Loop off" });
      });
      return;
    }
    if (!e.shiftKey && key === "f") {
      e.preventDefault();
      void import("../state/loop").then((m) => m.toggleViewerFullscreen());
      return;
    }
    if (!e.shiftKey && key === "a" && useProject.getState().session) {
      e.preventDefault();
      const ids = useProject.getState().session!.view().tracks.flatMap((t) => t.clips.map((c) => c.id));
      useSelection.getState().selectMany(ids);
      useProject.setState({ notice: `Selected ${ids.length} clip${ids.length === 1 ? "" : "s"}` });
      return;
    }
    if (e.shiftKey && key === "x" && useProject.getState().session) {
      e.preventDefault();
      void import("./PasteAttributes").then((m) => m.openRemoveAttributes());
      return;
    }
    if (e.shiftKey && key === "l" && useProject.getState().session) {
      e.preventDefault();
      detachSelectedAudio();
      return;
    }
    // Ctrl+L: link the selected clips, or unlink them.
    if (!e.shiftKey && !e.altKey && key === "l" && !isTyping(e.target) && useProject.getState().session) {
      e.preventDefault();
      void import("../state/link").then((m) => m.toggleLinkSelected());
      return;
    }
    if (!e.shiftKey && key === "v" && useProject.getState().session) {
      // The paste event decides: files (a screenshot, files from Explorer)
      // are imported, anything else pastes the copied clips. Should no paste
      // event come, the clips are pasted anyway.
      pasteWaiting = window.setTimeout(() => {
        pasteWaiting = 0;
        void import("../state/clipboard").then((m) => m.pasteAtPlayhead());
      }, 120);
      return;
    }
    if (!e.shiftKey && key === "i" && useProject.getState().session) {
      e.preventDefault();
      window.dispatchEvent(new Event(IMPORT_EVENT));
      return;
    }
    if (e.shiftKey && key === "c" && useProject.getState().session) {
      e.preventDefault();
      void import("../state/frame-still").then((m) => m.copyFrame());
      return;
    }
    if (!e.shiftKey && (key === "c" || key === "d") && useProject.getState().session) {
      // Leave copying selected page text alone.
      if (key === "c" && window.getSelection()?.toString()) return;
      e.preventDefault();
      void import("../state/clipboard").then((m) => (key === "c" ? m.copySelected() : m.duplicateSelected()));
      return;
    }
    const redo = (key === "z" && e.shiftKey) || (key === "y" && !e.shiftKey);
    const undo = key === "z" && !e.shiftKey;
    if (!undo && !redo) return;
    const session = useProject.getState().session;
    if (!session) return;
    e.preventDefault();
    const label = redo ? session.redo() : session.undo();
    useProject.setState({ notice: label ? `${redo ? "Redo" : "Undo"}: ${label}` : `Nothing to ${redo ? "redo" : "undo"}` });
  };
  let pasteWaiting = 0;
  const onPaste = (e: ClipboardEvent) => {
    if (isTyping(e.target) || !useProject.getState().session) return;
    window.clearTimeout(pasteWaiting);
    pasteWaiting = 0;
    const files = pastedFiles(e.clipboardData);
    e.preventDefault();
    if (files.length > 0) {
      void import("../state/import").then((m) => m.importFiles(files));
      return;
    }
    void import("../state/clipboard").then((m) => m.pasteAtPlayhead());
  };
  target.addEventListener("keydown", onKey);
  target.addEventListener("paste", onPaste);
  return () => {
    target.removeEventListener("keydown", onKey);
    target.removeEventListener("paste", onPaste);
    window.clearTimeout(pasteWaiting);
  };
}

/** Esc backs out of an open compound clip, but never closes a timeline of its own. */
function escClosesCompound(): boolean {
  const view = useProject.getState().session?.view();
  if (!view?.focus) return false;
  const first = view.focus.path[0]?.id;
  const base = first && view.sequences?.some((s) => s.id === first && s.timeline) ? 1 : 0;
  return view.focus.path.length > base;
}
