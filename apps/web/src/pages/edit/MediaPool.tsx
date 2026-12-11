import { useRef, useState } from "react";
import { flicksToSeconds } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../../state/project";
import { importFiles } from "../../state/import";
import { useSelection } from "../../state/selection";
import { formatDuration } from "./time";
import { type ProxyState, useMediaCache } from "../../state/media-cache";

function proxyLabel(p: ProxyState | undefined): string | null {
  if (!p) return null;
  switch (p.state) {
    case "queued":
      return "Proxy queued";
    case "building":
      return `Proxy ${Math.round(p.progress * 100)}%`;
    case "ready":
      return "Proxy";
    case "failed":
      return "Proxy failed";
    default:
      return null;
  }
}

export function MediaPool() {
  const view = useProjectView();
  const thumbs = useMediaCache((s) => s.thumbs);
  const proxies = useMediaCache((s) => s.proxies);
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  async function onFiles(files: FileList | null) {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      await importFiles(files);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  function append(id: string, hasVideo: boolean) {
    const s = useProject.getState().session;
    if (!s) return;
    try {
      s.appendToTimeline(id, hasVideo ? "video" : "audio", useSelection.getState().track ?? undefined);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  }

  return (
    <div
      className="pool"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault();
        void onFiles(e.dataTransfer.files);
      }}
    >
      <div className="pool__bar">
        <button type="button" className="btn" disabled={!view || busy} onClick={() => input.current?.click()}>
          {busy ? "Importing…" : "Import"}
        </button>
        <input
          ref={input}
          type="file"
          multiple
          accept="video/*,audio/*,image/*"
          hidden
          onChange={(e) => void onFiles(e.target.files)}
        />
      </div>
      {!view || view.media.length === 0 ? (
        <p className="pool__empty">Import clips or drop them here.</p>
      ) : (
        <ul className="pool__list" aria-label="Media">
          {view.media.map((m) => (
            <li key={m.id}>
              <button
                type="button"
                className="pool__item"
                title="Double-click or press Enter to add to the timeline"
                onDoubleClick={() => append(m.id, m.hasVideo)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") append(m.id, m.hasVideo);
                }}
              >
                <span className="pool__thumb" aria-hidden="true">
                  {thumbs[m.fingerprint] ? <img src={thumbs[m.fingerprint]} alt="" /> : null}
                </span>
                <span className="pool__name">{m.name}</span>
                {proxyLabel(proxies[m.fingerprint]) ? (
                  <span
                    className={`pool__badge pool__badge--${proxies[m.fingerprint]?.state}`}
                    title={proxies[m.fingerprint]?.state === "failed" ? (proxies[m.fingerprint] as { reason: string }).reason : undefined}
                  >
                    {proxyLabel(proxies[m.fingerprint])}
                  </span>
                ) : null}
                <span className="timecode">{formatDuration(flicksToSeconds(m.duration))}</span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
