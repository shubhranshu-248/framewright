import { useEffect, useMemo, useRef, useState } from "react";
import { GalleryHorizontalEnd, ImagePlus, LayoutGrid, List, Music2, Search, Upload } from "lucide-react";
import { favouriteCounts } from "../../state/favourites";
import { PoolSkim } from "./PoolSkim";
import { IMPORT_EVENT } from "../../state/paste-import";
import { ScreenRecord } from "./ScreenRecord";
import { removableMedia, removeUnusedMedia } from "../../state/media-cleanup";
import { useSlideshow } from "../../state/slideshow";
import { flicksToSeconds } from "@framewright/engine-wasm";
import { useProject, useProjectView } from "../../state/project";
import { importFiles } from "../../state/import";
import { useLibrary } from "../../shell/Library";
import { useSelection } from "../../state/selection";
import { useSource } from "../../state/source";
import { formatDuration } from "./time";
import { type ProxyState, useMediaCache } from "../../state/media-cache";
import { useLinkedFiles } from "../../state/media-files";
import { canUsePicker, droppedHandles, pickFiles, reconnectFiles, relink, useFileLinks } from "../../state/file-links";
import { binsOf, matches, parseQuery, stars, useBinPick, usedMedia, type Bin } from "../../state/bins";
import "../../styles/bins.css";
import { isSequenceMedia } from "../../player/compound";
import { MEDIA_DRAG_TYPE } from "../../timeline/drop";
import { POOL_SORTS, sortMedia, usePoolView, type PoolSort } from "../../state/pool-view";
import "../../styles/pool-view.css";
import "../../styles/used-ranges.css";
import { mediaUse, mediaUseText, type MediaUse } from "../../state/used-ranges";
import "../../styles/media-pool.css";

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
  const favCounts = favouriteCounts(view);
  const uses = useMemo(() => (view ? mediaUse(view) : new Map<string, MediaUse>()), [view]);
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
  const binKey = useBinPick((s) => s.key);
  const setBinKey = useBinPick((s) => s.pick);
  const bins = useMemo(() => (view ? binsOf(view) : { builtIn: [], tags: [], smart: [] }), [view]);
  const allBins: Bin[] = [...bins.builtIn, ...bins.tags, ...bins.smart];
  const bin = allBins.find((b) => b.key === binKey) ?? allBins[0];
  const used = useMemo(() => (view ? usedMedia(view) : new Set<string>()), [view]);
  const removable = useMemo(() => (view ? removableMedia(view).length : 0), [view]);
  const terms = useMemo(() => parseQuery(`${bin?.query ?? ""} ${query}`), [bin?.query, query]);
  const sort = usePoolView((s) => s.sort);
  const grid = usePoolView((s) => s.grid);
  const shown = sortMedia(
    (view?.media ?? []).filter((m) => matches(m, terms, { used, linked })),
    sort,
  );

  function saveBin() {
    const s = useProject.getState().session;
    const q = query.trim();
    if (!s || !q) return;
    const full = bin && bin.query ? `${bin.query} ${q}` : q;
    try {
      const id = s.addBin(full.slice(0, 60), full);
      setQuery("");
      setBinKey(id);
      useProject.setState({ notice: "Saved the search as a smart bin" });
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  }

  function deleteBin() {
    const s = useProject.getState().session;
    if (!s || !bin?.smart) return;
    s.deleteBin(bin.key);
    setBinKey("all");
  }

  function rate(id: string, rating: number) {
    const s = useProject.getState().session;
    const m = view?.media.find((x) => x.id === id);
    if (!s || !m) return;
    s.setMediaMeta(id, { rating, tags: m.tags ?? [], note: m.note ?? "" });
  }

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

  const importClick = useRef<() => void>(() => {});
  importClick.current = () => {
    if (view && !busy) void onImportClick();
  };
  useEffect(() => {
    const open = () => importClick.current();
    window.addEventListener(IMPORT_EVENT, open);
    return () => window.removeEventListener(IMPORT_EVENT, open);
  }, []);

  async function onImportClick() {
    // No await before this click: the window only opens inside the click.
    if (!canUsePicker()) {
      input.current?.click();
      return;
    }
    // The file picker with handles lets files reopen after a restart.
    const picked = await pickFiles();
    if (picked === null) {
      input.current?.click();
      useProject.setState({ notice: "If no file window opened, click Import again (or drag files here)" });
    } else if (picked.length > 0) await onFiles(picked.map((p) => p.file), picked.map((p) => p.handle));
  }

  async function onRelink(fingerprint: string) {
    if (!canUsePicker()) {
      relinkTarget.current = fingerprint;
      relinkInput.current?.click();
      return;
    }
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
        if (e.dataTransfer.types.includes(MEDIA_DRAG_TYPE)) return;
        // Both must be read before the first await, while the drop is live.
        const files = [...e.dataTransfer.files];
        const handles = droppedHandles(e.dataTransfer.items);
        void handles.then((h) => onFiles(files, h));
      }}
    >
      <div className="pool__bar">
        <button type="button" className="btn-accent pool__import" title="Import video, sound, photos, subtitles or a timeline. You can also drop files here or paste a screenshot (Ctrl+I)" disabled={!view || busy} onClick={() => void onImportClick()}>
          <Upload size={16} aria-hidden="true" />
          {busy ? "Importing…" : "Import"}
        </button>
        <button type="button" className="btn btn-ghost pool__tool" disabled={!view} title="Library: sound effects and stickers made by Framewright, free to use" onClick={() => useLibrary.getState().set(true)}>
          <Music2 size={15} aria-hidden="true" />
          Library
        </button>
        <button
          type="button"
          className="btn btn-ghost pool__tool"
          disabled={!view || !view.media.some((m) => m.still)}
          title={view?.media.some((m) => m.still) ? "Make a slideshow from your photos, with slow zoom, transitions and music" : "Import some photos to make a slideshow"}
          onClick={() => useSlideshow.getState().set(true)}
        >
          <GalleryHorizontalEnd size={15} aria-hidden="true" />
          Slideshow
        </button>
        <ScreenRecord disabled={!view || busy} />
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
      {view && view.media.length > 0 ? (
        <div className="pool__filter">
          <select className="pool__bin" aria-label="Bin" value={bin?.key ?? "all"} onChange={(e) => setBinKey(e.target.value)}>
            {bins.builtIn.map((b) => (
              <option key={b.key} value={b.key}>
                {b.name}
              </option>
            ))}
            {bins.tags.length > 0 ? (
              <optgroup label="Tags">
                {bins.tags.map((b) => (
                  <option key={b.key} value={b.key}>
                    #{b.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
            {bins.smart.length > 0 ? (
              <optgroup label="Smart bins">
                {bins.smart.map((b) => (
                  <option key={b.key} value={b.key}>
                    {b.name}
                  </option>
                ))}
              </optgroup>
            ) : null}
          </select>
          {bin?.key === "builtin:unused" && removable > 0 ? (
            <button
              type="button"
              className="btn"
              title="Take every file no clip uses out of the project, compound clips included. The files on disk stay; Ctrl+Z brings them back."
              onClick={() => removeUnusedMedia()}
            >
              Remove {removable}
            </button>
          ) : null}
          {bin?.smart ? (
            <button type="button" className="btn pool__bin-delete" onClick={deleteBin} title={`Delete the smart bin “${bin.name}” (${bin.query}); the media stays`} aria-label="Delete smart bin">
              ×
            </button>
          ) : null}
          <span className="pool__search-wrap">
          <Search size={14} aria-hidden="true" />
          <input
            className="pool__search"
            type="search"
            placeholder="Search: beach #interview rating>=4 unused"
            aria-label="Search media"
            title="Words all have to match: name, tag:x or #x, kind:video/audio/still, rating>=4, dur>10, unused, offline, note:x, -word to leave out"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) saveBin();
            }}
          />
          </span>
          {query.trim() ? (
            <button type="button" className="btn" onClick={saveBin} title="Keep this search as a smart bin (Ctrl+Enter)">
              Save bin
            </button>
          ) : null}
          <select className="pool__sort" aria-label="Sort media" title="Order of the media" value={sort} onChange={(e) => usePoolView.getState().set({ sort: e.target.value as PoolSort })}>
            {POOL_SORTS.map((o) => (
              <option key={o.id} value={o.id}>
                {o.label}
              </option>
            ))}
          </select>
          <span className="pool__views" role="group" aria-label="Show media as">
            <button type="button" className="icon-btn icon-btn--sm" aria-pressed={grid} title="Grid of pictures" aria-label="Grid view" onClick={() => usePoolView.getState().set({ grid: true })}>
              <LayoutGrid size={14} aria-hidden="true" />
            </button>
            <button type="button" className="icon-btn icon-btn--sm" aria-pressed={!grid} title="List with names and lengths" aria-label="List view" onClick={() => usePoolView.getState().set({ grid: false })}>
              <List size={14} aria-hidden="true" />
            </button>
          </span>
        </div>
      ) : null}
      {!view || view.media.length === 0 ? (
        <button type="button" className="pool__drop" disabled={!view || busy} onClick={() => void onImportClick()}>
          <ImagePlus size={30} aria-hidden="true" />
          <strong>Import your media</strong>
          <span>Click to choose files, or drop video, sound and photos here. Ctrl+V pastes a screenshot.</span>
        </button>
      ) : shown.length === 0 ? (
        <p className="pool__empty pool__none">Nothing {binKey !== "all" ? `in “${bin?.name}” ` : ""}matches{query.trim() ? ` “${query.trim()}”` : ""}.</p>
      ) : (
        <ul className={grid ? "pool__list pool__list--grid" : "pool__list"} aria-label="Media">
          {shown.map((m) => (
            <li key={m.id} className="pool__row">
              <button
                type="button"
                className="pool__item"
                data-media={m.id}
                title={`${mediaUseText(uses.get(m.id))}\nDrag onto the timeline, or double-click or press Enter to add at the end; 0 to 5 to rate${m.tags?.length ? `\nTags: ${m.tags.join(", ")}` : ""}`}
                aria-pressed={sourceMedia === m.id}
                onClick={() => {
                  // A compound clip's sequence has no file to show in the source viewer.
                  if (!isSequenceMedia(m)) useSource.getState().show(m.id);
                }}
                onDoubleClick={() => append(m.id, m.hasVideo)}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData(MEDIA_DRAG_TYPE, m.id);
                  e.dataTransfer.setData("text/plain", m.name);
                  e.dataTransfer.effectAllowed = "copy";
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter") append(m.id, m.hasVideo);
                  if (/^[0-5]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
                    e.preventDefault();
                    e.stopPropagation();
                    rate(m.id, Number(e.key));
                  }
                }}
              >
                {m.hasVideo && !m.still && !isSequenceMedia(m) ? (
                  <PoolSkim media={m.id} fingerprint={m.fingerprint} secs={flicksToSeconds(m.duration)}>
                    {thumbs[m.fingerprint] ? <img src={thumbs[m.fingerprint]} alt="" /> : null}
                  </PoolSkim>
                ) : (
                  <span className="pool__thumb" aria-hidden="true">
                    {isSequenceMedia(m) ? <span className="pool__compound">▣</span> : thumbs[m.fingerprint] ? <img src={thumbs[m.fingerprint]} alt="" /> : !m.hasVideo ? <span className="pool__audio">♪</span> : null}
                  </span>
                )}
                <span className="pool__name">{m.name}</span>
                {uses.get(m.id) ? (
                  <span className="pool__used" aria-hidden="true">
                    {uses.get(m.id)!.ranges.map(([a, b]) => (
                      <span key={a} style={{ left: `${a * 100}%`, width: `${Math.max(0.5, (b - a) * 100)}%` }} />
                    ))}
                  </span>
                ) : null}
                {m.rating ? (
                  <span className="pool__stars" aria-label={`${m.rating} star${m.rating === 1 ? "" : "s"}`}>
                    {stars(m.rating)}
                  </span>
                ) : null}
                {favCounts.get(m.id) ? (
                  <span className="pool__badge pool__favs" title={`${favCounts.get(m.id)} favourite part${favCounts.get(m.id) === 1 ? "" : "s"}: click to see them in Source`}>
                    ★{favCounts.get(m.id)}
                  </span>
                ) : null}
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
              {!linked.has(m.fingerprint) && !isSequenceMedia(m) ? (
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
