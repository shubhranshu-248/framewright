import { useMemo, useState } from "react";
import type { ProjectView } from "@framewright/engine-wasm";
import { preflight } from "../../export/preflight";
import { useLinkedFiles } from "../../state/media-files";
import { useMediaCache } from "../../state/media-cache";
import { openTimeline, useDeliverTimeline } from "../../state/timelines";
import { player, usePlayback } from "../../player/playback-store";
import { goToPage } from "../../shell/TopBar";
import "../../styles/preflight.css";

/** "Before you export": black gaps, offline media, sound out of sync, clips switched off, open review notes. */
export function Preflight({ view, from, to }: { view: ProjectView; from: number; to: number }) {
  const linked = useLinkedFiles((s) => s.linked);
  const proxies = useMediaCache((s) => s.proxies);
  const [open, setOpen] = useState(true);
  const issues = useMemo(() => {
    const proxied = new Set(Object.entries(proxies).filter(([, p]) => p.state === "ready").map(([fp]) => fp));
    return preflight(view, from, to, linked, proxied);
  }, [view, from, to, linked, proxies]);
  if (issues.length === 0) return null;
  const goTo = (at: number) => {
    openTimeline(useDeliverTimeline.getState().seq);
    goToPage("edit");
    // The Edit page's player may still be loading: keep asking for a moment.
    let tries = 0;
    const seek = () => {
      if (Math.abs(usePlayback.getState().t - at) < 1e-3) return;
      void player()?.seek(at);
      if (++tries < 20) setTimeout(seek, 100);
    };
    seek();
  };
  return (
    <details className="preflight" open={open} onToggle={(e) => setOpen((e.target as HTMLDetailsElement).open)}>
      <summary>
        Before you export: {issues.length} thing{issues.length === 1 ? "" : "s"} to check
      </summary>
      <ul>
        {issues.map((i, n) => (
          <li key={`${i.kind}${n}`} className={`preflight__item preflight__item--${i.kind}`}>
            <span>{i.text}</span>
            <button type="button" className="btn btn--small" onClick={() => goTo(i.at)} title="Show it on the Edit page">
              Go to
            </button>
          </li>
        ))}
      </ul>
    </details>
  );
}
