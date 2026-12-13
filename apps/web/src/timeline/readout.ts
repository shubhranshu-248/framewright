import { timecode } from "../player/resolve";

/** "+1:12" style: signed seconds and frames, short for small moves. */
export function signedTime(secs: number, fps: number): string {
  const sign = secs > 1e-9 ? "+" : secs < -1e-9 ? "−" : "±";
  const frames = Math.round(Math.abs(secs) * fps);
  const whole = Math.floor(frames / Math.round(fps));
  const rest = frames - whole * Math.round(fps);
  const m = Math.floor(whole / 60);
  const sec = whole % 60;
  return `${sign}${m > 0 ? `${m}:${String(sec).padStart(2, "0")}` : sec}:${String(rest).padStart(2, "0")}`;
}

/**
 * What a drag says next to the pointer: a move gives the shift and the new
 * start, a trim the change at the edge and the new length.
 */
export function dragReadout(
  mode: "move" | "head" | "tail" | "slide" | "slip",
  before: { start: number; end: number },
  after: { start: number; end: number },
  fpsNum: number,
  fpsDen: number,
): { text: string; at: "start" | "end" } | undefined {
  const fps = fpsNum / fpsDen;
  if (mode === "slip") return undefined;
  if (mode === "move" || mode === "slide") {
    return { text: `${signedTime(after.start - before.start, fps)}  at ${timecode(after.start, fpsNum, fpsDen)}`, at: "start" };
  }
  const delta = mode === "head" ? after.start - before.start : after.end - before.end;
  return { text: `${signedTime(delta, fps)}  length ${timecode(after.end - after.start, fpsNum, fpsDen)}`, at: mode === "head" ? "start" : "end" };
}
