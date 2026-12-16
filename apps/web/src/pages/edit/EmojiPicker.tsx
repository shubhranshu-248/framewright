import { useState } from "react";
import { EMOJI_GROUPS } from "../../player/emoji";
import "../../styles/emoji.css";

/** A button that opens a grid of emoji; picking one calls `onPick`. */
export function EmojiPicker({ onPick }: { onPick: (emoji: string) => void }) {
  const [open, setOpen] = useState(false);
  const [group, setGroup] = useState(0);
  return (
    <div className="emoji">
      <button type="button" className="btn btn--small" aria-expanded={open} title="Add an emoji to the title" onMouseDown={(e) => e.preventDefault()} onClick={() => setOpen(!open)}>
        😀 Emoji
      </button>
      {open && (
        <div className="emoji__panel" role="dialog" aria-label="Emoji">
          <div className="emoji__tabs" role="tablist">
            {EMOJI_GROUPS.map((g, i) => (
              <button key={g.name} type="button" role="tab" aria-selected={i === group} className="emoji__tab" onMouseDown={(e) => e.preventDefault()} onClick={() => setGroup(i)}>
                {g.name}
              </button>
            ))}
          </div>
          <div className="emoji__grid">
            {EMOJI_GROUPS[group]!.emoji.map((e) => (
              <button key={e} type="button" className="emoji__pick" aria-label={`Add ${e}`} onMouseDown={(ev) => ev.preventDefault()} onClick={() => onPick(e)}>
                {e}
              </button>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}
