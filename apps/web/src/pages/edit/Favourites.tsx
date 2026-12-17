import { useState } from "react";
import { flicksToSeconds, FAVOURITE_NAME_CHARS_MAX, type FavouriteView } from "@framewright/engine-wasm";
import { useProject } from "../../state/project";
import { markFavourite } from "../../state/favourites";
import "../../styles/favourites.css";

/** The source file's favourites: click one to mark it again, rename or forget it. */
export function Favourites(props: { list: FavouriteView[]; tc: (secs: number) => string }) {
  const { list, tc } = props;
  const [editing, setEditing] = useState<string | null>(null);
  const [text, setText] = useState("");
  if (!list.length) return null;
  const session = () => useProject.getState().session;
  return (
    <ul className="favs" aria-label="Favourites of this file">
      {list.map((f, i) => {
        const from = flicksToSeconds(f.from);
        const to = flicksToSeconds(f.to);
        const name = f.name || `Favourite ${i + 1}`;
        return (
          <li key={f.id} className="favs__item">
            {editing === f.id ? (
              <form
                className="favs__edit"
                onSubmit={(e) => {
                  e.preventDefault();
                  session()?.renameFavourite(f.id, text);
                  setEditing(null);
                }}
              >
                <input
                  autoFocus
                  aria-label="Favourite name"
                  value={text}
                  maxLength={FAVOURITE_NAME_CHARS_MAX}
                  onChange={(e) => setText(e.target.value)}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === "Escape") setEditing(null);
                  }}
                  onBlur={() => setEditing(null)}
                />
              </form>
            ) : (
              <button type="button" className="favs__use" title="Mark this part again (then Insert or Append)" onClick={() => markFavourite(f)}>
                <span aria-hidden="true">★ </span>
                <span className="favs__name">{name}</span>
                <span className="favs__time">
                  {tc(from)} – {tc(to)}
                </span>
              </button>
            )}
            <button
              type="button"
              className="favs__icon"
              aria-label={`Rename ${name}`}
              title="Rename"
              onClick={() => {
                setText(f.name ?? "");
                setEditing(f.id);
              }}
            >
              ✎
            </button>
            <button type="button" className="favs__icon" aria-label={`Forget ${name}`} title="Forget this favourite" onClick={() => session()?.deleteFavourite(f.id)}>
              ×
            </button>
          </li>
        );
      })}
    </ul>
  );
}
