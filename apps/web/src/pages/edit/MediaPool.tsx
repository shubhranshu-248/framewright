import { useRef, useState } from "react";
import { flicksToSeconds } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../../state/project";
import { importFiles } from "../../state/import";
import { useSelection } from "../../state/selection";
import { useSource } from "../../state/source";
import { formatDuration } from "./time";
import { type ProxyState, useMediaCache } from "../../state/media-cache";
import { useLinkedFiles } from "../../state/media-files";
import { droppedHandles, pickFiles, reconnectFiles, relink, useFileLinks } from "../../state/file-links";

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
  const linked = useLinkedFiles((s) => s.linked);
  const sourceMedia = useSource((s) => s.media);
  const waiting = useFileLinks((s) => s.waiting);
  const input = useRef<HTMLInputElement>(null);
  const relinkInput = useRef<HTMLInputElement>(null);
  const relinkTarget = useRef<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const q = query.trim().toLowerCase();
  const shown = (view?.media ?? []).filter((m) => !q || m.name.toLowerCase().includes(q));

  async function onFiles(files: FileList | File[] | null, handles: (FileSystemFileHandle | null)[] = []) {
    if (!files || files.length === 0) return;
    setBusy(true);
    try {
      await importFiles(files, handles);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }

  async function onImportClick() {
    // The file picker with handles lets files reopen after a restart.
    const picked = await pickFiles();
    if (picked === null) input.current?.click();
    else if (picked.length > 0) await onFiles(picked.map((p) => p.file), picked.map((p) => p.handle));
  }

  async function onRelink(fingerprint: string) {
    const picked = await pickFiles(false);
    if (picked === null) {
      relinkTarget.current = fingerprint;
      relinkInput.current?.click();
    } else if (picked[0]) await relink(fingerprint, picked[0].file, picked[0].handle);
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
        // Both must be read before the first await, while the drop is live.
        const files = [...e.dataTransfer.files];
        const handles = droppedHandles(e.dataTransfer.items);
        void handles.then((h) => onFiles(files, h));
      }}
    >
      <div className="pool__bar">
        <button type="button" className="btn" disabled={!view || busy} onClick={() => void onImportClick()}>
          {busy ? "Importing…" : "Import"}
        </button>
        {waiting.length > 0 ? (
          <button type="button" className="btn btn-accent" onClick={() => void reconnectFiles()}>
            Reconnect {waiting.length} file{waiting.length === 1 ? "" : "s"}
          </button>
        ) : null}
        <input
          ref={relinkInput}
          type="file"
          accept="video/*,audio/*,image/*"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            const fp = relinkTarget.current;
            e.target.value = "";
            if (f && fp) void relink(fp, f);
          }}
        />
        <input
          ref={input}
          type="file"
          multiple
          accept="video/*,audio/*,image/*,.srt,.vtt,.otio,.xml,.edl"
          hidden
          onChange={(e) => void onFiles(e.target.files)}
        />
      </div>
      {view && view.media.length > 3 ? (
        <input className="pool__search" type="search" placeholder="Search media" aria-label="Search media" value={query} onChange={(e) => setQuery(e.target.value)} />
      ) : null}
      {!view || view.media.length === 0 ? (
        <p className="pool__empty">Import clips or drop them here.</p>
      ) : shown.length === 0 ? (
        <p className="pool__empty">Nothing matches “{query.trim()}”.</p>
      ) : (
        <ul className="pool__list" aria-label="Media">
          {shown.map((m) => (
            <li key={m.id} className="pool__row">
              <button
                type="button"
                className="pool__item"
                title="Double-click or press Enter to add to the timeline"
                aria-pressed={sourceMedia === m.id}
                onClick={() => useSource.getState().show(m.id)}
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
              {!linked.has(m.fingerprint) ? (
                <button
                  type="button"
                  className="pool__relink"
                  title={
                    proxies[m.fingerprint]?.state === "ready"
                      ? "The original file is not open; playing from its proxy. Click to find the original (needed for full-quality export)."
                      : "The original file is not open this session. Click to find it."
                  }
                  onClick={() => void onRelink(m.fingerprint)}
                >
                  {proxies[m.fingerprint]?.state === "ready" ? "Relink" : "Offline · Relink"}
                </button>
              ) : null}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
