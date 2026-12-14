import { useEffect, useState } from "react";
import type { ClipView, ProjectView } from "@framewright/engine-wasm";
import { FACE_MODEL, formatBytes } from "../../ai/models";
import { cancelFaces, clipFaces, findFaces, mostFaces, useFaces } from "../../state/faces";
import { useProject } from "../../state/project";

const LOOKS: { value: "blur" | "pixelate" | "bar"; label: string; verb: string }[] = [
  { value: "blur", label: "Blur", verb: "blurred" },
  { value: "pixelate", label: "Pixelate", verb: "pixelated" },
  { value: "bar", label: "Black box", verb: "covered" },
];

/**
 * Face blur for a video clip (8.6): faces are found once on this device
 * (a 233 kB model), then blurred, pixelated or covered with a black box in
 * the viewer and the export. 0 shows them again.
 */
export function FaceBlurRow({ view, clip, onEdit }: { view: ProjectView; clip: ClipView; onEdit: (amount: number) => void }) {
  const job = useFaces((s) => s.jobs[clip.id]);
  const ready = useFaces((s) => s.ready);
  const [found, setFound] = useState<number | null>(null);
  const [amount, setAmount] = useState(clip.faceBlur ?? 0);
  useEffect(() => setAmount(clip.faceBlur ?? 0), [clip.id, clip.faceBlur]);
  useEffect(() => {
    let live = true;
    setFound(null);
    if (clip.faceBlur) void clipFaces(view, clip).then((t) => live && setFound(t ? mostFaces(t) : -1));
    return () => {
      live = false;
    };
  }, [view, clip, ready, job?.stage]);

  const on = (clip.faceBlur ?? 0) > 0;
  const look = LOOKS.find((l) => l.value === (clip.faceStyle ?? "blur")) ?? LOOKS[0]!;
  const setLook = (style: "blur" | "pixelate" | "bar") => {
    try {
      useProject.getState().session?.setClipFaceStyle(clip.id, style);
    } catch (e) {
      useProject.setState({ notice: e instanceof Error ? e.message : String(e) });
    }
  };
  return (
    <div className="cutout">
      <div className="inspector__row">
        <span>Faces</span>
        <label className="inspector__check">
          <input
            type="checkbox"
            checked={on}
            onChange={(e) => {
              const next = e.target.checked ? 60 : 0;
              onEdit(next);
              if (next) setTimeout(() => void findFaces(clip.id), 0);
            }}
          />
          Hide faces
        </label>
      </div>
      {on && (
        <>
          <label className="inspector__row">
            <span>Look</span>
            <select value={look.value} aria-label="How faces are hidden" onChange={(e) => setLook(e.target.value as "blur" | "pixelate" | "bar")}>
              {LOOKS.map((l) => (
                <option key={l.value} value={l.value}>
                  {l.label}
                </option>
              ))}
            </select>
          </label>
          {look.value !== "bar" ? (
            <label className="inspector__row">
              <span>Strength</span>
              <input type="range" min={1} max={100} value={amount} aria-label="Face blur strength" onChange={(e) => setAmount(Number(e.target.value))} onPointerUp={() => amount !== clip.faceBlur && onEdit(amount)} onKeyUp={() => amount !== clip.faceBlur && onEdit(amount)} />
            </label>
          ) : null}
          <div className="cutout__status">
            {job?.stage === "loading" ? (
              <>
                <progress max={1} value={job.total ? job.loaded / job.total : 0} />
                <span>Loading the face finder ({formatBytes(FACE_MODEL.bytes)}, {FACE_MODEL.licence})</span>
              </>
            ) : job?.stage === "working" ? (
              <>
                <progress max={job.total} value={job.done} />
                <span>
                  Finding faces: {job.done} of {job.total}
                </span>
                <button type="button" className="btn btn--small" onClick={() => cancelFaces(clip.id)}>
                  Cancel
                </button>
              </>
            ) : job?.stage === "error" ? (
              <>
                <span className="cutout__error" role="alert">
                  {job.message}
                </span>
                <button type="button" className="btn btn--small" onClick={() => void findFaces(clip.id)}>
                  Try again
                </button>
              </>
            ) : found === -1 ? (
              <button type="button" className="btn btn-accent btn--small" onClick={() => void findFaces(clip.id)}>
                Find faces
              </button>
            ) : found !== null ? (
              <span className="cutout__ok">{found ? `Up to ${found} face${found === 1 ? "" : "s"} at once, ${look.verb} in the viewer and the export.` : "No faces found in this clip."}</span>
            ) : null}
          </div>
        </>
      )}
    </div>
  );
}
