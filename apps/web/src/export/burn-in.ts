import { secondsToFlicks, type ClipView, type ProjectView, type TitleStyle } from "@framewright/engine-wasm";
import { timelineEnd } from "../player/resolve";

/**
 * Burned-in timecode for review copies: the timeline's timecode (and the
 * file's name, when given) drawn at the bottom of every frame of an export,
 * so whoever reviews it can say exactly which frame a note is about. Added to
 * the exported view only; the project is not changed.
 */

export const BURN_IN_TRACK = "__burn_in";

export function burnInStyle(label: string): TitleStyle {
  const text = label.trim() ? `${label.trim()}   {timecode}` : "{timecode}";
  return { text, size: 34, color: "#ffffff", x: 500, y: 945, backdrop: true, font: "mono", weight: 600, align: "center", outline: 0, shadow: 0, animation: "none" };
}

/** The view with a top video track holding one timecode title over the whole timeline. */
export function burnInView(view: ProjectView, label = ""): ProjectView {
  const end = timelineEnd(view);
  if (!(end > 0)) return view;
  const clip: ClipView = {
    id: `${BURN_IN_TRACK}_clip`,
    media: "",
    start: 0,
    sourceIn: 0,
    duration: secondsToFlicks(end),
    opacity: 1000,
    blend: "normal",
    volumeMb: 0,
    fadeIn: 0,
    fadeOut: 0,
    dissolve: 0,
    title: burnInStyle(label),
  };
  return { ...view, tracks: [...view.tracks, { id: BURN_IN_TRACK, kind: "video", name: "Timecode", clips: [clip] }] };
}
