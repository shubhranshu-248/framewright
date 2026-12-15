import type { ClipFrame, ProjectView } from "@framewright/engine-wasm";
import { useProject } from "./project";
import { useSelection } from "./selection";

/** No corners, border or shadow. */
export const PLAIN_FRAME: ClipFrame = { radius: 0, border: 0, borderColor: "#ffffff", shadow: 0 };

/** Ready-made frames for picture-in-picture, cards and camera bubbles. */
export const FRAME_PRESETS: { id: string; label: string; frame: ClipFrame }[] = [
  { id: "plain", label: "Plain", frame: PLAIN_FRAME },
  { id: "rounded", label: "Rounded corners", frame: { radius: 160, border: 0, borderColor: "#ffffff", shadow: 0 } },
  { id: "card", label: "Card: rounded with a shadow", frame: { radius: 120, border: 0, borderColor: "#ffffff", shadow: 600 } },
  { id: "outline", label: "White outline", frame: { radius: 80, border: 20, borderColor: "#ffffff", shadow: 300 } },
  { id: "bubble", label: "Camera bubble: round with a border", frame: { radius: 1000, border: 30, borderColor: "#ffffff", shadow: 500 } },
];

/** The preset a frame matches, or "custom". */
export function presetOf(frame: ClipFrame | undefined): string {
  const f = frame ?? PLAIN_FRAME;
  const hit = FRAME_PRESETS.find(
    (p) => p.frame.radius === f.radius && p.frame.border === f.border && p.frame.shadow === f.shadow && (f.border === 0 || p.frame.borderColor === f.borderColor.toLowerCase()),
  );
  return hit?.id ?? "custom";
}

/** The clips a frame goes on: the selected video clips (not titles or adjustment layers), else just `clipId`. */
export function frameTargets(view: ProjectView, clipId: string, selected: readonly string[]): string[] {
  const pick = new Set([...selected, clipId]);
  return view.tracks
    .filter((t) => t.kind === "video")
    .flatMap((t) => t.clips)
    .filter((c) => pick.has(c.id) && !c.title && !c.adjustment)
    .map((c) => c.id);
}

/** Put `frame` on the selected video clips (or `clipId`); one undo step. */
export function applyFrame(clipId: string, frame: ClipFrame): void {
  const { session } = useProject.getState();
  const view = session?.view();
  if (!session || !view) return;
  const ids = frameTargets(view, clipId, useSelection.getState().clips);
  const plain = frame.radius === 0 && frame.border === 0 && frame.shadow === 0;
  try {
    const n = session.setClipFrames(ids, frame, plain ? "Remove frame" : "Frame");
    if (n > 1) useProject.setState({ notice: `${plain ? "Removed the frame from" : "Framed"} ${n} clips` });
  } catch (e) {
    useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
  }
}

/** Fill the frame around the selected video clips (or `clipId`) with a blurred copy of the picture, or not; one undo step. */
export function setBlurFill(clipId: string, on: boolean): void {
  const { session } = useProject.getState();
  const view = session?.view();
  if (!session || !view) return;
  const ids = frameTargets(view, clipId, useSelection.getState().clips);
  try {
    const n = session.setClipsBlurFill(ids, on, on ? "Blurred background" : "No blurred background");
    if (n > 1) useProject.setState({ notice: `${on ? "Filled the background of" : "Removed the blurred background from"} ${n} clips` });
  } catch (e) {
    useProject.setState({ notice: `Could not do that: ${e instanceof Error ? e.message : String(e)}` });
  }
}
