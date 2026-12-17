import { flicksToSeconds, type ClipView, type ProjectView } from "@framewright/engine-wasm";
import { timecode } from "../player/resolve";
import { titleLabel } from "./draw";

/** Seconds as "4 s", "1 min 5 s" or "1 h 2 min". */
export function lengthText(secs: number): string {
  const s = Math.round(secs * 10) / 10;
  if (s < 60) return `${s} s`;
  const whole = Math.round(s);
  const h = Math.floor(whole / 3600);
  const m = Math.floor((whole % 3600) / 60);
  const r = whole % 60;
  if (h) return `${h} h${m ? ` ${m} min` : ""}`;
  return `${m} min${r ? ` ${r} s` : ""}`;
}

/**
 * What the tooltip over a timeline clip says: its name, the file it comes
 * from when it has a name of its own, where it sits and how long it is, and
 * anything unusual about it (speed, played backwards, frozen, switched off).
 */
export function clipTip(view: ProjectView, c: ClipView, fileName: string | undefined): string[] {
  const tc = (s: number) => timecode(s, view.fpsNum, view.fpsDen);
  const start = flicksToSeconds(c.start);
  const len = flicksToSeconds(c.duration);
  const own = c.name?.trim();
  const label = own || (c.title ? titleLabel(c.title).replace(/^\S+\s+/, "") || "Title" : c.adjustment ? "Adjustment layer" : (fileName ?? "Clip"));
  const lines = [label];
  if (own && fileName && !c.title && !c.adjustment) lines.push(fileName);
  lines.push(`${tc(start)} to ${tc(start + len)} · ${lengthText(len)}`);
  const notes: string[] = [];
  if (!c.title && !c.adjustment && fileName && !c.freeze && c.sourceIn > 0) notes.push(`from ${tc(flicksToSeconds(c.sourceIn))} in the file`);
  if (c.speed && c.speed !== 1000) notes.push(`${+(c.speed / 10).toFixed(1)}% speed`);
  if (c.reversed) notes.push("backwards");
  if (c.freeze) notes.push("freeze frame");
  if (c.silent) notes.push("sound off");
  if (c.muted) notes.push("muted");
  if (c.link) notes.push("linked");
  if (c.disabled) notes.push("switched off");
  if (notes.length) lines.push(notes.join(" · "));
  return lines;
}
