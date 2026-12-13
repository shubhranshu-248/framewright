import { useEffect, useRef } from "react";
import { timecode } from "./resolve";
import { usePlayback } from "./playback-store";

/**
 * The playhead's timecode, updated straight into the DOM on every frame
 * without re-rendering React (the player pushes its time 60 times a second).
 */
export function LiveTimecode({ fpsNum, fpsDen, className = "timecode" }: { fpsNum: number; fpsDen: number; className?: string }) {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let last = "";
    const put = (t: number) => {
      const text = timecode(t, fpsNum, fpsDen);
      if (text !== last && el.current) el.current.textContent = last = text;
    };
    put(usePlayback.getState().t);
    return usePlayback.subscribe((s) => put(s.t));
  }, [fpsNum, fpsDen]);
  return <span ref={el} className={className} />;
}

/** UI updates per second for the playhead while playing (exact when paused). */
export const UI_TIME_HZ = 10;

/** Playhead time quantised while playing, for UI that follows the playhead but need not redraw every frame. */
export function uiTime(s: { t: number; playing: boolean }): number {
  return s.playing ? Math.floor(s.t * UI_TIME_HZ) / UI_TIME_HZ : s.t;
}

/** The playhead for panels: every frame when paused or scrubbing, ten times a second while playing. */
export function useUiTime(): number {
  return usePlayback(uiTime);
}
