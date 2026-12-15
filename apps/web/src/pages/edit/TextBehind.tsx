import type { ProjectView } from "@framewright/engine-wasm";
import { pictureUnder, textBehindSubject } from "../../state/text-behind";

/** For a title over a video clip: put the words behind the person. */
export function TextBehindRow({ view, clipId }: { view: ProjectView; clipId: string }) {
  if (!pictureUnder(view, clipId)) return null;
  return (
    <div className="inspector__row">
      <span>Depth</span>
      <button
        type="button"
        className="btn"
        title="Copy the picture under this title onto a new top track with its background removed, so the person stands in front of the words (one undo step; the cutout runs on this device)"
        onClick={() => void textBehindSubject(clipId)}
      >
        Put text behind person
      </button>
    </div>
  );
}
