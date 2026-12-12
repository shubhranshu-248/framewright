import { useEffect, useState } from "react";
import type { MediaView } from "@framewright/engine-wasm";
import { useProject } from "../../state/project";
import { splitTags } from "../../state/bins";
import "../../styles/bins.css";

function save(media: MediaView, change: Partial<{ rating: number; tags: string[]; note: string }>) {
  const s = useProject.getState().session;
  if (!s) return;
  const next = { rating: media.rating ?? 0, tags: media.tags ?? [], note: media.note ?? "", ...change };
  if (next.rating === (media.rating ?? 0) && next.tags.join("\n") === (media.tags ?? []).join("\n") && next.note === (media.note ?? "")) return;
  try {
    s.setMediaMeta(media.id, next);
  } catch (e) {
    useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
  }
}

/** Star rating, tags and a note for one piece of media; each change is one undo step. */
export function MediaMetaEditor({ media, onTag }: { media: MediaView; onTag?: (tag: string) => void }) {
  const rating = media.rating ?? 0;
  const tagText = (media.tags ?? []).join(", ");
  const [tags, setTags] = useState(tagText);
  const [note, setNote] = useState(media.note ?? "");
  useEffect(() => setTags(tagText), [media.id, tagText]);
  useEffect(() => setNote(media.note ?? ""), [media.id, media.note]);

  return (
    <div className="media-meta">
      <div className="inspector__row">
        <span>Rating</span>
        <span className="stars" role="radiogroup" aria-label="Rating">
          {[1, 2, 3, 4, 5].map((n) => (
            <button
              key={n}
              type="button"
              role="radio"
              aria-checked={rating === n}
              aria-label={`${n} star${n === 1 ? "" : "s"}`}
              data-on={n <= rating}
              className="stars__btn"
              title={rating === n ? "Click again to clear" : `${n} star${n === 1 ? "" : "s"}`}
              onClick={() => save(media, { rating: rating === n ? 0 : n })}
            >
              ★
            </button>
          ))}
        </span>
      </div>
      <label className="inspector__row">
        <span>Tags</span>
        <input
          value={tags}
          placeholder="interview, b-roll"
          aria-label="Tags"
          onChange={(e) => setTags(e.target.value)}
          onBlur={() => save(media, { tags: splitTags(tags) })}
          onKeyDown={(e) => {
            if (e.key === "Enter") save(media, { tags: splitTags(tags) });
            if (e.key === "Escape") setTags(tagText);
          }}
        />
      </label>
      {(media.tags ?? []).length > 0 && onTag ? (
        <div className="media-meta__tags">
          {(media.tags ?? []).map((t) => (
            <button key={t} type="button" className="media-meta__tag" onClick={() => onTag(t)} title={`Show everything tagged ${t}`}>
              #{t}
            </button>
          ))}
        </div>
      ) : null}
      <label className="media-meta__note">
        <span className="deliver__sub">Note</span>
        <textarea value={note} maxLength={2000} aria-label="Note" placeholder="Good take at 0:12…" onChange={(e) => setNote(e.target.value)} onBlur={() => save(media, { note })} />
      </label>
    </div>
  );
}
