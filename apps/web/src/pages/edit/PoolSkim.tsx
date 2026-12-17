import { useEffect, useRef, useState, type ReactNode } from "react";
import { frameAt, requestTimelineMedia, useTimelineMedia } from "../../state/timeline-media";
import { skimFraction, skimTime } from "../../state/skim";
import { useSource } from "../../state/source";
import "../../styles/pool-skim.css";

/**
 * A media pool picture that skims: move the pointer across it to see the
 * file's frames, click to open Source at that frame. Uses the timeline's
 * filmstrip of the file (built in the background on first hover).
 */
export function PoolSkim(props: { media: string; fingerprint: string; secs: number; children: ReactNode }) {
  const { media, fingerprint, secs } = props;
  const [at, setAt] = useState<number | null>(null);
  const strip = useTimelineMedia((s) => s.strips[fingerprint]);
  const canvas = useRef<HTMLCanvasElement>(null);
  const skimmed = useRef<number | null>(null);
  skimmed.current = at;

  useEffect(() => {
    const c = canvas.current;
    if (!c || at === null || !strip) return;
    const frame = frameAt(strip, at);
    if (!frame) return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    c.width = frame.width;
    c.height = frame.height;
    ctx.drawImage(frame, 0, 0);
  }, [at, strip]);

  return (
    <span
      className="pool__thumb pool__skim"
      aria-hidden="true"
      data-skim={at === null ? undefined : at.toFixed(2)}
      onPointerEnter={() => requestTimelineMedia(fingerprint, { video: true, audio: false, durationSecs: secs })}
      onPointerMove={(e) => {
        if (e.pointerType === "touch") return;
        const r = e.currentTarget.getBoundingClientRect();
        setAt(skimTime(e.clientX, r.left, r.width, secs));
      }}
      onPointerLeave={() => setAt(null)}
      onClickCapture={() => {
        const t = skimmed.current;
        if (t === null) return;
        // Open Source at the skimmed frame; marks stay when it is already showing this file.
        const s = useSource.getState();
        const same = s.media === media;
        s.match(media, t, same ? s.markIn : null, same ? s.markOut : null);
      }}
    >
      {props.children}
      {at !== null && strip ? <canvas ref={canvas} className="pool__skim-frame" /> : null}
      {at !== null ? <span className="pool__skim-line" style={{ left: `${skimFraction(at, secs) * 100}%` }} /> : null}
    </span>
  );
}
