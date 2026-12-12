import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { usePlayback } from "../player/playback-store";
import { speedOf } from "../player/resolve";
import { useProject } from "./project";
import { useSelection } from "./selection";
import { useSource } from "./source";

export interface Match {
  media: string;
  /** Seconds into the file. */
  at: number;
  markIn: number;
  markOut: number;
}

/**
 * The media frame under timeline time `t`: from the selected clip when the
 * playhead is on it, else the top-most video clip there, else the top-most
 * audio clip. In and Out are the part of the file the clip uses. Titles,
 * stills, freeze frames and reversed clips have nothing to match.
 */
export function matchFor(view: ProjectView, t: number, selected: string | null): Match | null {
  const files = new Map(view.media.filter((m) => !m.still).map((m) => [m.id, m]));
  const under = [...view.tracks]
    .reverse()
    .sort((a, b) => (a.kind === b.kind ? 0 : a.kind === "video" ? -1 : 1))
    .filter((tr) => !tr.hidden)
    .flatMap((tr) =>
      tr.clips.filter((c) => {
        const start = flicksToSeconds(c.start);
        return t >= start && t < start + flicksToSeconds(c.duration) && files.has(c.media) && !c.title && !c.adjustment && !c.freeze && !c.reversed;
      }),
    );
  const c = under.find((u) => u.id === selected) ?? under[0];
  if (!c) return null;
  const speed = speedOf(c);
  const markIn = flicksToSeconds(c.sourceIn);
  const markOut = Math.min(flicksToSeconds(files.get(c.media)!.duration), markIn + flicksToSeconds(c.duration) * speed);
  const at = Math.min(markOut, markIn + (t - flicksToSeconds(c.start)) * speed);
  return { media: c.media, at, markIn, markOut };
}

/** F: show the source of the clip under the playhead at the same frame. */
export function matchFrameAtPlayhead(): boolean {
  const view = useProject.getState().session?.view();
  if (!view) return false;
  const m = matchFor(view, usePlayback.getState().t, useSelection.getState().clip);
  if (!m) {
    useProject.setState({ notice: "No media clip under the playhead to match" });
    return false;
  }
  useSource.getState().match(m.media, m.at, m.markIn, m.markOut);
  const name = view.media.find((x) => x.id === m.media)?.name ?? "the file";
  useProject.setState({ notice: `Match frame: ${name} in the source viewer, In and Out set to the clip` });
  return true;
}
