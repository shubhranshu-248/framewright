import { useEffect, useState } from "react";
import { flicksToSeconds } from "@framewright/engine-wasm";
import { player } from "../../player/playback-store";
import { timecode } from "../../player/resolve";
import { useMediaCache } from "../../state/media-cache";
import { useLinkedFiles } from "../../state/media-files";
import { useProject, useProjectView } from "../../state/project";
import { useSelection } from "../../state/selection";
import { useSource } from "../../state/source";
import { useView } from "../../state/view";
import { MediaMetaEditor } from "./MediaMetaEditor";
import { ReplaceMedia, replaceChoices } from "./ReplaceMedia";
import { tagBinKey, useBinPick } from "../../state/bins";

/** Details of the media open in the clip viewer: name, streams, file state and where it is used. */
export function MediaInfo() {
  const view = useProjectView();
  const mediaId = useSource((s) => s.media);
  const proxies = useMediaCache((s) => s.proxies);
  const linked = useLinkedFiles((s) => s.linked);
  const media = view?.media.find((m) => m.id === mediaId) ?? null;
  const [name, setName] = useState(media?.name ?? "");
  useEffect(() => setName(media?.name ?? ""), [media?.id, media?.name]);

  if (!view) return null;
  const unused = view.media.filter((m) => !view.tracks.some((t) => t.clips.some((c) => c.media === m.id)));
  const session = () => useProject.getState().session;
  const tryEdit = (fn: () => void) => {
    try {
      fn();
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  const tc = (s: number) => timecode(s, view.fpsNum, view.fpsDen);
  const total = view.media.reduce((sum, m) => sum + flicksToSeconds(m.duration), 0);
  const summary = (
    <p className="media-info__summary">
      {view.media.length} item{view.media.length === 1 ? "" : "s"}, {tc(total)} in all.{" "}
      {unused.length > 0 ? `${unused.length} not on the timeline.` : "All on the timeline."}
    </p>
  );

  if (!media)
    return (
      <div className="media-info">
        {summary}
        <p className="pool__empty">Click an item in the media pool to see its details.</p>
      </div>
    );

  const uses = view.tracks.flatMap((t) => t.clips.filter((c) => c.media === media.id).map((c) => ({ track: t.name, clip: c })));
  uses.sort((a, b) => a.clip.start - b.clip.start);
  const proxy = proxies[media.fingerprint];
  const commitName = () => {
    if (name.trim() && name.trim() !== media.name) tryEdit(() => session()?.renameMedia(media.id, name));
    else setName(media.name);
  };
  const jump = (clipId: string, start: number) => {
    useSelection.getState().select(clipId);
    useView.getState().show("edit");
    // The Edit page's viewer takes over the playhead once it is showing.
    requestAnimationFrame(() => requestAnimationFrame(() => void player()?.seek(flicksToSeconds(start))));
  };

  return (
    <div className="media-info">
      {summary}
      <label className="inspector__row media-info__name">
        <span>Name</span>
        <input
          value={name}
          maxLength={200}
          onChange={(e) => setName(e.target.value)}
          onBlur={commitName}
          onKeyDown={(e) => {
            if (e.key === "Enter") commitName();
            if (e.key === "Escape") setName(media.name);
          }}
        />
      </label>
      <MediaMetaEditor media={media} onTag={(t) => useBinPick.getState().pick(tagBinKey(t))} />
      <dl className="media-info__facts">
        <dt>Duration</dt>
        <dd className="timecode">{tc(flicksToSeconds(media.duration))}</dd>
        <dt>Contains</dt>
        <dd>{[media.hasVideo ? "Picture" : null, media.hasAudio ? "Sound" : null].filter(Boolean).join(" and ") || "Nothing playable"}</dd>
        <dt>File</dt>
        <dd>{linked.has(media.fingerprint) ? "Open this session" : "Not open; relink it in the media pool"}</dd>
        <dt>Proxy</dt>
        <dd>{proxy?.state === "ready" ? "Ready" : proxy?.state === "building" ? `Building, ${Math.round(proxy.progress * 100)}%` : proxy?.state === "failed" ? "Failed" : proxy?.state === "queued" ? "Queued" : "None"}</dd>
      </dl>
      <h3 className="deliver__sub">On the timeline</h3>
      {uses.length === 0 ? (
        <p className="pool__empty">Not used yet. Double-click it in the media pool to add it.</p>
      ) : (
        <ul className="media-info__uses">
          {uses.map(({ track, clip }) => (
            <li key={clip.id}>
              <button type="button" className="btn" onClick={() => jump(clip.id, clip.start)} title="Show this clip on the Edit page">
                {track} at <span className="timecode">{tc(flicksToSeconds(clip.start))}</span>, {tc(flicksToSeconds(clip.duration))} long
              </button>
            </li>
          ))}
        </ul>
      )}
      {uses.length > 0 ? (
        <label className="inspector__row">
          <span>Swap</span>
          <ReplaceMedia
            choices={replaceChoices(view.media, media.hasVideo ? "video" : "audio", media.id)}
            label="Replace everywhere with"
            title="Swap this media for another in every clip that uses it, keeping their places, looks and keyframes (one undo step). Use it to fill a template's placeholders."
            onPick={(id) =>
              tryEdit(() => {
                const n = session()?.replaceMedia(media.id, id) ?? 0;
                const to = view.media.find((m) => m.id === id)?.name ?? "it";
                useProject.setState({ notice: `Replaced ${media.name} with ${to} in ${n} clip${n === 1 ? "" : "s"}` });
                useSource.getState().show(id);
              })
            }
          />
        </label>
      ) : null}
      <div className="grade__actions">
        <button
          type="button"
          className="btn"
          disabled={uses.length > 0}
          title={uses.length > 0 ? "Remove its clips from the timeline first" : "Take it out of the project; the file on disk is not touched"}
          onClick={() =>
            tryEdit(() => {
              session()?.removeMedia(media.id);
              useSource.getState().show(null);
            })
          }
        >
          Remove from project
        </button>
      </div>
    </div>
  );
}
