import { canPickColour, pickScreenColour } from "../../state/eyedropper";
import "../../styles/eyedropper.css";

/** Eyedropper button beside a colour input: click, then click any pixel on screen. */
export function ColourDropper({ onPick, label = "colour" }: { onPick: (hex: string) => void; label?: string }) {
  if (!canPickColour()) return null;
  return (
    <button
      type="button"
      className="dropper"
      aria-label={`Pick the ${label} from the screen`}
      title="Pick a colour from anywhere on screen, such as the viewer (Esc cancels)"
      onClick={() => void pickScreenColour().then((hex) => hex && onPick(hex))}
    >
      <svg viewBox="0 0 16 16" width="14" height="14" aria-hidden="true">
        <path d="M11.3 1.6a1.9 1.9 0 0 1 2.7 2.7l-1.6 1.6.7.7-1.1 1.1-.7-.7-5.6 5.6H3.4v-2.3L9 4.7l-.7-.7 1.1-1.1.7.7zM4.6 11v.9h.9L10.9 6.5 10 5.6z" fill="currentColor" />
      </svg>
    </button>
  );
}
