import { flicksToSeconds, type ProjectView } from "@framewright/engine-wasm";
import { timecode } from "./resolve";

/** Words in braces that a title's text can carry, filled in as it plays. */
export const TITLE_TOKENS = [
  { token: "{countdown}", hint: "time left in the clip, counting down" },
  { token: "{elapsed}", hint: "time since the clip began" },
  { token: "{timecode}", hint: "the timeline's timecode" },
  { token: "{chapter}", hint: "the name of the chapter marker it is in" },
] as const;

const TOKEN = /\{(countdown|elapsed|timecode|chapter)\}/g;

export function hasTokens(text: string): boolean {
  return text.includes("{") && /\{(countdown|elapsed|timecode|chapter)\}/.test(text);
}

/** Seconds as m:ss, or h:mm:ss from an hour. */
export function clock(secs: number): string {
  const s = Math.max(0, Math.floor(secs));
  const p = (n: number) => String(n).padStart(2, "0");
  const h = Math.floor(s / 3600);
  return h ? `${h}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`;
}

/** The title's text at timeline time `t`, for a clip from `start` to `end` seconds. */
export function fillTokens(text: string, view: Pick<ProjectView, "fpsNum" | "fpsDen" | "markers">, start: number, end: number, t: number): string {
  return text.replace(TOKEN, (_, name: string) => {
    switch (name) {
      case "countdown":
        return clock(Math.ceil(end - t - 1e-6));
      case "elapsed":
        return clock(t - start);
      case "timecode":
        return timecode(t, view.fpsNum, view.fpsDen);
      default: {
        let current = "";
        for (const m of [...(view.markers ?? [])].sort((a, b) => a.at - b.at)) if (flicksToSeconds(m.at) <= t + 1e-6) current = m.name;
        return current;
      }
    }
  });
}
